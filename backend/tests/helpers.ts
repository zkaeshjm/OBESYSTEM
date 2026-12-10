import { asc, eq } from 'drizzle-orm';
import { db } from '../src/lib/db.js';
import {
  assessmentItemClos,
  assessmentItems,
  assessments,
  attainmentPolicies,
  attainmentRuns,
  auditLogs,
  cloAttainment,
  cloMeasurementCriteria,
  cloPloMappings,
  clos,
  courseMaterials,
  courseOfferings,
  courses,
  departments,
  enrollments,
  gradeChanges,
  improvementActionPlans,
  notifications,
  plos,
  ploAttainment,
  programs,
  refreshTokens,
  registrationRequests,
  rubricCriteria,
  semesters,
  studentProfiles,
  submissionCriterionGrades,
  submissionItemGrades,
  submissions,
  users,
  type Role,
} from '../src/db/schema.js';
import { hashPassword } from '../src/lib/password.js';
import { signAccessToken } from '../src/lib/tokens.js';

let passwordHashPromise: Promise<string> | null = null;
export const TEST_PASSWORD = 'TestPass123!';

export function testPasswordHash() {
  passwordHashPromise ??= hashPassword(TEST_PASSWORD);
  return passwordHashPromise;
}

export async function resetDb() {
  // Child rows first; the test database is disposable but we still respect FKs.
  await db.transaction(async (tx) => {
    await tx.delete(auditLogs);
    await tx.delete(notifications);
    await tx.delete(registrationRequests);
    await tx.delete(improvementActionPlans);
    await tx.delete(ploAttainment);
    await tx.delete(cloAttainment);
    await tx.delete(attainmentRuns);
    await tx.delete(attainmentPolicies);
    await tx.delete(gradeChanges);
    await tx.delete(submissionCriterionGrades);
    await tx.delete(submissionItemGrades);
    await tx.delete(submissions);
    await tx.delete(rubricCriteria);
    await tx.delete(assessmentItemClos);
    await tx.delete(assessmentItems);
    await tx.delete(assessments);
    await tx.delete(courseMaterials);
    await tx.delete(enrollments);
    await tx.delete(courseOfferings);
    await tx.delete(cloPloMappings);
    await tx.delete(cloMeasurementCriteria);
    await tx.delete(clos);
    await tx.delete(plos);
    await tx.delete(courses);
    await tx.delete(studentProfiles);
    await tx.delete(refreshTokens);
    await tx.delete(users);
    await tx.delete(semesters);
    await tx.delete(programs);
    await tx.delete(departments);
  });
}

export function tokenFor(user: { id: string; role: Role; email: string }) {
  return signAccessToken({ sub: user.id, role: user.role, email: user.email });
}

export async function createUser(input: {
  email: string;
  name: string;
  role: Role;
  departmentId?: string;
  programId?: string;
  rollNo?: string;
}) {
  const passwordHash = await testPasswordHash();
  const [user] = await db.insert(users).values({
    email: input.email.toLowerCase(),
    name: input.name,
    role: input.role,
    passwordHash,
    departmentId: input.departmentId,
  }).returning();
  const [studentProfile] = input.role === 'STUDENT'
    ? await db.insert(studentProfiles).values({
      userId: user.id,
      rollNo: input.rollNo ?? `ROLL-${Math.random().toString(36).slice(2, 9)}`,
      programId: input.programId!,
      batch: '2026',
    }).returning()
    : [null];
  return { ...user, studentProfile };
}

