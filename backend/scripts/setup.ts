import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { openDatabase } from './database.js';

function runScript(name: string, env = process.env) {
  const npmCli = process.env.npm_execpath;
  if (!npmCli) throw new Error('Run this script with npm run setup.');

  return new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [npmCli, 'run', name], { env, stdio: 'inherit' });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`npm run ${name} failed (${signal ?? code}).`));
    });
  });
}

async function setup() {
  if (!existsSync('.env')) {
    const template = readFileSync('.env.example', 'utf8');
    const secret = randomBytes(48).toString('base64url');
    const config = template.replace(/^JWT_ACCESS_SECRET=.*$/m, `JWT_ACCESS_SECRET=${secret}`);
    writeFileSync('.env', config, { flag: 'wx', mode: 0o600 });
    console.log('[setup] Created .env from .env.example.');
  }

  const { env } = await import('../src/config/env.js');
  const cluster = await openDatabase(new URL(env.DATABASE_URL));
  try {
    const databaseEnv = { ...process.env, DATABASE_URL: env.DATABASE_URL };
    await runScript('db:push', databaseEnv);
    await runScript('db:seed', { ...databaseEnv, FORCE_SEED: 'false' });
  } finally {
    await cluster?.stop();
  }

  console.log('[setup] Ready. Run npm run dev to start the app.');
}

setup().catch((error) => {
  console.error('[setup]', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
