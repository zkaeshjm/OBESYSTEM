import { Router } from 'express';
import { and, asc, count, desc, eq, ilike, inArray, isNull, ne, or, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../lib/db.js';
import { asyncHandler } from '../lib/async-handler.js';
import { badRequest, conflict, notFound, forbidden } from '../lib/errors.js';
import { validate } from '../middleware/validate.js';
import { adminOnly, authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../lib/audit.js';
import { notify } from '../lib/notify.js';
import { hashPassword } from '../lib/password.js';
import { readPagination, sendData, sendPaginated } from '../lib/http.js';
import { getStudentProfileId } from '../lib/authorization.js';
import {
  courseOfferings,
  courses,
  departments,
  enrollments,
  programs,
  refreshTokens,
  registrationRequests,
  semesters,
  studentProfiles,
  users,
  type ApprovalStatus,
  type Role,
} from '../db/schema.js';

const router = Router();
router.use(authenticate);

/* ------------------------------------------------------------------ */
/* Departments                                                         */
/* ------------------------------------------------------------------ */
const departmentSchema = z.object({
  name: z.string().trim().min(2).max(160),
  code: z.string().trim().min(1).max(16).regex(/^[A-Z0-9-]+$/, 'Use uppercase letters, digits or hyphens'),
  hodName: z.string().trim().max(160).optional().nullable(),
  contact: z.string().trim().max(120).optional().nullable(),
  isActive: z.boolean().optional(),
});

router.get(
  '/departments',
  asyncHandler(async (req, res) => {
    const { q, isActive } = req.query;
    const rows = await db.query.departments.findMany({
      where: and(
        typeof q === 'string' && q.trim()
          ? or(ilike(departments.name, `%${q.trim()}%`), ilike(departments.code, `%${q.trim()}%`))
          : undefined,
        isActive === 'true' ? eq(departments.isActive, true) : isActive === 'false' ? eq(departments.isActive, false) : undefined,
      ),
      with: { programs: { columns: { id: true } }, users: { columns: { id: true } } },
      orderBy: [asc(departments.name)],
    });
    return sendData(res, rows.map(({ programs: programRows, users: userRows, ...row }) => ({
      ...row,
      _count: { programs: programRows.length, users: userRows.length },
    })));
  })
);

router.post(
  '/departments',
  adminOnly,
  validate(departmentSchema),
  asyncHandler(async (req, res) => {
    const [row] = await db.insert(departments).values(req.body).returning();
    await audit(req, { action: 'INSERT', entityType: 'Department', entityId: row.id, metadata: { code: row.code } });
    return sendData(res, row, { status: 201 });
  })
);

router.patch(
  '/departments/:id',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  validate(departmentSchema.partial()),
  asyncHandler(async (req, res) => {
    const [row] = await db.update(departments).set(req.body).where(eq(departments.id, String(req.params.id))).returning();
    if (!row) throw notFound('Department');
    await audit(req, { action: 'UPDATE', entityType: 'Department', entityId: row.id });
    return sendData(res, row);
  })
);

router.delete(
  '/departments/:id',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  asyncHandler(async (req, res) => {
    const [row] = await db.update(departments).set({ isActive: false })
      .where(eq(departments.id, String(req.params.id))).returning();
    if (!row) throw notFound('Department');
    await audit(req, { action: 'UPDATE', entityType: 'Department', entityId: row.id, metadata: { deactivated: true } });
    return sendData(res, row);
  })
);

/* ------------------------------------------------------------------ */
/* Programs                                                            */
/* ------------------------------------------------------------------ */
const programSchema = z.object({
  departmentId: z.string().uuid(),
  name: z.string().trim().min(2).max(160),
  code: z.string().trim().min(1).max(16).regex(/^[A-Z0-9-]+$/),
  creditHours: z.number().int().min(1).max(400),
  accreditationBody: z.enum(['PEC', 'ABET', 'HEC', 'OTHER']).optional().nullable(),
  isActive: z.boolean().optional(),
});

router.get(
  '/programs',
  asyncHandler(async (req, res) => {
    const { departmentId, q } = req.query;
    const conditions = [
      typeof departmentId === 'string' && departmentId ? eq(programs.departmentId, departmentId) : undefined,
      typeof q === 'string' && q.trim()
        ? or(ilike(programs.name, `%${q.trim()}%`), ilike(programs.code, `%${q.trim()}%`))
        : undefined,
    ];
    if (req.user!.role === 'STUDENT') {
      const profileId = await getStudentProfileId(req.user!.id);
      const profile = await db.query.studentProfiles.findFirst({
        where: eq(studentProfiles.id, profileId), columns: { programId: true },
      });
      if (profile) conditions.push(eq(programs.id, profile.programId));
    } else if (req.user!.role === 'TUTOR') {
      const taughtPrograms = await db.selectDistinct({ programId: courses.programId }).from(courses)
        .innerJoin(courseOfferings, eq(courseOfferings.courseId, courses.id))
        .where(eq(courseOfferings.tutorId, req.user!.id));
      conditions.push(taughtPrograms.length
        ? inArray(programs.id, taughtPrograms.map((course) => course.programId))
        : eq(programs.id, '00000000-0000-0000-0000-000000000000'));
    }
    const rows = await db.query.programs.findMany({
      where: and(...conditions.filter((condition) => condition !== undefined)),
      with: {
        department: { columns: { id: true, name: true, code: true } },
        courses: { columns: { id: true } },
        plos: { columns: { id: true } },
        studentProfiles: { columns: { id: true } },
      },
      orderBy: [asc(programs.name)],
    });
    return sendData(res, rows.map(({ courses: courseRows, plos: ploRows, studentProfiles: students, ...row }) => ({
      ...row,
      _count: { courses: courseRows.length, plos: ploRows.length, students: students.length },
    })));
  })
);

router.post(
  '/programs',
  adminOnly,
  validate(programSchema),
  asyncHandler(async (req, res) => {
    const [row] = await db.insert(programs).values(req.body).returning();
    await audit(req, { action: 'INSERT', entityType: 'Program', entityId: row.id, metadata: { code: row.code } });
    return sendData(res, row, { status: 201 });
  })
);

router.patch(
  '/programs/:id',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  validate(programSchema.partial()),
  asyncHandler(async (req, res) => {
    const [row] = await db.update(programs).set(req.body).where(eq(programs.id, String(req.params.id))).returning();
    if (!row) throw notFound('Programme');
    await audit(req, { action: 'UPDATE', entityType: 'Program', entityId: row.id });
    return sendData(res, row);
  })
);

router.delete(
  '/programs/:id',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  asyncHandler(async (req, res) => {
    const [row] = await db.update(programs).set({ isActive: false })
      .where(eq(programs.id, String(req.params.id))).returning();
    if (!row) throw notFound('Programme');
    await audit(req, { action: 'UPDATE', entityType: 'Program', entityId: row.id, metadata: { deactivated: true } });
    return sendData(res, row);
  })
);

/* ------------------------------------------------------------------ */
/* Semesters                                                           */
/* ------------------------------------------------------------------ */
const semesterBaseSchema = z.object({
  name: z.string().trim().min(3).max(80),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  isActive: z.boolean().optional(),
});

const semesterSchema = semesterBaseSchema.refine((value) => value.endDate > value.startDate, {
  message: 'End date must be after start date',
  path: ['endDate'],
});

router.get(
  '/semesters',
  asyncHandler(async (_req, res) => {
    const rows = await db.query.semesters.findMany({
      with: { offerings: { columns: { id: true } } },
      orderBy: [desc(semesters.isActive), desc(semesters.startDate)],
    });
    return sendData(res, rows.map(({ offerings, ...row }) => ({ ...row, _count: { offerings: offerings.length } })));
  })
);

router.post(
  '/semesters',
  adminOnly,
  validate(semesterSchema),
  asyncHandler(async (req, res) => {
    const { isActive, ...data } = req.body;
    const row = await db.transaction(async (tx) => {
      if (isActive) await tx.update(semesters).set({ isActive: false }).where(eq(semesters.isActive, true));
      const [created] = await tx.insert(semesters).values({ ...data, isActive: Boolean(isActive) }).returning();
      return created;
    });
    await audit(req, { action: 'INSERT', entityType: 'Semester', entityId: row.id, metadata: { name: row.name } });
    if (isActive) {
      const admins = await db.select({ id: users.id }).from(users)
        .where(and(eq(users.role, 'ADMIN'), eq(users.isActive, true)));
      await notify({
        userIds: admins.map((admin) => admin.id),
        type: 'SYSTEM',
        title: 'Active academic session changed',
        body: `${row.name} is now the active session.`,
        link: '/semesters',
      });
    }
    return sendData(res, row, { status: 201 });
  })
);

router.patch(
  '/semesters/:id',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  validate(semesterBaseSchema.partial()),
  asyncHandler(async (req, res) => {
    const { isActive, ...data } = req.body;
    const row = await db.transaction(async (tx) => {
      if (isActive) await tx.update(semesters).set({ isActive: false })
        .where(and(eq(semesters.isActive, true), ne(semesters.id, String(req.params.id))));
      const [updated] = await tx.update(semesters)
        .set({ ...data, ...(isActive === undefined ? {} : { isActive }) })
        .where(eq(semesters.id, String(req.params.id))).returning();
      if (!updated) throw notFound('Academic session');
      return updated;
    });
    await audit(req, { action: 'UPDATE', entityType: 'Semester', entityId: row.id });
    return sendData(res, row);
  })
);

router.delete(
  '/semesters/:id',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  asyncHandler(async (req, res) => {
    const [{ value: offerings }] = await db.select({ value: count() }).from(courseOfferings)
      .where(eq(courseOfferings.semesterId, String(req.params.id)));
    if (offerings > 0) throw conflict('This session has course offerings and cannot be deleted');
    await db.delete(semesters).where(eq(semesters.id, String(req.params.id)));
    await audit(req, { action: 'DELETE', entityType: 'Semester', entityId: String(req.params.id) });
    return sendData(res, { id: String(req.params.id) });
  })
);

/* ------------------------------------------------------------------ */
/* Courses                                                             */
/* ------------------------------------------------------------------ */
const courseSchema = z.object({
  programId: z.string().uuid(),
  code: z.string().trim().min(1).max(24),
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(2000).optional().nullable(),
  creditHours: z.number().int().min(1).max(6),
  isActive: z.boolean().optional(),
});

export async function courseViewerFilter(user: { id: string; role: Role }): Promise<SQL | undefined> {
  if (user.role === 'ADMIN') return undefined;
  if (user.role === 'TUTOR') {
    return inArray(courses.id, db.select({ courseId: courseOfferings.courseId }).from(courseOfferings)
      .where(eq(courseOfferings.tutorId, user.id)));
  }
  const profileId = await getStudentProfileId(user.id);
  return inArray(courses.id, db.select({ courseId: courseOfferings.courseId }).from(courseOfferings)
    .innerJoin(enrollments, eq(enrollments.offeringId, courseOfferings.id))
    .where(and(
      eq(enrollments.studentId, profileId),
      inArray(enrollments.status, ['ENROLLED', 'COMPLETED']),
    )));
}

router.get(
  '/courses',
  asyncHandler(async (req, res) => {
    const { programId, q, isActive } = req.query;
    const pagination = readPagination(req.query as Record<string, unknown>);
    const scope = await courseViewerFilter(req.user!);
    const conditions = [
      scope,
      typeof programId === 'string' && programId ? eq(courses.programId, programId) : undefined,
      typeof q === 'string' && q.trim() ? or(ilike(courses.title, `%${q.trim()}%`), ilike(courses.code, `%${q.trim()}%`)) : undefined,
      eq(courses.isActive, isActive === 'false' ? false : true),
    ].filter((condition) => condition !== undefined);
    const where = and(...conditions);
    const [courseRows, [{ value: total }]] = await Promise.all([
      db.query.courses.findMany({
        where,
        with: {
          program: { columns: { id: true, code: true, name: true } },
          clos: { columns: { id: true } },
          courseOfferings: { columns: { id: true } },
        },
        orderBy: [asc(courses.code)],
        offset: pagination.skip,
        limit: pagination.limit,
      }),
      db.select({ value: count() }).from(courses).where(where),
    ]);
    const rows = courseRows.map(({ clos: cloRows, courseOfferings: offeringRows, ...row }) => ({
      ...row,
      _count: { clos: cloRows.length, offerings: offeringRows.length },
    }));
    return sendPaginated(res, rows, pagination, total);
  })
);

router.get(
  '/courses/:id',
  validate(z.object({ id: z.string().uuid() }), 'params'),
  asyncHandler(async (req, res) => {
    const scope = await courseViewerFilter(req.user!);
    const row = await db.query.courses.findFirst({
      where: and(eq(courses.id, String(req.params.id)), scope),
      with: {
        program: { columns: { id: true, code: true, name: true, departmentId: true } },
        clos: {
          orderBy: (clo, { asc }) => [asc(clo.code)],
          with: {
            cloPloMappings: { with: { plo: true } },
            cloMeasurementCriteria: {
              where: (criterion, { isNull }) => isNull(criterion.supersededAt),
              orderBy: (criterion, { asc }) => [asc(criterion.position)],
            },
          },
        },
        courseOfferings: { with: { semester: true, tutor: { columns: { id: true, name: true } } } },
      },
    });
    if (!row) throw notFound('Course');
    return sendData(res, {
      ...row,
      clos: row.clos.map(({ cloPloMappings, cloMeasurementCriteria, ...clo }) => ({
        ...clo, ploMappings: cloPloMappings, measurementCriteria: cloMeasurementCriteria,
      })),
      offerings: row.courseOfferings,
    });
  })
);

router.post(
  '/courses',
  adminOnly,
  validate(courseSchema),
  asyncHandler(async (req, res) => {
    const [row] = await db.insert(courses).values(req.body).returning();
    await audit(req, { action: 'INSERT', entityType: 'Course', entityId: row.id, metadata: { code: row.code } });
    return sendData(res, row, { status: 201 });
  })
);

router.patch(
  '/courses/:id',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  validate(courseSchema.partial()),
  asyncHandler(async (req, res) => {
    const [row] = await db.update(courses).set(req.body).where(eq(courses.id, String(req.params.id))).returning();
    if (!row) throw notFound('Course');
    await audit(req, { action: 'UPDATE', entityType: 'Course', entityId: row.id });
    return sendData(res, row);
  })
);

router.delete(
  '/courses/:id',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  asyncHandler(async (req, res) => {
    const [row] = await db.update(courses).set({ isActive: false })
      .where(eq(courses.id, String(req.params.id))).returning();
    if (!row) throw notFound('Course');
    await audit(req, { action: 'UPDATE', entityType: 'Course', entityId: row.id, metadata: { deactivated: true } });
    return sendData(res, row);
  })
);

/* ------------------------------------------------------------------ */
/* Users and students                                                  */
/* ------------------------------------------------------------------ */
const userCreateSchema = z.object({
  name: z.string().trim().min(2).max(160),
  email: z.string().trim().toLowerCase().email(),
  role: z.enum(['ADMIN', 'TUTOR', 'STUDENT']),
  password: z.string().min(10).max(200),
  departmentId: z.string().uuid().optional().nullable(),
  employeeNo: z.string().trim().max(40).optional().nullable(),
  studentProfile: z
    .object({
      rollNo: z.string().trim().min(1).max(40),
      programId: z.string().uuid(),
      batch: z.string().trim().max(20).optional().nullable(),
    })
    .optional(),
});

router.get(
  '/users',
  adminOnly,
  asyncHandler(async (req, res) => {
    const pagination = readPagination(req.query as Record<string, unknown>);
    const roleQuery = req.query.role;
    const role: Role | undefined =
      roleQuery === 'ADMIN' || roleQuery === 'TUTOR' || roleQuery === 'STUDENT' ? roleQuery : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const where = and(
      role ? eq(users.role, role) : undefined,
      q ? or(ilike(users.name, `%${q}%`), ilike(users.email, `%${q}%`)) : undefined,
    );
    const [rows, [{ value: total }]] = await Promise.all([
      db.query.users.findMany({
        where,
        columns: {
          id: true, name: true, email: true, role: true, employeeNo: true, isActive: true,
          departmentId: true, lastLoginAt: true, createdAt: true,
        },
        with: {
          department: { columns: { id: true, name: true } },
          studentProfile: {
            columns: { id: true, rollNo: true, batch: true },
            with: { program: { columns: { id: true, code: true, name: true } } },
          },
        },
        orderBy: [asc(users.name)],
        offset: pagination.skip,
        limit: pagination.limit,
      }),
      db.select({ value: count() }).from(users).where(where),
    ]);
    return sendPaginated(res, rows, pagination, total);
  })
);

router.post(
  '/users',
  adminOnly,
  validate(userCreateSchema),
  asyncHandler(async (req, res) => {
    const { password, studentProfile, ...data } = req.body;
    if (data.role === 'STUDENT' && !studentProfile) {
      throw badRequest('A student account requires a student profile (roll number and programme)');
    }
    if (data.role !== 'STUDENT' && studentProfile) {
      throw badRequest('Student profile is only valid for student accounts');
    }
    if (data.role !== 'STUDENT') {
      if (!data.departmentId) throw badRequest('Department is required for staff accounts');
    }
    const passwordHash = await hashPassword(password);
    const row = await db.transaction(async (tx) => {
      let departmentId = data.departmentId ?? null;
      if (studentProfile) {
        const program = await tx.query.programs.findFirst({ where: eq(programs.id, studentProfile.programId) });
        if (!program) throw notFound('Programme');
        departmentId = departmentId ?? program.departmentId;
      }
      const [createdUser] = await tx.insert(users).values({
          ...data,
          departmentId,
          passwordHash,
        }).returning({
          id: users.id, name: users.name, email: users.email, role: users.role, isActive: users.isActive,
        });
      if (studentProfile) {
        await tx.insert(studentProfiles).values({
          userId: createdUser.id,
          rollNo: studentProfile.rollNo,
          programId: studentProfile.programId,
          batch: studentProfile.batch ?? null,
        });
      }
      const createdProfile = studentProfile
        ? await tx.query.studentProfiles.findFirst({
            where: eq(studentProfiles.userId, createdUser.id),
            columns: { id: true, rollNo: true, programId: true },
          })
        : null;
      return { ...createdUser, studentProfile: createdProfile };
    });
    await audit(req, {
      action: 'INSERT',
      entityType: 'User',
      entityId: row.id,
      metadata: { role: row.role, email: row.email },
    });
    const admins = await db.select({ id: users.id }).from(users)
      .where(and(eq(users.role, 'ADMIN'), eq(users.isActive, true)));
    await notify({
      userIds: admins.filter((admin) => admin.id !== row.id).map((admin) => admin.id),
      type: 'SYSTEM',
      title: 'New account created',
      body: `${row.name} was added as ${row.role.toLowerCase()}.`,
      link: '/users',
    });
    return sendData(res, row, { status: 201 });
  })
);

router.patch(
  '/users/:id',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  validate(
    z.object({
      name: z.string().trim().min(2).max(160).optional(),
      email: z.string().trim().toLowerCase().email().optional(),
      isActive: z.boolean().optional(),
    })
  ),
  asyncHandler(async (req, res) => {
    if (String(req.params.id) === req.user!.id && req.body.isActive === false) {
      throw badRequest('You cannot deactivate your own administrator account');
    }
    const [row] = await db.update(users).set(req.body).where(eq(users.id, String(req.params.id)))
      .returning({ id: users.id, name: users.name, email: users.email, role: users.role, isActive: users.isActive });
    if (!row) throw notFound('User');
    await audit(req, { action: 'UPDATE', entityType: 'User', entityId: row.id, metadata: { fields: Object.keys(req.body) } });
    return sendData(res, row);
  })
);

router.post(
  '/users/:id/reset-password',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  validate(z.object({ password: z.string().min(10).max(200) })),
  asyncHandler(async (req, res) => {
    const passwordHash = await hashPassword(req.body.password);
    await db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash, failedLoginCount: 0, lockedUntil: null })
        .where(eq(users.id, String(req.params.id)));
      await tx.update(refreshTokens).set({ revokedAt: new Date() })
        .where(and(eq(refreshTokens.userId, String(req.params.id)), isNull(refreshTokens.revokedAt)));
    });
    await audit(req, { action: 'UPDATE', entityType: 'User', entityId: String(req.params.id), metadata: { field: 'password_reset' } });
    return sendData(res, { ok: true });
  })
);