export async function createScenario() {
  const passwordHash = await testPasswordHash();
  const [department] = await db.insert(departments).values({ name: 'Test Institute', code: 'TI' }).returning();
  const [program, otherProgram] = await Promise.all([
    db.insert(programs).values({ departmentId: department.id, name: 'BS Computer Science', code: 'BSCS', creditHours: 130 }).returning().then(([row]) => row),
    db.insert(programs).values({ departmentId: department.id, name: 'BS Software Engineering', code: 'BSSE', creditHours: 130 }).returning().then(([row]) => row),
  ]);
  const [semester] = await db.insert(semesters).values({ name: 'Spring 2026', startDate: new Date('2026-02-01'), endDate: new Date('2026-06-30'), isActive: true }).returning();
  const [course, otherCourse] = await Promise.all([
    db.insert(courses).values({ programId: program.id, code: 'CS-101', title: 'Intro to Computing', creditHours: 3 }).returning().then(([row]) => row),
    db.insert(courses).values({ programId: otherProgram.id, code: 'SE-101', title: 'Software Foundations', creditHours: 3 }).returning().then(([row]) => row),
  ]);

  const [admin] = await db.insert(users).values({ email: 'admin@test.local', name: 'Test Admin', role: 'ADMIN', departmentId: department.id, passwordHash }).returning();
  const [tutor] = await db.insert(users).values({ email: 'tutor@test.local', name: 'Test Tutor', role: 'TUTOR', departmentId: department.id, passwordHash }).returning();
  const [otherTutor] = await db.insert(users).values({ email: 'other.tutor@test.local', name: 'Other Tutor', role: 'TUTOR', departmentId: department.id, passwordHash }).returning();

  const [offering] = await db.insert(courseOfferings).values({ courseId: course.id, semesterId: semester.id, tutorId: tutor.id, sectionName: 'A', status: 'ACTIVE', reportingPeriod: 'Spring 2026' }).returning();
  const [otherOffering] = await db.insert(courseOfferings).values({ courseId: otherCourse.id, semesterId: semester.id, tutorId: otherTutor.id, sectionName: 'B', status: 'ACTIVE' }).returning();

  const students = [];
  for (let index = 0; index < 5; index += 1) {
    const student = await createUser({
      email: `student${index}@test.local`,
      name: `Student ${index + 1}`,
      role: 'STUDENT',
      departmentId: department.id,
      programId: program.id,
      rollNo: `BSCS-00${index + 1}`,
    });
    await db.insert(enrollments).values({ studentId: student.studentProfile!.id, offeringId: offering.id });
    students.push(student);
  }
  const outsideStudent = await createUser({
    email: 'outside@test.local',
    name: 'Outside Student',
    role: 'STUDENT',
    departmentId: department.id,
    programId: otherProgram.id,
    rollNo: 'BSSE-001',
  });
  await db.insert(enrollments).values({ studentId: outsideStudent.studentProfile!.id, offeringId: otherOffering.id });

  const [plo] = await db.insert(plos).values({ programId: program.id, code: 'PLO-1', description: 'Apply computing knowledge', bloomDomain: 'COGNITIVE', targetAttainment: 60 }).returning();
  const [otherPlo] = await db.insert(plos).values({ programId: otherProgram.id, code: 'PLO-1', description: 'Apply software engineering knowledge', bloomDomain: 'COGNITIVE', targetAttainment: 60 }).returning();

  const [clo] = await db.insert(clos).values({
      courseId: course.id,
      code: 'CLO-1',
      description: 'Analyze a computing problem and apply an algorithmic solution',
      bloomLevel: 'ANALYZE',
      masteryThreshold: 60,
      approvalStatus: 'APPROVED',
      createdById: tutor.id,
      approvedById: admin.id,
      approvedAt: new Date(),
    }).returning();
  await db.insert(cloPloMappings).values({ cloId: clo.id, ploId: plo.id, weight: 3 });
  const [otherClo] = await db.insert(clos).values({
      courseId: otherCourse.id,
      code: 'CLO-1',
      description: 'Analyze software architecture requirements and constraints',
      bloomLevel: 'ANALYZE',
      masteryThreshold: 60,
      approvalStatus: 'APPROVED',
      createdById: otherTutor.id,
      approvedById: admin.id,
      approvedAt: new Date(),
    }).returning();
  await db.insert(cloPloMappings).values({ cloId: otherClo.id, ploId: otherPlo.id, weight: 3 });

  const [policy] = await db.insert(attainmentPolicies).values({
      name: 'Test policy',
      version: 'test-1',
      config: {
        cloMasteryThreshold: 50,
        cohortAttainmentTarget: 65,
        minCohortSize: 5,
        atRiskBand: 5,
        rounding: 1,
        missingEvidence: 'exclude',
        includeUnapprovedClos: false,
        ploAggregation: 'weighted',
        ploWeighting: 'mapping_weight_and_cohort',
      },
      isActive: true,
      createdById: admin.id,
    }).returning();

  return {
    department,
    program,
    otherProgram,
    semester,
    course,
    otherCourse,
    admin,
    tutor,
    otherTutor,
    students,
    outsideStudent,
    offering,
    otherOffering,
    plo,
    otherPlo,
    clo,
    otherClo,
    policy,
  };
}

export async function createAssessmentWithItems(
  offeringId: string,
  createdById: string,
  cloId: string,
  options: { publish?: boolean; dueAt?: Date | null } = {}
) {
  const [assessment] = await db.insert(assessments).values({
      offeringId,
      title: 'Test assessment',
      type: 'ASSIGNMENT',
      maxMarks: 40,
      dueAt: options.dueAt ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      status: options.publish ? 'PUBLISHED' : 'DRAFT',
      publishedAt: options.publish ? new Date() : null,
      createdById,
    }).returning();
  const items = [];
  for (const itemData of [
    { label: 'Item 1', prompt: 'Explain the solution', maxMarks: 20, position: 0, weight: 1 },
    { label: 'Item 2', prompt: 'Apply the solution', maxMarks: 20, position: 1, weight: 2 },
  ]) {
    const [item] = await db.insert(assessmentItems).values({
      assessmentId: assessment.id,
      label: itemData.label,
      prompt: itemData.prompt,
      maxMarks: itemData.maxMarks,
      position: itemData.position,
    }).returning();
    await db.insert(assessmentItemClos).values({ itemId: item.id, cloId, weight: itemData.weight });
    items.push(item);
  }
  return { ...assessment, items };
}

export async function submitAndGrade(
  assessmentId: string,
  studentId: string,
  gradedById: string,
  marks: number[]
) {
  const items = await db.select().from(assessmentItems)
    .where(eq(assessmentItems.assessmentId, assessmentId))
    .orderBy(asc(assessmentItems.position));
  const [submission] = await db.insert(submissions).values({
      assessmentId,
      studentId,
      content: 'Test submission',
      status: 'GRADED',
      gradedAt: new Date(),
      overallFeedback: 'Test feedback',
    }).returning();
  await db.insert(submissionItemGrades).values(items.map((item, index) => ({
      submissionId: submission.id,
      itemId: item.id,
      marks: marks[index] * Number(item.maxMarks),
      state: 'GRADED' as const,
      gradedById,
      feedback: 'Test item feedback',
    })));
  return submission;
}
