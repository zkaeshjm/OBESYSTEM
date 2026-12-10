/**
 * Read-only database integrity scan for the OBE system.
 *
 * Connects with Drizzle to the configured DATABASE_URL and runs orphan /
 * duplicate / consistency probes. Prints a report; performs ZERO writes.
 * Used by the system audit (docs/SYSTEM_REPORT.md) — safe to run anywhere.
 */
import { sql } from 'drizzle-orm';
import { db, disconnectDb } from '../src/lib/db.js';

const queryRows = async (query: string) => (await db.execute(sql.raw(query))).rows;
const queryCount = async (query: string) => {
  const rows = await queryRows(query);
  return Number((rows[0] as { count: string | number }).count);
};

async function main() {
  const checks: Array<{ name: string; result: unknown }> = [];
  const check = async <T>(name: string, fn: () => Promise<T>) => {
    checks.push({ name, result: await fn() });
  };

  console.log('== Read-only OBE database integrity scan ==\n');

  // A. Orphan / missing profiles ------------------------------------------------
  await check('students with an auth account but missing profile (STUDENT role, no studentProfile)', () =>
    queryCount(`SELECT COUNT(*) AS count FROM users u LEFT JOIN student_profiles sp ON sp."userId" = u.id WHERE u.role = 'STUDENT' AND sp.id IS NULL`),
  );
  await check('orphaned student profiles (no auth identity; impossible via FK, SQL-proven)', () =>
    queryRows('SELECT sp.id FROM student_profiles sp LEFT JOIN users u ON u.id = sp."userId" WHERE u.id IS NULL'),
  );
  await check('duplicate student profiles per user', () =>
    queryRows('SELECT "userId", COUNT(*) AS count FROM student_profiles GROUP BY "userId" HAVING COUNT(*) > 1'),
  );
  await check('duplicate roll numbers', () =>
    queryRows('SELECT "rollNo" AS "roll_no", COUNT(*) FROM student_profiles GROUP BY "rollNo" HAVING COUNT(*) > 1'),
  );

  // B. Identity consistency -----------------------------------------------------
  await check('duplicate e-mails among users', () =>
    queryRows('SELECT email, COUNT(*) FROM users GROUP BY email HAVING COUNT(*) > 1'),
  );
  await check('duplicate employee numbers (non-null only)', () =>
    queryRows('SELECT "employeeNo" AS "employee_no", COUNT(*) FROM users WHERE "employeeNo" IS NOT NULL GROUP BY "employeeNo" HAVING COUNT(*) > 1'),
  );
  await check('STUDENT accounts without a student profile', () =>
    queryCount(`SELECT COUNT(*) AS count FROM users u LEFT JOIN student_profiles sp ON sp."userId" = u.id WHERE u.role = 'STUDENT' AND sp.id IS NULL`),
  );
  await check('users with a not-yet-live role value', () =>
    queryRows("SELECT role, COUNT(*) FROM users WHERE role NOT IN ('ADMIN','TUTOR','STUDENT') GROUP BY role"),
  );

  // C. Enrolment and offering integrity ----------------------------------------
  await check('duplicate enrollments (student+offering)', () =>
    queryRows('SELECT "studentId", "offeringId", COUNT(*) FROM enrollments GROUP BY "studentId", "offeringId" HAVING COUNT(*) > 1'),
  );
  await check('enrollments pointing to a different-programme student (warning-level)', () =>
    queryRows(`SELECT e.id AS "enrollment_id" FROM enrollments e
        JOIN course_offerings o ON o.id = e."offeringId"
        JOIN courses c ON c.id = o."courseId"
        JOIN student_profiles sp ON sp.id = e."studentId"
        WHERE c."programId" <> sp."programId"`),
  );
  await check('offerings assigned to a deactivated tutor (warning-level)', () =>
    queryCount(`SELECT COUNT(*) AS count FROM course_offerings o JOIN users u ON u.id = o."tutorId" WHERE u."isActive" = false`),
  );
  await check('enrollments on offerings taught by the same tutor to their own student profile', () =>
    queryRows(`SELECT e.id FROM enrollments e
        JOIN student_profiles sp ON sp.id = e."studentId"
        JOIN course_offerings o ON o.id = e."offeringId"
        WHERE o."tutorId" = sp."userId"`),
  );

  // D. Outcome and assessment dangling references ------------------------------
  await check('CLO approval without approver id/time mismatch', () =>
    queryRows(`SELECT id FROM clos
        WHERE ("approvalStatus" = 'APPROVED' AND ("approvedAt" IS NULL OR "approvedById" IS NULL))
           OR ("approvalStatus" <> 'APPROVED' AND ("approvedAt" IS NOT NULL OR "approvedById" IS NOT NULL))`),
  );
  await check('CLO–PLO mappings across different programmes (must be zero)', () =>
    queryRows(`SELECT m.id FROM clo_plo_mappings m
        JOIN clos c ON c.id = m."cloId"
        JOIN courses k ON k.id = c."courseId"
        JOIN plos p ON p.id = m."ploId"
        WHERE k."programId" <> p."programId"`),
  );
  await check('assessment item CLO mappings to CLOs of another course (must be zero)', () =>
    queryRows(`SELECT ai.id AS item_id, aic."cloId" FROM assessment_item_clos aic
        JOIN assessment_items ai ON ai.id = aic."itemId"
        JOIN assessments a ON a.id = ai."assessmentId"
        JOIN course_offerings o ON o.id = a."offeringId"
        JOIN clos c ON c.id = aic."cloId"
        WHERE o."courseId" <> c."courseId"`),
  );
  await check('submission item grades exceeding max marks', () =>
    queryRows(`SELECT g.id FROM submission_item_grades g
        JOIN assessment_items i ON i.id = g."itemId"
        WHERE g.marks > i."maxMarks"`),
  );

  // E. Session/token hygiene ----------------------------------------------------
  await check('orphaned refresh tokens (missing user; impossible via FK, SQL-proven)', () =>
    queryRows('SELECT t.id FROM refresh_tokens t LEFT JOIN users u ON u.id = t."userId" WHERE u.id IS NULL'),
  );
  await check('inactive users still holding un-revoked refresh tokens', () =>
    queryCount(`SELECT COUNT(*) AS count FROM users u WHERE u."isActive" = false AND NOT EXISTS (SELECT 1 FROM refresh_tokens t WHERE t."userId" = u.id AND t."revokedAt" IS NULL)`),
  );
  await check('un-revoked expired refresh tokens', () =>
    queryCount(`SELECT COUNT(*) AS count FROM refresh_tokens WHERE "revokedAt" IS NULL AND "expiresAt" < NOW()`),
  );
  await check('awaiting-lockout users (failed>=5, no lock)', () =>
    queryCount(`SELECT COUNT(*) AS count FROM users WHERE "failedLoginCount" >= 5 AND "lockedUntil" IS NULL`),
  );

  // F. Shape of the institution -------------------------------------------------
  await check('institution shape summary', () =>
    Promise.all([
      queryRows(`SELECT role, "isActive", COUNT(*) AS count FROM users GROUP BY role, "isActive" ORDER BY role ASC`),
      ...[
        'student_profiles', 'enrollments', 'course_offerings', 'courses', 'clos',
        'plos', 'clo_plo_mappings', 'assessments', 'submissions', 'audit_logs', 'notifications',
      ].map((table) => queryCount(`SELECT COUNT(*) AS count FROM ${table}`)),
    ]),
  );

  for (const { name, result } of checks) {
    console.log(`- ${name}: ${JSON.stringify(result, (_key, value) => (typeof value === 'bigint' ? Number(value) : value))}`);
  }
}

main()
  .then(async () => {
    await disconnectDb();
    process.exit(0);
  })
  .catch(async (error) => {
    console.error('Scan failed:', error);
    await disconnectDb();
    process.exit(1);
  });