/* ------------------------------------------------------------------ */
/* Registration requests (self sign-up awaiting administrator review)  */
/* ------------------------------------------------------------------ */
router.get(
  '/registration-requests',
  adminOnly,
  asyncHandler(async (req, res) => {
    const pagination = readPagination(req.query as Record<string, unknown>);
    const statusQuery = req.query.status;
    const status: ApprovalStatus | undefined =
      statusQuery === 'PENDING' || statusQuery === 'APPROVED' || statusQuery === 'REJECTED'
        ? statusQuery
        : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const where = and(
      status ? eq(registrationRequests.status, status) : undefined,
      q ? or(
        ilike(registrationRequests.name, `%${q}%`),
        ilike(registrationRequests.email, `%${q}%`),
        ilike(registrationRequests.rollNo, `%${q}%`),
      ) : undefined,
    );
    const [rows, [{ value: total }], [{ value: pending }], [{ value: approved }], [{ value: rejected }]] = await Promise.all([
      db.query.registrationRequests.findMany({
        where,
        with: {
          department: { columns: { id: true, name: true, code: true } },
          program: { columns: { id: true, name: true, code: true } },
          reviewedBy: { columns: { id: true, name: true } },
        },
        orderBy: [asc(registrationRequests.status), desc(registrationRequests.createdAt)],
        offset: pagination.skip,
        limit: pagination.limit,
      }),
      db.select({ value: count() }).from(registrationRequests).where(where),
      db.select({ value: count() }).from(registrationRequests).where(eq(registrationRequests.status, 'PENDING')),
      db.select({ value: count() }).from(registrationRequests).where(eq(registrationRequests.status, 'APPROVED')),
      db.select({ value: count() }).from(registrationRequests).where(eq(registrationRequests.status, 'REJECTED')),
    ]);
    const counts = { PENDING: pending, APPROVED: approved, REJECTED: rejected };
    return sendData(res, rows, {
      meta: { page: pagination.page, limit: pagination.limit, total, counts },
    });
  })
);

