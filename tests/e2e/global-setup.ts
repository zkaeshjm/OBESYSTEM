import { execFileSync } from 'node:child_process';
import 'dotenv/config';
import { Client } from 'pg';

const e2eUrl = new URL(
  process.env.E2E_DATABASE_URL ||
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres@localhost:5432/obe',
);
if (!process.env.E2E_DATABASE_URL) e2eUrl.pathname = '/obe_e2e';
const databaseUrl = e2eUrl.toString();
const database = decodeURIComponent(e2eUrl.pathname.slice(1));

export default async function globalSetup() {
  if (!database.endsWith('_e2e')) {
    throw new Error(`Refusing to reset non-E2E database "${database}"`);
  }

  const adminUrl = new URL(databaseUrl);
  adminUrl.pathname = '/postgres';
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    await admin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1', [database]);
    await admin.query(`DROP DATABASE IF EXISTS "${database.replaceAll('"', '""')}"`);
    await admin.query(`CREATE DATABASE "${database.replaceAll('"', '""')}"`);
  } finally {
    await admin.end();
  }

  const env = {
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: databaseUrl,
    E2E_DATABASE_URL: databaseUrl,
    JWT_ACCESS_SECRET: 'e2e-only-secret-at-least-32-characters-long',
    CLIENT_ORIGIN: 'http://localhost:5173',
    SEED_ADMIN_EMAIL: 'admin@uiit.edu.pk',
    SEED_ADMIN_PASSWORD: 'Admin123!',
    SEED_TUTOR_PASSWORD: 'Tutor123!',
    SEED_STUDENT_PASSWORD: 'Student123!',
    FORCE_SEED: 'true',
  };
  execFileSync('npm', ['run', 'db:push'], { env, stdio: 'inherit' });
  execFileSync('npx', ['tsx', 'backend/src/seed.ts'], { env, stdio: 'inherit' });
}
