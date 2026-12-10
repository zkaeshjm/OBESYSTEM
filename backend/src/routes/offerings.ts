import { Router } from 'express';
import { and, asc, count, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../lib/db.js';
import { asyncHandler } from '../lib/async-handler.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { validate } from '../middleware/validate.js';
import { adminOnly, authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../lib/audit.js';
import { notify } from '../lib/notify.js';
import { readPagination, sendData, sendPaginated } from '../lib/http.js';
import { getManagedOffering, getOfferingForViewer, getStudentProfileId } from '../lib/authorization.js';
import {
  assessments,
  attainmentRuns,
  courseOfferings,
  courses,
  enrollments,
  semesters,
  studentProfiles,
  users,
} from '../db/schema.js';

const router = Router();
router.use(authenticate);

const offeringSchema = z.object({
  courseId: z.string().uuid(),
  semesterId: z.string().uuid(),
  tutorId: z.string().uuid(),
  sectionName: z.string().trim().min(1).max(80),
  status: z.enum(['PLANNED', 'ACTIVE', 'COMPLETED', 'ARCHIVED']).optional(),
  reportingPeriod: z.string().trim().max(80).optional().nullable(),
});

async function assertTutor(tutorId: string) {
  const [tutor] = await db.select({ role: users.role, isActive: users.isActive, name: users.name })
    .from(users).where(eq(users.id, tutorId)).limit(1);
  if (!tutor || tutor.role !== 'TUTOR') throw badRequest('The selected user is not a tutor');
  if (!tutor.isActive) throw badRequest('The selected tutor account is inactive');
  return tutor;
}

router.get(
  '/offerings',
  asyncHandler(async (req, res) => {
    const pagination = readPagination(req.query as Record<string, unknown>);
    const { courseId, semesterId, tutorId, programId, status } = req.query;
    const conditions = [
      typeof courseId === 'string' && courseId ? eq(courseOfferings.courseId, courseId) : undefined,
      typeof semesterId === 'string' && semesterId ? eq(courseOfferings.semesterId, semesterId) : undefined,
      typeof tutorId === 'string' && tutorId ? eq(courseOfferings.tutorId, tutorId) : undefined,
      typeof programId === 'string' && programId
        ? inArray(courseOfferings.courseId, db.select({ id: courses.id }).from(courses).where(eq(courses.programId, programId)))
        : undefined,
      typeof status === 'string' && status ? eq(courseOfferings.status, status as 'PLANNED' | 'ACTIVE' | 'COMPLETED' | 'ARCHIVED') : undefined,
    ];

    if (req.user!.role === 'TUTOR') conditions.push(eq(courseOfferings.tutorId, req.user!.id));
    if (req.user!.role === 'STUDENT') {
      const profileId = await getStudentProfileId(req.user!.id);
      conditions.push(inArray(courseOfferings.id, db.select({ offeringId: enrollments.offeringId }).from(enrollments)
        .where(and(eq(enrollments.studentId, profileId), inArray(enrollments.status, ['ENROLLED', 'COMPLETED'])))));
    }

    const where = conditions.some(Boolean) ? and(...conditions.filter((item) => item !== undefined)) : undefined;
    const [offeringIds, [{ value: total }]] = await Promise.all([
      db.select({ id: courseOfferings.id }).from(courseOfferings)
        .innerJoin(semesters, eq(courseOfferings.semesterId, semesters.id))
        .innerJoin(courses, eq(courseOfferings.courseId, courses.id))
        .where(where)
        .orderBy(desc(semesters.startDate), asc(courses.code), asc(courseOfferings.sectionName))
        .offset(pagination.skip).limit(pagination.limit),
      db.select({ value: count() }).from(courseOfferings)
        .innerJoin(courses, eq(courseOfferings.courseId, courses.id)).where(where),
    ]);
    const orderedIds = offeringIds.map(({ id }) => id);
    const unsortedRows = orderedIds.length ? await db.query.courseOfferings.findMany({
        where: inArray(courseOfferings.id, orderedIds),
        with: {
          course: { columns: { id: true, code: true, title: true, programId: true }, with: { program: { columns: { id: true, code: true, name: true } } } },
          semester: { columns: { id: true, name: true, isActive: true } },
          tutor: { columns: { id: true, name: true, email: true } },
          enrollments: { columns: { id: true } },
          assessments: { columns: { id: true } },
          attainmentRuns: {
            orderBy: (run, { desc }) => [desc(run.computedAt)],
            limit: 1,
            columns: { id: true, computedAt: true, isFrozen: true, policyVersion: true },
          },
        },
      }) : [];
    const rowsById = new Map(unsortedRows.map((row) => [row.id, row]));
    const rows = orderedIds.map((id) => rowsById.get(id)!).map(({ enrollments: enrolled, assessments: offeredAssessments, ...row }) => ({
      ...row,
      _count: { enrollments: enrolled.length, assessments: offeredAssessments.length },
    }));
    return sendPaginated(res, rows, pagination, total);
  })
);

router.post(
  '/offerings',
  adminOnly,
  validate(offeringSchema),
  asyncHandler(async (req, res) => {
    await assertTutor(req.body.tutorId);
    const [course, semester] = await Promise.all([
      db.query.courses.findFirst({ where: eq(courses.id, req.body.courseId) }),
      db.query.semesters.findFirst({ where: eq(semesters.id, req.body.semesterId) }),
    ]);
    if (!course) throw notFound('Course');
    if (!semester) throw notFound('Academic session');
    const [created] = await db.insert(courseOfferings).values(req.body).returning();
    const row = await db.query.courseOfferings.findFirst({
      where: eq(courseOfferings.id, created.id),
      with: {
        course: { columns: { code: true, title: true } },
        semester: { columns: { name: true } },
        tutor: { columns: { id: true, name: true } },
      },
    });
    if (!row) throw notFound('Course offering');
    await audit(req, {
      action: 'INSERT',
      entityType: 'CourseOffering',
      entityId: row.id,
      metadata: { courseId: row.courseId, tutorId: row.tutorId, semesterId: row.semesterId },
    });
    await notify({
      userIds: [row.tutorId],
      type: 'COURSE_ASSIGNMENT',
      title: 'New course assignment',
      body: `You have been assigned ${row.course.code} — ${row.course.title} (${row.sectionName ?? ''}, ${row.semester.name}).`,
      link: `/offerings/${row.id}`,
    });
    return sendData(res, row, { status: 201 });
  })
);

router.get(
  '/offerings/:id',
  validate(z.object({ id: z.string().uuid() }), 'params'),
  asyncHandler(async (req, res) => {
    const offering = await getOfferingForViewer(req.user!, String(req.params.id));
    const isManager = req.user!.role === 'ADMIN' || req.user!.role === 'TUTOR';

    const profileId = isManager ? null : await getStudentProfileId(req.user!.id);
    const detail = await db.query.courseOfferings.findFirst({
      where: eq(courseOfferings.id, offering.id),
      with: {
        course: {
          with: {
            program: { columns: { id: true, code: true, name: true } },
            clos: {
              where: (clo, { and, eq, isNull }) => and(
                isNull(clo.archivedAt),
                ...(isManager ? [] : [eq(clo.approvalStatus, 'APPROVED')]),
              ),
              orderBy: (clo, { asc }) => [asc(clo.code)],
              with: { cloPloMappings: { with: { plo: true } } },
            },
          },
        },
        semester: true,
        tutor: { columns: { id: true, name: true, email: true } },
        enrollments: isManager
          ? {
              with: {
                student: { with: { user: { columns: { id: true, name: true, email: true, isActive: true } } } },
              },
            }
          : {
              where: (enrollment, { eq }) => eq(enrollment.studentId, profileId!),
              columns: { id: true, status: true, enrolledAt: true },
            },
        assessments: {
          where: (assessment, { inArray }) => isManager
            ? undefined
            : inArray(assessment.status, ['PUBLISHED', 'CLOSED']),
          with: {
            assessmentItems: { columns: { id: true } },
            submissions: { columns: { id: true } },
          },
          orderBy: (assessment, { desc }) => [desc(assessment.createdAt)],
        },
        attainmentRuns: {
          orderBy: (run, { desc }) => [desc(run.computedAt)],
          limit: 3,
          columns: {
            id: true,
            computedAt: true,
            isFrozen: true,
            policyVersion: true,
            engineVersion: true,
            reportingPeriod: true,
          },
          with: {
            cloResults: { columns: { id: true } },
            ploResults: { columns: { id: true } },
          },
        },
      },
    });
    if (!detail) throw notFound('Course offering');
    if (isManager) {
      detail.enrollments.sort((a, b) => {
        if ('student' in a && 'student' in b) return a.student.rollNo.localeCompare(b.student.rollNo);
        return 0;
      });
    }
    const assessmentView = detail.assessments.map(({ assessmentItems, submissions: submitted, ...assessment }) => ({
      ...assessment,
      _count: { items: assessmentItems.length, submissions: submitted.length },
    }));
    const runView = detail.attainmentRuns.map(({ cloResults, ploResults, ...run }) => ({
      ...run,
      _count: { cloResults: cloResults.length, ploResults: ploResults.length },
    }));
    return sendData(res, { ...detail, assessments: assessmentView, attainmentRuns: runView });
  })
);

router.patch(
  '/offerings/:id',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  validate(offeringSchema.partial()),
  asyncHandler(async (req, res) => {
    if (req.body.tutorId) await assertTutor(req.body.tutorId);
    const previous = await db.query.courseOfferings.findFirst({
      where: eq(courseOfferings.id, String(req.params.id)),
    });
    if (!previous) throw notFound('Course offering');
    await db.update(courseOfferings).set(req.body).where(eq(courseOfferings.id, String(req.params.id)));
    const row = await db.query.courseOfferings.findFirst({
      where: eq(courseOfferings.id, String(req.params.id)),
      with: { course: { columns: { code: true, title: true } }, tutor: { columns: { id: true, name: true } } },
    });
    if (!row) throw notFound('Course offering');
    await audit(req, {
      action: 'UPDATE',
      entityType: 'CourseOffering',
      entityId: row.id,
      metadata: { fields: Object.keys(req.body) },
    });
    if (req.body.tutorId && req.body.tutorId !== previous.tutorId) {
      await notify({
        userIds: [req.body.tutorId, previous.tutorId],
        type: 'COURSE_ASSIGNMENT',
        title: 'Course assignment changed',
        body: `${row.course.code} — ${row.course.title} is now assigned to ${row.tutor.name}.`,
        link: `/offerings/${row.id}`,
      });
    }
    return sendData(res, row);
  })
);

router.delete(
  '/offerings/:id',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  asyncHandler(async (req, res) => {
    const [row] = await db.update(courseOfferings).set({ status: 'ARCHIVED' })
      .where(eq(courseOfferings.id, String(req.params.id))).returning();
    if (!row) throw notFound('Course offering');
    await audit(req, { action: 'UPDATE', entityType: 'CourseOffering', entityId: row.id, metadata: { archived: true } });
    return sendData(res, row);
  })
);

/* ------------------------- Roster progress ----------------------------- */
// Per-student progress indicators for a single offering. The figures are
// derived only from persisted, publication-gated evidence:
//  - submissionsCount / assessmentsCount  (all published assessments of the offering)
//  - averageEarnedPct, publishedAssessmentCount / totalAssessmentsCount (grades that
//    have actually been published to students; unpublished marks never leak)
//  - cloMastery: per-CLO mastery from the offering's latest attainment run, but
//    only for students who are enrolled. Missing evidence is surfaced as
//    null + INSUFFICIENT_DATA, never as a fabricated number.
router.get(
  '/offerings/:id/roster-progress',
  requireRole('ADMIN', 'TUTOR'),
  validate(z.object({ id: z.string().uuid() }), 'params'),
  asyncHandler(async (req, res) => {
    const managedOffering = await getManagedOffering(req.user!, String(req.params.id));
    const offering = await db.query.courseOfferings.findFirst({
      where: eq(courseOfferings.id, managedOffering.id),
      with: { course: { columns: { code: true, title: true } }, semester: { columns: { name: true } } },
    });
    if (!offering) throw notFound('Course offering');

    const [rosterEnrollments, [{ value: allAssessments }], latestRun] = await Promise.all([
      db.query.enrollments.findMany({
        where: and(eq(enrollments.offeringId, offering.id), inArray(enrollments.status, ['ENROLLED', 'COMPLETED'])),
        with: { student: { with: { user: { columns: { id: true, name: true, email: true } } } } },
      }),
      db.select({ value: count() }).from(assessments)
        .where(and(eq(assessments.offeringId, offering.id), inArray(assessments.status, ['PUBLISHED', 'CLOSED']))),
      db.query.attainmentRuns.findFirst({
        where: eq(attainmentRuns.offeringId, offering.id),
        with: {
          cloResults: {
            with: { clo: { columns: { code: true, description: true, masteryThreshold: true } } },
          },
        },
        orderBy: [desc(attainmentRuns.computedAt)],
      }),
    ]);

    // Read every submission for this offering so the roster can distinguish
    // submitted, pending, graded-but-unpublished and published evidence. The
    // offering predicate is deliberate: student IDs can be enrolled in more
    // than one offering, so a student lookup alone would leak cross-course
    // progress into this roster.
    const studentIds = rosterEnrollments.map((enrollment) => enrollment.studentId);
    const submissions =
      studentIds.length && allAssessments > 0
        ? await db.query.submissions.findMany({
            where: (submission, { and, inArray }) => and(
              inArray(submission.studentId, studentIds),
              inArray(submission.assessmentId, db.select({ id: assessments.id }).from(assessments)
                .where(and(eq(assessments.offeringId, offering.id), inArray(assessments.status, ['PUBLISHED', 'CLOSED'])))),
            ),
            columns: {
              studentId: true,
              assessmentId: true,
              status: true,
            },
            with: {
              assessment: { columns: { resultsPublishedAt: true } },
              grades: { columns: { marks: true }, with: { item: { columns: { maxMarks: true } } } },
            },
          })
        : [];

    const earnedByStudent = new Map<string, { earned: number; max: number; assessmentsCount: number }>();
    const submittedByStudent = new Map<string, number>();
    const pendingByStudent = new Map<string, number>();
    const unpublishedByStudent = new Map<string, number>();
    for (const row of submissions) {
      submittedByStudent.set(row.studentId, (submittedByStudent.get(row.studentId) ?? 0) + 1);
      if (row.status === 'SUBMITTED' || row.status === 'LATE') {
        pendingByStudent.set(row.studentId, (pendingByStudent.get(row.studentId) ?? 0) + 1);
        continue;
      }
      if (!row.assessment.resultsPublishedAt) {
        unpublishedByStudent.set(row.studentId, (unpublishedByStudent.get(row.studentId) ?? 0) + 1);
        continue;
      }
      if (row.status !== 'GRADED' && row.status !== 'RETURNED') continue;
      const entry = earnedByStudent.get(row.studentId) ?? { earned: 0, max: 0, assessmentsCount: 0 };
      entry.earned += row.grades.reduce((sum, grade) => sum + Number(grade.marks), 0);
      entry.max += row.grades.reduce((sum, grade) => sum + Number(grade.item.maxMarks), 0);
      entry.assessmentsCount += 1;
      earnedByStudent.set(row.studentId, entry);
    }

    const roster = rosterEnrollments.map((enrollment) => {
      const gradeTotals = earnedByStudent.get(enrollment.studentId);
      const pct =
        gradeTotals && gradeTotals.max > 0 ? Math.round((gradeTotals.earned / gradeTotals.max) * 1000) / 10 : null;
      return {
        enrollmentId: enrollment.id,
        student: {
          id: enrollment.student.id,
          rollNo: enrollment.student.rollNo,
          name: enrollment.student.user.name,
          email: enrollment.student.user.email,
        },
        enrollmentStatus: enrollment.status,
        // Submission completion is based on any submitted work; published
        // grade averages deliberately use only result-published evidence.
        submittedAssessmentCount: submittedByStudent.get(enrollment.studentId) ?? 0,
        submissionCompletionPct:
          allAssessments > 0 ? Math.round(((submittedByStudent.get(enrollment.studentId) ?? 0) / allAssessments) * 1000) / 10 : null,
        gradedAssessmentCount: gradeTotals?.assessmentsCount ?? 0,
        totalAssessmentCount: allAssessments,
        publishedAveragePct: pct,
        pendingGradingCount: pendingByStudent.get(enrollment.studentId) ?? 0,
        unpublishedGradedCount: unpublishedByStudent.get(enrollment.studentId) ?? 0,
        submittedCount: submittedByStudent.get(enrollment.studentId) ?? 0,
      };
    });

    // CLO mastery per student comes from the score snapshot stored with the
    // latest run. Older runs without individual snapshots intentionally remain
    // null rather than being reconstructed from newer marks.
    const cloMastery = latestRun
      ? roster.map((entry) => ({
          studentId: entry.student.id,
          outcomes: latestRun.cloResults.map((result) => {
            const evidence = result.evidenceJson as { studentScores?: Array<{ studentId: string; score: number; mastered: boolean }> } | null;
            const score = evidence?.studentScores?.find((candidate) => candidate.studentId === entry.student.id);
            return {
              cloCode: result.clo.code,
              description: result.clo.description,
              status: score ? (score.mastered ? 'MET' : 'NOT_MET') : 'INSUFFICIENT_DATA',
              cohortStatus: result.status,
              cohortAttainmentPct: Number(result.attainmentPct),
              masteryThreshold: Number(result.clo.masteryThreshold),
              studentScore: score?.score ?? null,
            };
          }),
        }))
      : [];

    return sendData(res, {
      offering: {
        id: offering.id,
        course: { code: offering.course.code, title: offering.course.title },
        semester: offering.semester.name,
        reportingPeriod: offering.reportingPeriod ?? null,
      },
      latestRun: latestRun
        ? {
            id: latestRun.id,
            computedAt: latestRun.computedAt,
            isFrozen: latestRun.isFrozen,
            policyVersion: latestRun.policyVersion,
            engineVersion: latestRun.engineVersion,
            reportingPeriod: latestRun.reportingPeriod,
          }
        : null,
      students: roster,
      cloMastery,
    });
  })
);

/* ----------------------------- Enrolments ----------------------------- */
router.get(
  '/offerings/:id/enrollments',
  requireRole('ADMIN', 'TUTOR'),
  validate(z.object({ id: z.string().uuid() }), 'params'),
  asyncHandler(async (req, res) => {
    const offering = await getManagedOffering(req.user!, String(req.params.id));
    const rows = await db.query.enrollments.findMany({
      where: eq(enrollments.offeringId, offering.id),
      with: {
        student: {
          with: {
            user: { columns: { id: true, name: true, email: true, isActive: true } },
            program: { columns: { id: true, code: true, name: true } },
          },
        },
      },
    });
    rows.sort((a, b) => a.student.rollNo.localeCompare(b.student.rollNo));
    return sendData(res, rows);
  })
);

router.post(
  '/offerings/:id/enrollments',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  validate(z.object({ studentIds: z.array(z.string().uuid()).min(1).max(500) })),
  asyncHandler(async (req, res) => {
    const offering = await db.query.courseOfferings.findFirst({
      where: eq(courseOfferings.id, String(req.params.id)),
      with: { course: true, semester: true },
    });
    if (!offering) throw notFound('Course offering');
    if (offering.status === 'ARCHIVED') throw conflict('Cannot enrol students in an archived offering');

    const students = await db.select({
      id: studentProfiles.id,
      userId: studentProfiles.userId,
      name: users.name,
      userActive: users.isActive,
    }).from(studentProfiles).innerJoin(users, eq(studentProfiles.userId, users.id))
      .where(and(
        inArray(studentProfiles.id, req.body.studentIds),
        eq(studentProfiles.isActive, true),
        eq(users.isActive, true),
      ));
    if (students.length !== new Set(req.body.studentIds).size) {
      throw badRequest('One or more students do not exist or are inactive');
    }

    await db.insert(enrollments).values(students.map((student) => ({
      studentId: student.id,
      offeringId: offering.id,
    }))).onConflictDoUpdate({
      target: [enrollments.studentId, enrollments.offeringId],
      set: { status: 'ENROLLED' },
    });
    await audit(req, {
      action: 'INSERT',
      entityType: 'Enrollment',
      entityId: offering.id,
      metadata: { offeringId: offering.id, studentIds: students.map((student) => student.id), count: students.length },
    });
    await notify({
      userIds: students.map((student) => student.userId),
      type: 'ENROLLMENT_CHANGED',
      title: 'Enrolled in a course',
      body: `You are enrolled in ${offering.course.code} — ${offering.course.title} for ${offering.semester.name}.`,
      link: `/offerings/${offering.id}`,
    });
    return sendData(res, { enrolled: students.length });
  })
);

router.patch(
  '/enrollments/:id',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  validate(z.object({ status: z.enum(['ENROLLED', 'DROPPED', 'WITHDRAWN', 'COMPLETED']) })),
  asyncHandler(async (req, res) => {
    const existing = await db.query.enrollments.findFirst({
      where: eq(enrollments.id, String(req.params.id)),
      with: { student: { with: { user: true } }, offering: { with: { course: true } } },
    });
    if (!existing) throw notFound('Enrollment');
    const [row] = await db.update(enrollments).set({ status: req.body.status })
      .where(eq(enrollments.id, String(req.params.id))).returning();
    await audit(req, {
      action: 'UPDATE',
      entityType: 'Enrollment',
      entityId: row.id,
      metadata: { from: existing.status, to: row.status },
    });
    await notify({
      userIds: [existing.student.userId],
      type: 'ENROLLMENT_CHANGED',
      title: 'Enrolment status updated',
      body: `Your enrolment in ${existing.offering.course.code} is now ${row.status.toLowerCase()}.`,
      link: `/offerings/${existing.offeringId}`,
    });
    return sendData(res, row);
  })
);

export default router;