router.post(
  '/registration-requests/:id/approve',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const request = await db.query.registrationRequests.findFirst({ where: eq(registrationRequests.id, id) });
    if (!request) throw notFound('Registration request');
    if (request.status !== 'PENDING') throw conflict('This application has already been reviewed');

    if (request.role === 'STUDENT' && (!request.rollNo || !request.programId)) {
      throw conflict('This application is missing a roll number or programme and cannot be approved');
    }
    if (request.role === 'TUTOR' && !request.departmentId) {
      throw conflict('This application is missing a department and cannot be approved');
    }

    const [existingUser, existingRoll] = await Promise.all([
      db.query.users.findFirst({ where: eq(users.email, request.email), columns: { id: true } }),
      request.rollNo
        ? db.query.studentProfiles.findFirst({ where: eq(studentProfiles.rollNo, request.rollNo), columns: { id: true } })
        : Promise.resolve(null),
    ]);
    if (existingUser) throw conflict('An account with this email already exists');
    if (existingRoll) throw conflict('That roll number is already registered');

    const created = await db.transaction(async (tx) => {
      // Atomically claim the pending application. updateMany re-checks the
      // status predicate under a row lock, so a concurrent approval or
      // rejection that commits first makes this claim match zero rows and the
      // whole transaction (including the account creation) rolls back.
      const [claimed] = await tx.update(registrationRequests).set({
          status: 'APPROVED',
          reviewedById: req.user!.id,
          reviewedAt: new Date(),
          decisionNote: null,
        }).where(and(
          eq(registrationRequests.id, request.id),
          eq(registrationRequests.status, 'PENDING'),
        )).returning({ id: registrationRequests.id });
      if (!claimed) throw conflict('This application has already been reviewed');
      const [user] = await tx.insert(users).values({
          name: request.name,
          email: request.email,
          passwordHash: request.passwordHash,
          role: request.role,
          departmentId: request.departmentId,
          employeeNo: request.employeeNo,
          isActive: true,
        }).returning({ id: users.id, name: users.name, email: users.email, role: users.role });
      if (request.role === 'STUDENT' && request.rollNo && request.programId) {
        await tx.insert(studentProfiles).values({
          userId: user.id,
          rollNo: request.rollNo,
          programId: request.programId,
          batch: request.batch,
        });
      }
      await tx.update(registrationRequests).set({ createdUserId: user.id })
        .where(eq(registrationRequests.id, request.id));
      return user;
    });

    await audit(req, {
      action: 'APPROVE',
      entityType: 'RegistrationRequest',
      entityId: request.id,
      metadata: { email: request.email, role: request.role, userId: created.id },
    });
    await notify({
      userIds: [created.id],
      type: 'SYSTEM',
      title: 'Account approved',
      body: 'Your access request was approved. You can now sign in with the password you chose.',
      link: '/',
    });

    return sendData(res, { requestId: request.id, user: created });
  })
);

