import { execFileSync } from 'node:child_process';
import 'dotenv/config';
import { Client } from 'pg';

const testUrl = new URL(
  process.env.TEST_DATABASE_URL ||
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres@localhost:5432/obe',
);
if (!process.env.TEST_DATABASE_URL) testUrl.pathname = '/obe_test';
const TEST_URL = testUrl.toString();

/**
 * Tests use a disposable database on the configured PostgreSQL server. The
 * setup refuses to push a schema to any database whose name does not end in
 * `_test`.
 */
export default async function globalSetup() {
  const url = new URL(TEST_URL);
  const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!databaseName.endsWith('_test')) {
    throw new Error(`Refusing to run integration tests against database "${databaseName}"`);
  }

  const adminUrl = new URL(TEST_URL);
  adminUrl.pathname = '/postgres';
  const client = new Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [databaseName]);
    if (existing.rowCount === 0) {
      await client.query(`CREATE DATABASE "${databaseName.replaceAll('"', '""')}"`);
    }
  } finally {
    await client.end();
  }

  const npmCli = process.env.npm_execpath;
  if (!npmCli) throw new Error('npm_execpath is missing; start the test suite with npm.');
  execFileSync(process.execPath, [npmCli, 'run', 'db:push'], {
    env: { ...process.env, DATABASE_URL: TEST_URL },
    stdio: 'inherit',
  });
}
