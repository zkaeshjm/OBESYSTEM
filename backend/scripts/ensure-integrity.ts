import { sql } from 'drizzle-orm';
import { db, disconnectDb } from '../src/lib/db.js';

const statements = [
  `CREATE OR REPLACE FUNCTION assert_offering_tutor_role() RETURNS trigger
   LANGUAGE plpgsql AS $$
   DECLARE v_role text;
   BEGIN
     SELECT role::text INTO v_role FROM users WHERE id = NEW."tutorId";
     IF v_role IS NULL OR v_role <> 'TUTOR' THEN
       RAISE EXCEPTION 'course offering tutor % is not a TUTOR', NEW."tutorId"
         USING ERRCODE = 'check_violation';
     END IF;
     RETURN NEW;
   END $$`,
  `DROP TRIGGER IF EXISTS offering_tutor_role ON course_offerings`,
  `CREATE TRIGGER offering_tutor_role
   BEFORE INSERT OR UPDATE OF "tutorId" ON course_offerings
   FOR EACH ROW EXECUTE FUNCTION assert_offering_tutor_role()`,
  `CREATE OR REPLACE FUNCTION assert_grade_item_and_max() RETURNS trigger
   LANGUAGE plpgsql AS $$
   DECLARE v_max numeric;
   BEGIN
     SELECT i."maxMarks" INTO v_max
     FROM assessment_items i
     JOIN assessments a ON a.id = i."assessmentId"
     JOIN submissions s ON s."assessmentId" = a.id
     WHERE i.id = NEW."itemId" AND s.id = NEW."submissionId";
     IF v_max IS NULL THEN
       RAISE EXCEPTION 'grade item % does not belong to the submission assessment', NEW."itemId"
         USING ERRCODE = 'foreign_key_violation';
     END IF;
     IF NEW.marks > v_max THEN
       RAISE EXCEPTION 'marks % exceed item maximum %', NEW.marks, v_max
         USING ERRCODE = 'check_violation';
     END IF;
     RETURN NEW;
   END $$`,
  `DROP TRIGGER IF EXISTS grade_item_and_max ON submission_item_grades`,
  `CREATE TRIGGER grade_item_and_max
   BEFORE INSERT OR UPDATE ON submission_item_grades
   FOR EACH ROW EXECUTE FUNCTION assert_grade_item_and_max()`,
  `CREATE OR REPLACE FUNCTION assert_criterion_grade_and_max() RETURNS trigger
   LANGUAGE plpgsql AS $$
   DECLARE v_max numeric;
   BEGIN
     SELECT c."maxMarks" INTO v_max
     FROM rubric_criteria c
     JOIN assessment_items i ON i.id = c."itemId"
     JOIN submissions s ON s."assessmentId" = i."assessmentId"
     WHERE c.id = NEW."criterionId" AND s.id = NEW."submissionId";
     IF v_max IS NULL THEN
       RAISE EXCEPTION 'criterion % does not belong to the submission assessment', NEW."criterionId"
         USING ERRCODE = 'foreign_key_violation';
     END IF;
     IF NEW.marks > v_max THEN
       RAISE EXCEPTION 'marks % exceed criterion maximum %', NEW.marks, v_max
         USING ERRCODE = 'check_violation';
     END IF;
     RETURN NEW;
   END $$`,
  `DROP TRIGGER IF EXISTS criterion_grade_and_max ON submission_criterion_grades`,
  `CREATE TRIGGER criterion_grade_and_max
   BEFORE INSERT OR UPDATE ON submission_criterion_grades
   FOR EACH ROW EXECUTE FUNCTION assert_criterion_grade_and_max()`,
  `CREATE OR REPLACE FUNCTION assert_item_clo_same_course() RETURNS trigger
   LANGUAGE plpgsql AS $$
   BEGIN
     IF NOT EXISTS (
       SELECT 1
       FROM assessment_items i
       JOIN assessments a ON a.id = i."assessmentId"
       JOIN course_offerings o ON o.id = a."offeringId"
       JOIN clos c ON c.id = NEW."cloId"
       WHERE i.id = NEW."itemId" AND c."courseId" = o."courseId"
     ) THEN
       RAISE EXCEPTION 'CLO % does not belong to the course of item %', NEW."cloId", NEW."itemId"
         USING ERRCODE = 'foreign_key_violation';
     END IF;
     RETURN NEW;
   END $$`,
  `DROP TRIGGER IF EXISTS item_clo_same_course ON assessment_item_clos`,
  `CREATE TRIGGER item_clo_same_course
   BEFORE INSERT OR UPDATE ON assessment_item_clos
   FOR EACH ROW EXECUTE FUNCTION assert_item_clo_same_course()`,
  `CREATE OR REPLACE FUNCTION assert_submission_enrollment() RETURNS trigger
   LANGUAGE plpgsql AS $$
   BEGIN
     IF NOT EXISTS (
       SELECT 1
       FROM assessments a
       JOIN enrollments e ON e."offeringId" = a."offeringId"
       WHERE a.id = NEW."assessmentId"
         AND e."studentId" = NEW."studentId"
         AND e.status IN ('ENROLLED', 'COMPLETED')
     ) THEN
       RAISE EXCEPTION 'student % is not enrolled in the assessment offering', NEW."studentId"
         USING ERRCODE = 'foreign_key_violation';
     END IF;
     RETURN NEW;
   END $$`,
  `DROP TRIGGER IF EXISTS submission_enrollment ON submissions`,
  `CREATE TRIGGER submission_enrollment
   BEFORE INSERT ON submissions
   FOR EACH ROW EXECUTE FUNCTION assert_submission_enrollment()`,
  `CREATE OR REPLACE FUNCTION assert_clo_plo_same_program() RETURNS trigger
   LANGUAGE plpgsql AS $$
   BEGIN
     IF NOT EXISTS (
       SELECT 1
       FROM clos c
       JOIN courses co ON co.id = c."courseId"
       JOIN plos p ON p.id = NEW."ploId"
       WHERE c.id = NEW."cloId" AND p."programId" = co."programId"
     ) THEN
       RAISE EXCEPTION 'CLO % and PLO % belong to different programmes', NEW."cloId", NEW."ploId"
         USING ERRCODE = 'foreign_key_violation';
     END IF;
     RETURN NEW;
   END $$`,
  `DROP TRIGGER IF EXISTS clo_plo_same_program ON clo_plo_mappings`,
  `CREATE TRIGGER clo_plo_same_program
   BEFORE INSERT OR UPDATE ON clo_plo_mappings
   FOR EACH ROW EXECUTE FUNCTION assert_clo_plo_same_program()`,
];

try {
  for (const table of [
    'departments', 'programs', 'courses', 'semesters', 'student_profiles',
    'enrollments', 'submissions', 'clos', 'plos', 'assessment_items', 'users',
    'submission_item_grades', 'course_offerings', 'assessments', 'course_materials',
    'improvement_action_plans', 'submission_criterion_grades', 'registration_requests',
    'clo_measurement_criteria',
  ]) {
    await db.execute(sql.raw(`ALTER TABLE "${table}" ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP`));
  }
  for (const statement of statements) await db.execute(sql.raw(statement));
} finally {
  await disconnectDb();
}