router.post(
  '/registration-requests/:id/reject',
  adminOnly,
  validate(z.object({ id: z.string().uuid() }), 'params'),
  validate(z.object({ reason: z.string().trim().min(3, 'Give a short reason').max(500) })),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const request = await db.query.registrationRequests.findFirst({ where: eq(registrationRequests.id, id) });
    if (!request) throw notFound('Registration request');
    if (request.status !== 'PENDING') throw conflict('This application has already been reviewed');

    // Claim the pending application atomically instead of check-then-update:
    // a rejection that races an approval must never overwrite an APPROVED
    // application (which would leave a created account with a REJECTED
    // request), and vice versa. The predicate re-check inside updateMany
    // makes exactly one of the concurrent operations win.
    const row = await db.transaction(async (tx) => {
      const [claimed] = await tx.update(registrationRequests).set({
          status: 'REJECTED',
          decisionNote: req.body.reason,
          reviewedById: req.user!.id,
          reviewedAt: new Date(),
        }).where(and(eq(registrationRequests.id, id), eq(registrationRequests.status, 'PENDING')))
        .returning({ id: registrationRequests.id });
      if (!claimed) throw conflict('This application has already been reviewed');
      const updatedRequest = await tx.query.registrationRequests.findFirst({
        where: eq(registrationRequests.id, id),
        with: {
          department: { columns: { id: true, name: true, code: true } },
          program: { columns: { id: true, name: true, code: true } },
          reviewedBy: { columns: { id: true, name: true } },
        },
      });
      if (!updatedRequest) throw notFound('Registration request');
      return updatedRequest;
    });
    await audit(req, {
      action: 'REJECT',
      entityType: 'RegistrationRequest',
      entityId: id,
      metadata: { email: request.email, role: request.role },
    });
    return sendData(res, row);
  })
);

