import { Router } from 'express';
import { and, count, desc, eq, gte, ilike, lte, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../lib/db.js';
import { asyncHandler } from '../lib/async-handler.js';
import { validate } from '../middleware/validate.js';
import { adminOnly, authenticate } from '../middleware/auth.js';
import { readPagination, sendPaginated } from '../lib/http.js';
import { auditLogs } from '../db/schema.js';

const router = Router();

const filterSchema = z.object({
  action: z.string().trim().max(40).optional(),
  entityType: z.string().trim().max(60).optional(),
  actorId: z.string().uuid().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  q: z.string().trim().max(120).optional(),
});

router.get(
  '/audit-logs',
  authenticate,
  adminOnly,
  validate(filterSchema, 'query'),
  asyncHandler(async (req, res) => {
    const filters = req.query as unknown as z.infer<typeof filterSchema>;
    const pagination = readPagination(req.query as Record<string, unknown>, 100);
    const conditions = [
      filters.action ? eq(auditLogs.action, filters.action) : undefined,
      filters.entityType ? eq(auditLogs.entityType, filters.entityType) : undefined,
      filters.actorId ? eq(auditLogs.actorId, filters.actorId) : undefined,
      filters.from ? gte(auditLogs.occurredAt, filters.from) : undefined,
      filters.to ? lte(auditLogs.occurredAt, filters.to) : undefined,
      filters.q
        ? or(
            ilike(auditLogs.entityType, `%${filters.q}%`),
            ilike(auditLogs.actorEmail, `%${filters.q}%`),
            ilike(auditLogs.entityId, `%${filters.q}%`),
          )
        : undefined,
    ].filter((condition) => condition !== undefined);
    const where = conditions.length ? and(...conditions) : undefined;
    const [rows, [{ value: total }]] = await Promise.all([
      db.query.auditLogs.findMany({
        where,
        with: { user: { columns: { id: true, name: true, role: true } } },
        orderBy: [desc(auditLogs.occurredAt)],
        offset: pagination.skip,
        limit: pagination.limit,
      }).then((results) => results.map(({ user, ...row }) => ({ ...row, actor: user }))),
      db.select({ value: count() }).from(auditLogs).where(where),
    ]);
    return sendPaginated(res, rows, pagination, total);
  })
);

router.get(
  '/audit-logs/filters',
  authenticate,
  adminOnly,
  asyncHandler(async (_req, res) => {
    const [actions, entityTypes] = await Promise.all([
      db.selectDistinct({ action: auditLogs.action }).from(auditLogs).orderBy(auditLogs.action),
      db.selectDistinct({ entityType: auditLogs.entityType }).from(auditLogs).orderBy(auditLogs.entityType),
    ]);
    return res.json({
      data: {
        actions: actions.map((row) => row.action),
        entityTypes: entityTypes.map((row) => row.entityType),
      },
      meta: { requestId: res.locals.requestId },
    });
  })
);

export default router;
