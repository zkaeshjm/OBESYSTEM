import { inArray } from 'drizzle-orm';
import { db } from './db.js';
import type { DbTransaction } from './db.js';
import { notifications, type NotificationType } from '../db/schema.js';

interface NotifyInput {
  userIds: string[];
  type: NotificationType;
  title: string;
  body: string;
  link?: string;
  tx?: DbTransaction;
}

/**
 * Persist one notification per recipient. In-app delivery is the only channel
 * implemented, so a row that has been persisted is marked DELIVERED with a
 * timestamp. Email/push delivery must add its own state; it must not reuse
 * DELIVERED until the external channel confirms it.
 */
export async function notify(input: NotifyInput): Promise<number> {
  const recipients = [...new Set(input.userIds)].filter(Boolean);
  if (recipients.length === 0) return 0;
  const client = input.tx ?? db;

  const created = await client.insert(notifications).values(
    recipients.map((userId) => ({
      userId,
      type: input.type,
      title: input.title,
      body: input.body,
      link: input.link ?? null,
    }))
  ).returning({ id: notifications.id });

  const now = new Date();
  if (created.length > 0) {
    await client.update(notifications)
      .set({ deliveryStatus: 'DELIVERED', deliveredAt: now })
      .where(inArray(notifications.id, created.map((row) => row.id)));
  }

  return created.length;
}