router.get(
  '/students',
  requireRole('ADMIN', 'TUTOR'),
  asyncHandler(async (req, res) => {
    const pagination = readPagination(req.query as Record<string, unknown>);
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const programId = typeof req.query.programId === 'string' ? req.query.programId : undefined;
    const offeringId = typeof req.query.offeringId === 'string' ? req.query.offeringId : undefined;

    // Compose every enrolment constraint with AND. A single `enrollments` key
    // would let the tutor scope overwrite an explicit offeringId filter, so a
    // tutor asking for one section could receive students from another of
    // their sections. Both predicates must hold at the same time.
    const conditions = [
      programId ? eq(studentProfiles.programId, programId) : undefined,
      q ? or(
        ilike(studentProfiles.rollNo, `%${q}%`),
        inArray(studentProfiles.userId, db.select({ id: users.id }).from(users)
          .where(or(ilike(users.name, `%${q}%`), ilike(users.email, `%${q}%`)))),
      ) : undefined,
      offeringId ? inArray(studentProfiles.id, db.select({ studentId: enrollments.studentId }).from(enrollments)
        .where(and(eq(enrollments.offeringId, offeringId), inArray(enrollments.status, ['ENROLLED', 'COMPLETED'])))) : undefined,
      req.user!.role === 'TUTOR' ? inArray(studentProfiles.id,
        db.select({ studentId: enrollments.studentId }).from(enrollments)
          .innerJoin(courseOfferings, eq(enrollments.offeringId, courseOfferings.id))
          .where(eq(courseOfferings.tutorId, req.user!.id))) : undefined,
    ].filter((condition) => condition !== undefined);
    const where = and(...conditions);
    const [studentRows, [{ value: total }]] = await Promise.all([
      db.query.studentProfiles.findMany({
        where,
        with: {
          user: { columns: { id: true, name: true, email: true, isActive: true } },
          program: { columns: { id: true, code: true, name: true } },
          enrollments: { columns: { id: true } },
        },
        orderBy: [asc(studentProfiles.rollNo)],
        offset: pagination.skip,
        limit: pagination.limit,
      }),
      db.select({ value: count() }).from(studentProfiles).where(where),
    ]);
    const rows = studentRows.map(({ enrollments: studentEnrollments, ...student }) => ({
      ...student, _count: { enrollments: studentEnrollments.length },
    }));
    return sendPaginated(res, rows, pagination, total);
  })
);

router.get(
  '/students/me',
  requireRole('STUDENT'),
  asyncHandler(async (req, res) => {
    const profileId = await getStudentProfileId(req.user!.id);
    const row = await db.query.studentProfiles.findFirst({
      where: eq(studentProfiles.id, profileId),
      with: {
        user: { columns: { id: true, name: true, email: true } },
        program: { columns: { id: true, code: true, name: true } },
        enrollments: {
          orderBy: [desc(enrollments.enrolledAt)],
          with: {
            offering: {
              with: {
                course: true,
                semester: true,
                tutor: { columns: { id: true, name: true } },
              },
            },
          },
        },
      },
    });
    if (!row) throw forbidden('No student profile is linked to this account');
    return sendData(res, row);
  })
);

export default router;
