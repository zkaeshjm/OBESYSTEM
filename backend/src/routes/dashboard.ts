import { Router } from 'express';
import { and, count, desc, eq, gte, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { db } from '../lib/db.js';
import { asyncHandler } from '../lib/async-handler.js';
import { authenticate } from '../middleware/auth.js';
import { sendData } from '../lib/http.js';
import { getStudentProfileId } from '../lib/authorization.js';
import {
  assessments,
  attainmentRuns,
  auditLogs,
  courseOfferings,
  courses,
  enrollments,
  improvementActionPlans,
  notifications as notificationTable,
  programs,
  studentProfiles,
  users,
} from '../db/schema.js';

const router = Router();
router.use(authenticate);

function countStatuses(rows: Array<{ status: string }>) {
  return {
    met: rows.filter((row) => row.status === 'MET').length,
    atRisk: rows.filter((row) => row.status === 'AT_RISK').length,
    notMet: rows.filter((row) => row.status === 'NOT_MET').length,
    insufficientData: rows.filter((row) => row.status === 'INSUFFICIENT_DATA').length,
    total: rows.length,
  };
}

router.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const [{ value: unread }] = await db.select({ value: count() }).from(notificationTable)
      .where(and(eq(notificationTable.userId, req.user!.id), isNull(notificationTable.readAt)));
    const notifications = await db.select().from(notificationTable)
      .where(eq(notificationTable.userId, req.user!.id))
      .orderBy(desc(notificationTable.createdAt)).limit(5);

    if (req.user!.role === 'ADMIN') {
      const [
        roleCounts,
        [{ value: programCount }],
        [{ value: courseCount }],
        [{ value: offeringCount }],
        [{ value: studentCount }],
        [{ value: plansOpen }],
        runs,
        auditRows,
        offeringRows,
      ] = await Promise.all([
        db.select({ role: users.role, value: count() }).from(users)
          .where(eq(users.isActive, true)).groupBy(users.role),
        db.select({ value: count() }).from(programs).where(eq(programs.isActive, true)),
        db.select({ value: count() }).from(courses).where(eq(courses.isActive, true)),
        db.select({ value: count() }).from(courseOfferings).where(ne(courseOfferings.status, 'ARCHIVED')),
        db.select({ value: count() }).from(studentProfiles).where(eq(studentProfiles.isActive, true)),
        db.select({ value: count() }).from(improvementActionPlans)
          .where(inArray(improvementActionPlans.status, ['OPEN', 'IN_PROGRESS'])),
        db.query.attainmentRuns.findMany({
          with: {
            offering: { with: { course: { columns: { code: true, title: true } }, semester: { columns: { name: true } } } },
            cloResults: { with: { clo: { columns: { code: true } } } },
            ploResults: { with: { plo: { columns: { code: true } } } },
          },
          orderBy: [desc(attainmentRuns.computedAt)],
          limit: 100,
        }),
        db.query.auditLogs.findMany({
          orderBy: [desc(auditLogs.occurredAt)], limit: 8,
          with: { user: { columns: { name: true } } },
        }).then((rows) => rows.map(({ user, ...row }) => ({ ...row, actor: user }))),
        db.query.courseOfferings.findMany({
          where: ne(courseOfferings.status, 'ARCHIVED'),
          with: {
            course: { columns: { code: true, title: true }, with: { program: { columns: { code: true } } } },
            semester: { columns: { name: true, startDate: true } },
            tutor: { columns: { name: true } },
            enrollments: { columns: { id: true } },
            assessments: { columns: { id: true } },
            attainmentRuns: {
              orderBy: (run, { desc }) => [desc(run.computedAt)], limit: 1,
              columns: { id: true, computedAt: true, isFrozen: true },
            },
          },
          limit: 12,
        }),
      ]);

      const usersByRole = roleCounts.map(({ role, value }) => ({ role, _count: { _all: value } }));
      const latestByOffering = new Map<string, (typeof runs)[number]>();
      for (const run of runs) if (!latestByOffering.has(run.offeringId)) latestByOffering.set(run.offeringId, run);
      const latestRuns = [...latestByOffering.values()];
      const cloStatuses = countStatuses(latestRuns.flatMap((run) => run.cloResults));
      const recentAudit = auditRows;
      const offerings = offeringRows.map(({ enrollments: enrolled, assessments: assessmentRows, ...offering }) => ({
        ...offering,
        _count: { enrollments: enrolled.length, assessments: assessmentRows.length },
      }));
      offerings.sort((a, b) => b.semester.startDate.getTime() - a.semester.startDate.getTime() || a.course.code.localeCompare(b.course.code));

      return sendData(res, {
        role: 'ADMIN',
        cards: [
          { key: 'students', label: 'Active students', value: studentCount, detail: `${usersByRole.find((row) => row.role === 'TUTOR')?._count._all ?? 0} tutors` },
          { key: 'programs', label: 'Programmes', value: programCount, detail: `${courseCount} active courses` },
          { key: 'offerings', label: 'Course offerings', value: offeringCount, detail: 'Current and historical' },
          { key: 'attainment', label: 'Calculated offerings', value: latestRuns.length, detail: `${cloStatuses.notMet} CLO gaps` },
          { key: 'plans', label: 'Open improvement plans', value: plansOpen, detail: 'Across all offerings' },
          { key: 'unread', label: 'Unread notifications', value: unread, detail: 'Your inbox' },
        ],
        cloStatuses,
        offerings,
        recentRuns: latestRuns.slice(0, 6).map((run) => ({
          id: run.id,
          offeringId: run.offeringId,
          isFrozen: run.isFrozen,
          computedAt: run.computedAt,
          course: run.offering.course,
          semester: run.offering.semester,
          statuses: countStatuses(run.cloResults),
        })),
        recentAudit,
        notifications,
        usersByRole,
      });
    }

    if (req.user!.role === 'TUTOR') {
      const tutorOfferings = db.select({ id: courseOfferings.id }).from(courseOfferings)
        .where(and(eq(courseOfferings.tutorId, req.user!.id), ne(courseOfferings.status, 'ARCHIVED')));
      const [offerings, pendingGrading, upcoming, plans, runs] = await Promise.all([
        db.query.courseOfferings.findMany({
          where: and(eq(courseOfferings.tutorId, req.user!.id), ne(courseOfferings.status, 'ARCHIVED')),
          with: {
            course: { columns: { code: true, title: true }, with: { program: { columns: { code: true } } } },
            semester: { columns: { name: true, isActive: true, startDate: true } },
            enrollments: { columns: { id: true } },
            assessments: { columns: { id: true } },
            attainmentRuns: {
              orderBy: (run, { desc }) => [desc(run.computedAt)], limit: 1,
              columns: { id: true, computedAt: true, isFrozen: true },
            },
          },
          limit: 100,
        }),
        db.query.submissions.findMany({
          where: (submission, { and, inArray }) => and(
            inArray(submission.status, ['SUBMITTED', 'LATE']),
            inArray(submission.assessmentId, db.select({ id: assessments.id }).from(assessments)
              .where(inArray(assessments.offeringId, tutorOfferings))),
          ),
          with: {
            student: { with: { user: { columns: { name: true } } } },
            assessment: { columns: { id: true, title: true }, with: { offering: { with: { course: { columns: { code: true } } } } } },
          },
          orderBy: (submission, { asc }) => [asc(submission.submittedAt)],
          limit: 10,
        }),
        db.query.assessments.findMany({
          where: and(
            eq(assessments.status, 'PUBLISHED'),
            gte(assessments.dueAt, new Date()),
            inArray(assessments.offeringId, tutorOfferings),
          ),
          with: {
            offering: { columns: { id: true }, with: { course: { columns: { code: true } } } },
            submissions: { columns: { id: true } },
          },
          orderBy: (assessment, { asc }) => [asc(assessment.dueAt)],
          limit: 6,
        }),
        db.query.improvementActionPlans.findMany({
          where: and(
            inArray(improvementActionPlans.offeringId, tutorOfferings),
            inArray(improvementActionPlans.status, ['OPEN', 'IN_PROGRESS']),
          ),
          with: { offering: { with: { course: { columns: { code: true } } } }, clo: { columns: { code: true } } },
          orderBy: [desc(improvementActionPlans.createdAt)],
          limit: 6,
        }),
        db.query.attainmentRuns.findMany({
          where: inArray(attainmentRuns.offeringId, tutorOfferings),
          with: {
            cloResults: {
              with: { clo: { columns: { code: true, description: true } } },
            },
            ploResults: { columns: { status: true } },
            offering: { with: { course: { columns: { code: true } } } },
          },
          orderBy: [desc(attainmentRuns.computedAt)],
          limit: 50,
        }),
      ]);

      const latestByOffering = new Map<string, (typeof runs)[number]>();
      for (const run of runs) if (!latestByOffering.has(run.offeringId)) latestByOffering.set(run.offeringId, run);
      const latestRuns = [...latestByOffering.values()];
      const cloStatuses = countStatuses(latestRuns.flatMap((run) => run.cloResults));
      const gaps = latestRuns.flatMap((run) =>
        run.cloResults
          .filter((result) => result.status === 'NOT_MET' || result.status === 'AT_RISK')
          .map((result) => ({
            cloCode: result.clo.code,
            description: result.clo.description,
            course: run.offering.course.code,
            attainmentPct: Number(result.attainmentPct),
            targetPct: Number(result.targetPct),
            status: result.status,
          }))
      );
      const studentIds = await db.selectDistinct({ studentId: enrollments.studentId })
        .from(enrollments).innerJoin(courseOfferings, eq(enrollments.offeringId, courseOfferings.id))
        .where(and(eq(courseOfferings.tutorId, req.user!.id), eq(enrollments.status, 'ENROLLED')));
      const offeringsView = offerings.map(({ enrollments: enrolled, assessments: offeredAssessments, ...offering }) => ({
        ...offering,
        _count: { enrollments: enrolled.length, assessments: offeredAssessments.length },
      }));
      const upcomingView = upcoming.map(({ submissions: submitted, ...assessment }) => ({
        ...assessment,
        _count: { submissions: submitted.length },
      }));

      return sendData(res, {
        role: 'TUTOR',
        cards: [
          { key: 'offerings', label: 'Assigned offerings', value: offeringsView.length, detail: 'Active and completed' },
          { key: 'students', label: 'Enrolled students', value: studentIds.length, detail: 'Distinct across offerings' },
          { key: 'pending', label: 'Submissions to grade', value: pendingGrading.length, detail: 'Oldest shown first' },
          { key: 'attainment', label: 'Calculated offerings', value: latestRuns.length, detail: `${cloStatuses.notMet} CLO gaps` },
          { key: 'plans', label: 'Open improvement plans', value: plans.length, detail: 'Assigned to your courses' },
          { key: 'unread', label: 'Unread notifications', value: unread, detail: 'Your inbox' },
        ],
        offerings: offeringsView,
        pendingGrading,
        upcoming: upcomingView,
        plans,
        gaps: gaps.slice(0, 8),
        cloStatuses,
        notifications,
      });
    }

    // Student
    const profileId = await getStudentProfileId(req.user!.id);
    const enrolledCourses = await db.query.enrollments.findMany({
      where: and(eq(enrollments.studentId, profileId), inArray(enrollments.status, ['ENROLLED', 'COMPLETED'])),
      with: {
        offering: {
          with: {
            course: { columns: { code: true, title: true } },
            semester: { columns: { name: true } },
            tutor: { columns: { name: true } },
            attainmentRuns: {
              orderBy: (run, { desc }) => [desc(run.computedAt)],
              limit: 1,
              with: {
                cloResults: {
                  with: { clo: { columns: { code: true, description: true } } },
                },
              },
            },
          },
        },
      },
      orderBy: [desc(enrollments.enrolledAt)],
    });

    const offeringIds = enrolledCourses.map((enrollment) => enrollment.offeringId);
    const [upcoming, publishedResults] = await Promise.all([
      db.query.assessments.findMany({
        where: and(
          inArray(assessments.offeringId, offeringIds),
          eq(assessments.status, 'PUBLISHED'),
          or(isNull(assessments.dueAt), gte(assessments.dueAt, new Date())),
        ),
        with: {
          offering: { columns: { id: true }, with: { course: { columns: { code: true, title: true } } } },
          submissions: {
            where: (submission, { eq }) => eq(submission.studentId, profileId),
            columns: { id: true, status: true, submittedAt: true },
          },
        },
        orderBy: (assessment, { asc }) => [asc(assessment.dueAt)],
        limit: 8,
      }),
      db.query.assessments.findMany({
        where: and(inArray(assessments.offeringId, offeringIds), isNotNull(assessments.resultsPublishedAt)),
        with: {
          offering: { with: { course: { columns: { code: true } } } },
          submissions: {
            where: (submission, { eq }) => eq(submission.studentId, profileId),
            columns: {
              id: true,
              status: true,
              overallFeedback: true,
            },
            with: {
              grades: { columns: { marks: true }, with: { item: { columns: { maxMarks: true, label: true } } } },
            },
          },
        },
        orderBy: [desc(assessments.resultsPublishedAt)],
        limit: 8,
      }),
    ]);

    const cloScores = enrolledCourses.flatMap((enrollment) => {
      const run = enrollment.offering.attainmentRuns[0];
      if (!run) return [];
      return run.cloResults.map((result) => ({
        offeringId: enrollment.offeringId,
        course: enrollment.offering.course.code,
        cloCode: result.clo.code,
        description: result.clo.description,
        cohortAttainmentPct: Number(result.attainmentPct),
        cohortStatus: result.status,
      }));
    });

    return sendData(res, {
      role: 'STUDENT',
      cards: [
        { key: 'courses', label: 'Enrolled courses', value: enrolledCourses.length, detail: 'Current and completed' },
        { key: 'upcoming', label: 'Open assessments', value: upcoming.filter((assessment) => assessment.submissions.length === 0).length, detail: 'Not yet submitted' },
        { key: 'results', label: 'Published results', value: publishedResults.length, detail: 'With tutor feedback' },
        { key: 'outcomes', label: 'Tracked CLOs', value: cloScores.length, detail: 'Across calculated courses' },
        { key: 'unread', label: 'Unread notifications', value: unread, detail: 'Your inbox' },
      ],
      enrollments: enrolledCourses,
      upcoming,
      publishedResults,
      cloScores,
      notifications,
    });
  })
);

export default router;
