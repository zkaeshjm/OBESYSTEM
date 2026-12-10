import { Router } from 'express';
import { and, count, desc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../lib/db.js';
import { asyncHandler } from '../lib/async-handler.js';
import { badRequest, notFound } from '../lib/errors.js';
import { validate } from '../middleware/validate.js';
import { adminOnly, authenticate, requireRole } from '../middleware/auth.js';
import { sendData, readPagination } from '../lib/http.js';
import { notify } from '../lib/notify.js';
import { audit } from '../lib/audit.js';
import { runDeadlineReminders } from '../services/deadline-reminders.js';
import { notifications, users } from '../db/schema.js';

const router = Router();
router.use(authenticate);

router.get(
  '/notifications',
  asyncHandler(async (req, res) => {
    const pagination = readPagination(req.query as Record<string, unknown>, 50);
    const unreadOnly = req.query.unreadOnly === 'true';
    const where = and(
      eq(notifications.userId, req.user!.id),
      ...(unreadOnly ? [isNull(notifications.readAt)] : []),
    );
    const [rows, [{ value: total }], [{ value: unread }]] = await Promise.all([
      db.select().from(notifications).where(where)
        .orderBy(desc(notifications.createdAt)).offset(pagination.skip).limit(pagination.limit),
      db.select({ value: count() }).from(notifications).where(where),
      db.select({ value: count() }).from(notifications)
        .where(and(eq(notifications.userId, req.user!.id), isNull(notifications.readAt))),
    ]);
    return sendData(res, rows, {
      meta: { page: pagination.page, limit: pagination.limit, total, unread },
    });
  })
);

router.get(
  '/notifications/unread-count',
  asyncHandler(async (req, res) => {
    const [{ value: unread }] = await db.select({ value: count() }).from(notifications)
      .where(and(eq(notifications.userId, req.user!.id), isNull(notifications.readAt)));
    return sendData(res, { unread });
  })
);

router.patch(
  '/notifications/:id/read',
  validate(z.object({ id: z.string().uuid() }), 'params'),
  asyncHandler(async (req, res) => {
    const [existing] = await db.select().from(notifications)
      .where(eq(notifications.id, String(req.params.id))).limit(1);
    if (!existing || existing.userId !== req.user!.id) throw notFound('Notification');
    const [row] = await db.update(notifications)
      .set({ readAt: existing.readAt ?? new Date() })
      .where(eq(notifications.id, existing.id)).returning();
    return sendData(res, row);
  })
);

router.post(
  '/notifications/read-all',
  asyncHandler(async (req, res) => {
    const updated = await db.update(notifications).set({ readAt: new Date() })
      .where(and(eq(notifications.userId, req.user!.id), isNull(notifications.readAt)))
      .returning({ id: notifications.id });
    return sendData(res, { updated: updated.length });
  })
);

router.post(
  '/notifications',
  adminOnly,
  validate(
    z
      .object({
        userIds: z.array(z.string().uuid()).max(500).optional(),
        role: z.enum(['ADMIN', 'TUTOR', 'STUDENT']).optional(),
        title: z.string().trim().min(3).max(160),
        body: z.string().trim().min(3).max(2000),
        link: z.string().trim().max(500).optional(),
      })
      .refine((value) => Boolean(value.userIds?.length || value.role), {
        message: 'Provide recipients or a role',
      })
  ),
  asyncHandler(async (req, res) => {
    const recipientFilter = req.body.userIds?.length
      ? inArray(users.id, req.body.userIds)
      : eq(users.role, req.body.role!);
    const recipients = await db.select({ id: users.id }).from(users)
      .where(and(recipientFilter, eq(users.isActive, true)));
    if (recipients.length === 0) throw badRequest('No active recipients matched');
    await notify({
      userIds: recipients.map((recipient) => recipient.id),
      type: 'SYSTEM',
      title: req.body.title,
      body: req.body.body,
      link: req.body.link,
    });
    await audit(req, {
      action: 'INSERT',
      entityType: 'Notification',
      metadata: { recipients: recipients.length, role: req.body.role ?? null },
    });
    return sendData(res, { sent: recipients.length }, { status: 201 });
  })
);

router.post(
  '/notifications/run-deadline-reminders',
  requireRole('ADMIN', 'TUTOR'),
  asyncHandler(async (req, res) => {
    const result = await runDeadlineReminders(req.user!.role === 'TUTOR' ? req.user!.id : undefined);
    await audit(req, { action: 'INSERT', entityType: 'Notification', metadata: { job: 'deadline_reminders', ...result } });
    return sendData(res, result);
  })
);

export default router;
