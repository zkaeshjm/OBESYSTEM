import { env } from '../src/config/env.js';
import { openDatabase } from './database.js';

const url = new URL(env.DATABASE_URL);
if (process.env.EMBEDDED_PG_PORT) url.port = process.env.EMBEDDED_PG_PORT;
if (process.env.EMBEDDED_PG_DATABASE) url.pathname = encodeURIComponent(process.env.EMBEDDED_PG_DATABASE);

try {
  await openDatabase(url);
} catch (error) {
  console.error('[db]', error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
