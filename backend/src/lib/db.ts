import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import type { ExtractTablesWithRelations } from 'drizzle-orm';
import type { NodePgTransaction } from 'drizzle-orm/node-postgres';
import * as relations from '../db/relations.js';
import * as schema from '../db/schema.js';
import { env } from '../config/env.js';

const drizzleSchema = { ...schema, ...relations };

export const pool = new Pool({ connectionString: env.DATABASE_URL });
export const db = drizzle(pool, { schema: drizzleSchema });
export type DbTransaction = NodePgTransaction<
  typeof drizzleSchema,
  ExtractTablesWithRelations<typeof drizzleSchema>
>;
export type DbExecutor = typeof db | DbTransaction;

export async function disconnectDb() {
  await pool.end();
}
