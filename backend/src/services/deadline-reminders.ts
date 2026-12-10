import { and, eq, gt, inArray, lte } from 'drizzle-orm';
import { db } from '../lib/db.js';
import { assessments, notifications } from '../db/schema.js';

/**
 * Idempotent deadline reminders for assessments due in the next 48 hours.
 * A unique dedupeKey means running the job repeatedly cannot spam recipients.
 * Only assessments that were actually published are considered.
 */
export async function runDeadlineReminders(tutorId?: string) {
  const now = new Date();
  const horizon = new Date(now.getTime() + 48 * 60 * 60 * 1000);

  const matchingAssessments = await db.query.assessments.findMany({
    where: and(
      eq(assessments.status, 'PUBLISHED'),
      gt(assessments.dueAt, now),
      lte(assessments.dueAt, horizon),
    ),
    with: {
      offering: {
        with: {
          course: { columns: { code: true, title: true } },
          semester: { columns: { name: true } },
          enrollments: {
            where: (enrollment, { eq }) => eq(enrollment.status, 'ENROLLED'),
            with: { student: { columns: { userId: true } } },
          },
        },
      },
      submissions: { columns: { studentId: true } },
    },
  });
  const dueAssessments = tutorId
    ? matchingAssessments.filter((assessment) => assessment.offering.tutorId === tutorId)
    : matchingAssessments;

  let created = 0;
  for (const assessment of dueAssessments) {
    const submitted = new Set(assessment.submissions.map((submission) => submission.studentId));
    const pending = assessment.offering.enrollments.filter((enrollment) => !submitted.has(enrollment.studentId));
    if (pending.length === 0) continue;

    const rows = await db.insert(notifications).values(pending.map((enrollment) => ({
        userId: enrollment.student.userId,
        type: 'DEADLINE_APPROACHING' as const,
        title: 'Assessment deadline approaching',
        body: `${assessment.title} (${assessment.offering.course.code}) is due ${assessment.dueAt!.toISOString().slice(0, 16).replace('T', ' ')} UTC.`,
        link: `/assessments/${assessment.id}`,
        dedupeKey: `deadline:${assessment.id}:${enrollment.student.userId}`,
      }))).onConflictDoNothing().returning({ id: notifications.id });
    if (rows.length > 0) {
      await db.update(notifications)
        .set({ deliveryStatus: 'DELIVERED', deliveredAt: new Date() })
        .where(inArray(notifications.id, rows.map((row) => row.id)));
      created += rows.length;
    }
  }

  return { assessmentsScanned: dueAssessments.length, notificationsCreated: created, windowHours: 48 };
}
