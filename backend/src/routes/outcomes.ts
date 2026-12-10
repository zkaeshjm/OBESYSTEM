import { Router } from 'express';
import { and, asc, count, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../lib/db.js';
import { asyncHandler } from '../lib/async-handler.js';
import { badRequest, conflict, notFound, forbidden } from '../lib/errors.js';
import { validate } from '../middleware/validate.js';
import { adminOnly, authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../lib/audit.js';
import { notify } from '../lib/notify.js';
import { sendData } from '../lib/http.js';
import { assertCourseAuthor, getStudentProfileId, type CurrentUser } from '../lib/authorization.js';
import {
  assessmentItemClos,
  cloAttainment,
  cloMeasurementCriteria,
  cloPloMappings,
  clos,
  courseOfferings,
  courses,
  attainmentRuns,
  plos,
  studentProfiles,
  users,
} from '../db/schema.js';

const router = Router();
router.use(authenticate);

const bloomLevels = ['REMEMBER', 'UNDERSTAND', 'APPLY', 'ANALYZE', 'EVALUATE', 'CREATE'] as const;
const bloomDomains = ['COGNITIVE', 'PSYCHOMOTOR', 'AFFECTIVE'] as const;

const cloCreateSchema = z.object({
  courseId: z.string().uuid(),
  code: z.string().trim().min(1).max(20),
  description: z.string().trim().min(10, 'Describe the measurable outcome').max(2000),
  bloomLevel: z.enum(bloomLevels),
  masteryThreshold: z.number().min(0).max(100).optional(),
  ploMappings: z
    .array(z.object({ ploId: z.string().uuid(), weight: z.number().int().min(1).max(3) }))
    .max(10)
    .optional(),
});

const cloUpdateSchema = z.object({
  description: z.string().trim().min(10).max(2000).optional(),
  bloomLevel: z.enum(bloomLevels).optional(),
  masteryThreshold: z.number().min(0).max(100).optional(),
  ploMappings: z
    .array(z.object({ ploId: z.string().uuid(), weight: z.number().int().min(1).max(3) }))
    .max(10)
    .optional(),
});

export async function visibleCourseIds(user: { id: string; role: string }): Promise<string[] | null> {
  if (user.role === 'ADMIN') return null;
  if (user.role === 'TUTOR') {
    const rows = await db.selectDistinct({ courseId: courseOfferings.courseId })
      .from(courseOfferings).where(eq(courseOfferings.tutorId, user.id));
    return rows.map((row) => row.courseId);
  }
  const profileId = await getStudentProfileId(user.id);
  const rows = await db.query.enrollments.findMany({
    where: (enrollment, { and, eq, inArray }) => and(
      eq(enrollment.studentId, profileId),
      inArray(enrollment.status, ['ENROLLED', 'COMPLETED']),
    ),
    with: { offering: { columns: { courseId: true } } },
  });
  return [...new Set(rows.map((row) => row.offering.courseId))];
}

router.get(
  '/clos',
  asyncHandler(async (req, res) => {
    const { courseId, offeringId, programId } = req.query;
    const conditions = [];
    if (typeof courseId === 'string' && courseId) conditions.push(eq(clos.courseId, courseId));
    if (typeof programId === 'string' && programId) {
      const programCourses = await db.select({ id: courses.id }).from(courses)
        .where(eq(courses.programId, programId));
      conditions.push(inArray(clos.courseId, programCourses.map((course) => course.id)));
    }
    if (typeof offeringId === 'string' && offeringId) {
      const [offering] = await db.select({ courseId: courseOfferings.courseId, tutorId: courseOfferings.tutorId })
        .from(courseOfferings).where(eq(courseOfferings.id, offeringId)).limit(1);
      if (!offering) throw notFound('Course offering');
      if (req.user!.role === 'TUTOR' && offering.tutorId !== req.user!.id) {
        throw forbidden();
      }
      conditions.push(eq(clos.courseId, offering.courseId));
    }

    const courseIds = await visibleCourseIds(req.user!);
    if (courseIds !== null) {
      if (typeof courseId === 'string' && !courseIds.includes(courseId)) {
        throw forbidden('You cannot view outcomes for this course');
      }
      if (courseIds.length === 0) conditions.push(eq(clos.courseId, '00000000-0000-0000-0000-000000000000'));
      else if (typeof courseId !== 'string' || !courseId) conditions.push(inArray(clos.courseId, courseIds));
    }
    if (req.query.includeArchived !== 'true') conditions.push(isNull(clos.archivedAt));
    if (req.user!.role === 'STUDENT') conditions.push(eq(clos.approvalStatus, 'APPROVED'));

    const rows = await db.query.clos.findMany({
      where: conditions.length ? and(...conditions) : undefined,
      with: {
        course: { columns: { id: true, code: true, title: true, programId: true } },
        cloPloMappings: { with: { plo: { columns: { id: true, code: true, description: true, targetAttainment: true } } } },
        user_createdById: { columns: { id: true, name: true } },
        user_approvedById: { columns: { id: true, name: true } },
        assessmentItemClos: { columns: { id: true } },
        cloAttainments: { columns: { id: true } },
      },
      orderBy: (clo, { asc }) => [asc(clo.code)],
    });
    rows.sort((a, b) => a.course.code.localeCompare(b.course.code) || a.code.localeCompare(b.code));
    return sendData(res, rows.map(({ user_createdById, user_approvedById, assessmentItemClos: mappings, cloAttainments: results, ...row }) => ({
      ...row,
      createdBy: user_createdById,
      approvedBy: user_approvedById,
      ploMappings: row.cloPloMappings,
      _count: { itemMappings: mappings.length, attainment: results.length },
    })));
  })
);

router.post(
  '/clos',
  requireRole('ADMIN', 'TUTOR'),
  validate(cloCreateSchema),
  asyncHandler(async (req, res) => {
    const course = await assertCourseAuthor(req.user!, req.body.courseId);
    const { ploMappings, ...data } = req.body;

    if (ploMappings?.length) {
      const outcomes = await db.select({ id: plos.id, programId: plos.programId }).from(plos)
        .where(inArray(plos.id, ploMappings.map((mapping: { ploId: string }) => mapping.ploId)));
      if (outcomes.length !== new Set(ploMappings.map((mapping: { ploId: string }) => mapping.ploId)).size) {
        throw badRequest('One or more PLOs do not exist');
      }
      if (outcomes.some((plo) => plo.programId !== course.programId)) {
        throw badRequest('A CLO can only be mapped to a PLO in its own programme');
      }
    }

    const authorIsAdmin = req.user!.role === 'ADMIN';
    const row = await db.transaction(async (tx) => {
      const [clo] = await tx.insert(clos).values({
          ...data,
          courseId: course.id,
          createdById: req.user!.id,
          ...(authorIsAdmin
            ? { approvalStatus: 'APPROVED', approvedById: req.user!.id, approvedAt: new Date() }
            : { approvalStatus: 'PENDING' }),
        }).returning();
      if (ploMappings?.length) {
        await tx.insert(cloPloMappings).values(ploMappings.map((mapping: { ploId: string; weight: number }) => ({
            cloId: clo.id,
            ploId: mapping.ploId,
            weight: mapping.weight,
          })));
      }
      const result = await tx.query.clos.findFirst({
        where: eq(clos.id, clo.id),
        with: { cloPloMappings: { with: { plo: true } } },
      });
      if (!result) throw notFound('CLO');
      return { ...result, ploMappings: result.cloPloMappings };
    });

    await audit(req, {
      action: 'INSERT',
      entityType: 'CLO',
      entityId: row.id,
      metadata: { courseId: course.id, code: row.code, approvalStatus: row.approvalStatus },
    });
    if (!authorIsAdmin) {
      const admins = await db.select({ id: users.id }).from(users)
        .where(and(eq(users.role, 'ADMIN'), eq(users.isActive, true)));
      await notify({
        userIds: admins.map((admin) => admin.id),
        type: 'SYSTEM',
        title: 'CLO awaiting approval',
        body: `${row.code} for ${course.code} was submitted by ${req.user!.name}.`,
        link: `/courses/${course.id}`,
      });
    }
    return sendData(res, row, { status: 201 });
  })
);

router.patch(
  '/clos/:id',
  requireRole('ADMIN', 'TUTOR'),
  validate(z.object({ id: z.string().uuid() }), 'params'),
  validate(cloUpdateSchema),
  asyncHandler(async (req, res) => {
    const existing = await db.query.clos.findFirst({ where: eq(clos.id, String(req.params.id)) });
    if (!existing) throw notFound('CLO');
    await assertCourseAuthor(req.user!, existing.courseId);
    if (req.user!.role === 'TUTOR' && existing.approvalStatus === 'APPROVED') {
      throw forbidden('Approved CLOs can only be edited by an administrator');
    }
    if (req.user!.role === 'TUTOR' && existing.createdById !== req.user!.id) {
      throw forbidden('You can only edit CLOs you authored');
    }

    const { ploMappings, ...data } = req.body;
    if (ploMappings) {
      const [course] = await db.select({ programId: courses.programId }).from(courses)
        .where(eq(courses.id, existing.courseId)).limit(1);
      if (!course) throw notFound('Course');
      const outcomes = await db.select({ id: plos.id, programId: plos.programId }).from(plos)
        .where(inArray(plos.id, ploMappings.map((mapping: { ploId: string }) => mapping.ploId)));
      if (outcomes.length !== new Set(ploMappings.map((mapping: { ploId: string }) => mapping.ploId)).size) {
        throw badRequest('One or more PLOs do not exist');
      }
      if (outcomes.some((plo) => plo.programId !== course.programId)) {
        throw badRequest('A CLO can only be mapped to a PLO in its own programme');
      }
    }

    const row = await db.transaction(async (tx) => {
      await tx.update(clos).set(data).where(eq(clos.id, existing.id));
      if (ploMappings) {
        await tx.delete(cloPloMappings).where(eq(cloPloMappings.cloId, existing.id));
        if (ploMappings.length) {
          await tx.insert(cloPloMappings).values(ploMappings.map((mapping: { ploId: string; weight: number }) => ({
              cloId: existing.id,
              ploId: mapping.ploId,
              weight: mapping.weight,
            })));
        }
      }
      const updated = await tx.query.clos.findFirst({
        where: eq(clos.id, existing.id),
        with: { cloPloMappings: { with: { plo: true } } },
      });
      if (!updated) throw notFound('CLO');
      return { ...updated, ploMappings: updated.cloPloMappings };
    });
    await audit(req, { action: 'UPDATE', entityType: 'CLO', entityId: row.id, metadata: { fields: Object.keys(req.body) } });
    return sendData(res, row);
  })
);

/* ------------------------ CLO measurement criteria --------------------- */
// Measurable criteria describe how achievement of a CLO is judged (the
// observable evidence, weighting and threshold applied on top of the CLO's
// mastery threshold). They are managed like the CLO itself: the same
// course-author rules apply, and criteria on an APPROVED CLO can only be
// changed by an administrator so that published academic records remain
// stable. Criteria are versioned rows: the API replaces the full set
// atomically and the audit log records the diff, while archived CLOs cannot
// gain new criteria.
const measurementCriteriaSchema = z.object({
  criteria: z
    .array(
      z.object({
        id: z.string().uuid().optional(),
        statement: z.string().trim().min(5).max(500),
        weight: z.number().int().min(1).max(5).default(1),
      })
    )
    .max(20),
});

async function assertCloManager(user: CurrentUser, cloId: string, readOnly = false) {
  const clo = await db.query.clos.findFirst({
    where: eq(clos.id, cloId),
  });
  if (!clo) throw notFound('CLO');
  if (user.role === 'TUTOR') {
    await assertCourseAuthor(user, clo.courseId);
    if (!readOnly && clo.approvalStatus === 'APPROVED') {
      throw forbidden('Measurement criteria on an approved CLO can only be changed by an administrator');
    }
  }
  if (user.role === 'STUDENT') {
    const profileId = await getStudentProfileId(user.id);
    const enrolled = await db.query.enrollments.findFirst({
      where: (enrollment, { and, eq, inArray }) => and(
        eq(enrollment.studentId, profileId),
        inArray(enrollment.status, ['ENROLLED', 'COMPLETED']),
        inArray(enrollment.offeringId, db.select({ id: courseOfferings.id }).from(courseOfferings)
          .where(eq(courseOfferings.courseId, clo.courseId))),
      ),
      columns: { id: true },
    });
    if (!enrolled) throw forbidden('You are not enrolled in this CLO\'s course');
  }
  if (!readOnly && clo.archivedAt) throw conflict('An archived CLO cannot gain new measurement criteria');
  return clo;
}

router.get(
  '/clos/:id/measurement-criteria',
  validate(z.object({ id: z.string().uuid() }), 'params'),
  asyncHandler(async (req, res) => {
    const clo = await assertCloManager(req.user!, String(req.params.id), true);
    const rows = await db.select().from(cloMeasurementCriteria).where(and(
      eq(cloMeasurementCriteria.cloId, clo.id),
      ...(req.query.includeHistory === 'true' ? [] : [isNull(cloMeasurementCriteria.supersededAt)]),
    )).orderBy(asc(cloMeasurementCriteria.position));
    return sendData(res, rows);
  })
);

router.put(
  '/clos/:id/measurement-criteria',
  requireRole('ADMIN', 'TUTOR'),
  validate(z.object({ id: z.string().uuid() }), 'params'),
  validate(measurementCriteriaSchema),
  asyncHandler(async (req, res) => {
    const clo = await assertCloManager(req.user!, String(req.params.id));
    const requested = req.body.criteria as Array<{ id?: string; statement: string; weight: number }>;
    const statements = requested.map((entry) => entry.statement);
    if (new Set(statements).size !== statements.length) {
      throw badRequest('Measurement criterion statements must be unique within a CLO');
    }

    const current = await db.select().from(cloMeasurementCriteria)
      .where(and(eq(cloMeasurementCriteria.cloId, clo.id), isNull(cloMeasurementCriteria.supersededAt)))
      .orderBy(asc(cloMeasurementCriteria.position));
    const currentById = new Map(current.map((entry) => [entry.id, entry]));
    const submittedIds = requested.map((entry) => entry.id).filter((id): id is string => Boolean(id));
    if (submittedIds.some((id) => !currentById.has(id))) {
      throw badRequest('A measurement criterion does not belong to this CLO or is no longer current');
    }

    const unchanged =
      requested.length === current.length &&
      requested.every((entry, index) => {
        const existing = current[index];
        return Boolean(existing) && entry.id === existing.id && entry.statement === existing.statement && entry.weight === existing.weight;
      });
    if (unchanged) return sendData(res, current);

    const supersededAt = new Date();
    const rows = await db.transaction(async (tx) => {
      // Criteria are immutable snapshots once written. Superseding the old
      // set keeps the exact wording and weighting available to audit/history
      // consumers while the active endpoint exposes only the newest set.
      if (current.length) {
        await tx.update(cloMeasurementCriteria).set({ supersededAt })
          .where(and(eq(cloMeasurementCriteria.cloId, clo.id), isNull(cloMeasurementCriteria.supersededAt)));
      }
      await tx.insert(cloMeasurementCriteria).values(requested.map((entry, index) => ({
          cloId: clo.id,
          statement: entry.statement,
          weight: entry.weight,
          position: index,
        })));
      return tx.select().from(cloMeasurementCriteria).where(eq(cloMeasurementCriteria.cloId, clo.id))
        .orderBy(asc(cloMeasurementCriteria.position));
    });
    await audit(req, {
      action: 'UPDATE',
      entityType: 'CloMeasurementCriterion',
      entityId: clo.id,
      metadata: {
        activeCount: requested.length,
        supersededCount: current.length,
        previousCriterionIds: current.map((entry) => entry.id),
        newCriterionIds: rows.filter((entry) => !entry.supersededAt).map((entry) => entry.id),
      },
    });
    return sendData(res, rows.filter((entry) => !entry.supersededAt));
  })
);

router.post(
  '/clos/:id/approve',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  asyncHandler(async (req, res) => {
    const existing = await db.query.clos.findFirst({ where: eq(clos.id, String(req.params.id)) });
    if (!existing) throw notFound('CLO');
    if (existing.approvalStatus === 'APPROVED') throw conflict('This CLO is already approved');
    const [row] = await db.update(clos).set({
      approvalStatus: 'APPROVED', approvedById: req.user!.id, approvedAt: new Date(), rejectionNote: null,
    }).where(eq(clos.id, existing.id)).returning();
    await audit(req, { action: 'APPROVE', entityType: 'CLO', entityId: row.id });
    await notify({
      userIds: [existing.createdById],
      type: 'SYSTEM',
      title: 'CLO approved',
      body: `${row.code} has been approved and is now available to students.`,
      link: `/courses/${row.courseId}`,
    });
    return sendData(res, row);
  })
);

router.post(
  '/clos/:id/reject',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  validate(z.object({ note: z.string().trim().min(5).max(1000) })),
  asyncHandler(async (req, res) => {
    const existing = await db.query.clos.findFirst({ where: eq(clos.id, String(req.params.id)) });
    if (!existing) throw notFound('CLO');
    const [row] = await db.update(clos).set({
      approvalStatus: 'REJECTED', approvedById: req.user!.id, approvedAt: new Date(), rejectionNote: req.body.note,
    }).where(eq(clos.id, existing.id)).returning();
    await audit(req, { action: 'REJECT', entityType: 'CLO', entityId: row.id, metadata: { note: req.body.note } });
    await notify({
      userIds: [existing.createdById],
      type: 'SYSTEM',
      title: 'CLO returned for revision',
      body: `${row.code}: ${req.body.note}`,
      link: `/courses/${row.courseId}`,
    });
    return sendData(res, row);
  })
);

router.delete(
  '/clos/:id',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  asyncHandler(async (req, res) => {
    const existing = await db.query.clos.findFirst({ where: eq(clos.id, String(req.params.id)) });
    if (!existing) throw notFound('CLO');
    const [mappingCount, attainmentCount] = await Promise.all([
      db.select({ value: count() }).from(assessmentItemClos).where(eq(assessmentItemClos.cloId, existing.id)),
      db.select({ value: count() }).from(cloAttainment).where(eq(cloAttainment.cloId, existing.id)),
    ]);
    if (mappingCount[0].value > 0 || attainmentCount[0].value > 0) {
      throw conflict('This CLO has assessment evidence or attainment history and cannot be deleted');
    }
    await db.delete(clos).where(eq(clos.id, existing.id));
    await audit(req, { action: 'DELETE', entityType: 'CLO', entityId: existing.id, metadata: { code: existing.code } });
    return sendData(res, { id: existing.id });
  })
);

// Archiving is the safe alternative to deletion: the row (and therefore any
// future evidence linkage) is retained, but the CLO is hidden from active
// lists. A CLO that already carries assessment or attainment evidence cannot
// be archived because that would silently change reported results.
router.post(
  '/clos/:id/archive',
  requireRole('ADMIN', 'TUTOR'),
  validate(z.object({ id: z.string().uuid() }), 'params'),
  asyncHandler(async (req, res) => {
    const existing = await db.query.clos.findFirst({ where: eq(clos.id, String(req.params.id)) });
    if (!existing) throw notFound('CLO');
    await assertCourseAuthor(req.user!, existing.courseId);
    const [mappingCount, attainmentCount] = await Promise.all([
      db.select({ value: count() }).from(assessmentItemClos).where(eq(assessmentItemClos.cloId, existing.id)),
      db.select({ value: count() }).from(cloAttainment).where(eq(cloAttainment.cloId, existing.id)),
    ]);
    if (mappingCount[0].value > 0 || attainmentCount[0].value > 0) {
      throw conflict('This CLO has assessment evidence or attainment history and cannot be archived');
    }
    const [row] = await db.update(clos).set({ archivedAt: new Date() })
      .where(eq(clos.id, existing.id)).returning();
    await audit(req, { action: 'ARCHIVE', entityType: 'CLO', entityId: row.id, metadata: { code: row.code } });
    return sendData(res, row);
  })
);

router.post(
  '/clos/:id/unarchive',
  requireRole('ADMIN', 'TUTOR'),
  validate(z.object({ id: z.string().uuid() }), 'params'),
  asyncHandler(async (req, res) => {
    const existing = await db.query.clos.findFirst({ where: eq(clos.id, String(req.params.id)) });
    if (!existing) throw notFound('CLO');
    await assertCourseAuthor(req.user!, existing.courseId);
    const [row] = await db.update(clos).set({ archivedAt: null })
      .where(eq(clos.id, existing.id)).returning();
    await audit(req, { action: 'RESTORE', entityType: 'CLO', entityId: row.id, metadata: { code: row.code } });
    return sendData(res, row);
  })
);

/* ------------------------------- PLOs -------------------------------- */
const ploSchema = z.object({
  programId: z.string().uuid(),
  code: z.string().trim().min(1).max(20),
  description: z.string().trim().min(10).max(2000),
  bloomDomain: z.enum(bloomDomains),
  accreditationRef: z.string().trim().max(120).optional().nullable(),
  targetAttainment: z.number().min(0).max(100).optional(),
  isActive: z.boolean().optional(),
});

router.get(
  '/plos',
  asyncHandler(async (req, res) => {
    const { programId } = req.query;
    const conditions = [];
    if (typeof programId === 'string' && programId) conditions.push(eq(plos.programId, programId));

    if (req.user!.role === 'STUDENT') {
      const profileId = await getStudentProfileId(req.user!.id);
      const profile = await db.query.studentProfiles.findFirst({
        where: eq(studentProfiles.id, profileId),
        columns: { programId: true },
      });
      if (!profile) throw notFound('Student profile');
      conditions.push(eq(plos.programId, profile.programId), eq(plos.isActive, true));
    } else if (req.user!.role === 'TUTOR') {
      const courseIds = (await visibleCourseIds(req.user!)) ?? [];
      const taughtCourses = courseIds.length
        ? await db.select({ programId: courses.programId }).from(courses).where(inArray(courses.id, courseIds))
        : [];
      const programIds = [...new Set(taughtCourses.map((course) => course.programId))];
      conditions.push(programIds.length ? inArray(plos.programId, programIds) : eq(plos.programId, '00000000-0000-0000-0000-000000000000'));
    }

    const rows = await db.query.plos.findMany({
      where: conditions.length ? and(...conditions) : undefined,
      with: {
        program: { columns: { id: true, code: true, name: true } },
        cloPloMappings: { columns: { id: true } },
        ploAttainments: { columns: { id: true } },
      },
      orderBy: (plo, { asc }) => [asc(plo.code)],
    });
    rows.sort((a, b) => a.program.code.localeCompare(b.program.code) || a.code.localeCompare(b.code));
    return sendData(res, rows.map(({ cloPloMappings: mappings, ploAttainments: attainment, ...row }) => ({
      ...row,
      _count: { cloMappings: mappings.length, attainment: attainment.length },
    })));
  })
);

router.post(
  '/plos',
  adminOnly,
  validate(ploSchema),
  asyncHandler(async (req, res) => {
    const [row] = await db.insert(plos).values(req.body).returning();
    await audit(req, { action: 'INSERT', entityType: 'PLO', entityId: row.id, metadata: { code: row.code } });
    return sendData(res, row, { status: 201 });
  })
);

router.patch(
  '/plos/:id',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  validate(ploSchema.partial().omit({ programId: true })),
  asyncHandler(async (req, res) => {
    const [row] = await db.update(plos).set(req.body).where(eq(plos.id, String(req.params.id))).returning();
    if (!row) throw notFound('PLO');
    await audit(req, { action: 'UPDATE', entityType: 'PLO', entityId: row.id });
    return sendData(res, row);
  })
);

router.delete(
  '/plos/:id',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  asyncHandler(async (req, res) => {
    const [row] = await db.update(plos).set({ isActive: false })
      .where(eq(plos.id, String(req.params.id))).returning();
    if (!row) throw notFound('PLO');
    await audit(req, { action: 'UPDATE', entityType: 'PLO', entityId: row.id, metadata: { deactivated: true } });
    return sendData(res, row);
  })
);

/* --------------------------- CLO↔PLO mappings ------------------------- */
// A mapping that already contributed to a frozen attainment run is immutable:
// changing it would retroactively alter accreditation evidence.
async function assertMappingNotFrozen(cloId: string) {
  const [frozen] = await db.select({ id: cloAttainment.id }).from(cloAttainment)
    .innerJoin(attainmentRuns, eq(cloAttainment.runId, attainmentRuns.id))
    .where(and(eq(cloAttainment.cloId, cloId), eq(attainmentRuns.isFrozen, true))).limit(1);
  if (frozen) {
    throw conflict('This CLO is part of a frozen attainment run; its PLO mappings cannot be changed');
  }
}

router.get(
  '/clo-plo-mappings',
  asyncHandler(async (req, res) => {
    const { cloId, ploId, programId } = req.query;
    const courseIds = await visibleCourseIds(req.user!);
    const conditions = [
      typeof cloId === 'string' && cloId ? eq(cloPloMappings.cloId, cloId) : undefined,
      typeof ploId === 'string' && ploId ? eq(cloPloMappings.ploId, ploId) : undefined,
      typeof programId === 'string' && programId
        ? inArray(cloPloMappings.ploId, db.select({ id: plos.id }).from(plos).where(eq(plos.programId, programId)))
        : undefined,
      courseIds !== null
        ? inArray(cloPloMappings.cloId, db.select({ id: clos.id }).from(clos)
            .where(courseIds.length ? inArray(clos.courseId, courseIds) : eq(clos.courseId, '00000000-0000-0000-0000-000000000000')))
        : undefined,
    ].filter((condition) => condition !== undefined);
    const rows = await db.select({
      id: cloPloMappings.id,
      cloId: cloPloMappings.cloId,
      ploId: cloPloMappings.ploId,
      weight: cloPloMappings.weight,
      clo: { id: clos.id, code: clos.code, description: clos.description },
      course: { id: courses.id, code: courses.code },
      plo: { id: plos.id, code: plos.code, description: plos.description, targetAttainment: plos.targetAttainment },
    }).from(cloPloMappings)
      .innerJoin(clos, eq(cloPloMappings.cloId, clos.id))
      .innerJoin(courses, eq(clos.courseId, courses.id))
      .innerJoin(plos, eq(cloPloMappings.ploId, plos.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(asc(clos.code), asc(plos.code));
    return sendData(res, rows);
  })
);

router.post(
  '/clo-plo-mappings',
  requireRole('ADMIN', 'TUTOR'),
  validate(
    z.object({
      cloId: z.string().uuid(),
      ploId: z.string().uuid(),
      weight: z.number().int().min(1).max(3).default(3),
    })
  ),
  asyncHandler(async (req, res) => {
    const [clo, plo] = await Promise.all([
      db.query.clos.findFirst({ where: eq(clos.id, req.body.cloId), with: { course: true } }),
      db.query.plos.findFirst({ where: eq(plos.id, req.body.ploId) }),
    ]);
    if (!clo) throw notFound('CLO');
    if (!plo) throw notFound('PLO');
    // Tutors may only map outcomes for courses they actually teach, and never
    // across programmes. Administrators keep institutional authority.
    await assertCourseAuthor(req.user!, clo.courseId);
    if (clo.archivedAt) throw conflict('An archived CLO cannot be remapped');
    if (clo.course.programId !== plo.programId) {
      throw badRequest('CLO and PLO must belong to the same programme');
    }
    await assertMappingNotFrozen(clo.id);
    const [row] = await db.insert(cloPloMappings).values(req.body)
      .onConflictDoUpdate({
        target: [cloPloMappings.cloId, cloPloMappings.ploId],
        set: { weight: req.body.weight },
      }).returning();
    await audit(req, { action: 'UPDATE', entityType: 'CLO_PLO_Mapping', entityId: row.id, metadata: req.body });
    return sendData(res, row, { status: 201 });
  })
);

router.delete(
  '/clo-plo-mappings/:id',
  requireRole('ADMIN', 'TUTOR'),
  validate(z.object({ id: z.string().uuid() }), 'params'),
  asyncHandler(async (req, res) => {
    const mapping = await db.query.cloPloMappings.findFirst({
      where: eq(cloPloMappings.id, String(req.params.id)),
      with: { clo: { columns: { id: true, courseId: true } } },
    });
    if (!mapping) throw notFound('CLO–PLO mapping');
    await assertCourseAuthor(req.user!, mapping.clo.courseId);
    await assertMappingNotFrozen(mapping.clo.id);
    await db.delete(cloPloMappings).where(eq(cloPloMappings.id, mapping.id));
    await audit(req, { action: 'DELETE', entityType: 'CLO_PLO_Mapping', entityId: mapping.id });
    return sendData(res, { id: mapping.id });
  })
);

export default router;
