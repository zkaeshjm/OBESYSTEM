import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';

const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

function getDataDirectory() {
  const requestedDir = path.resolve(process.env.EMBEDDED_PG_DATA_DIR || (
    process.getuid?.() === 0 ? '/tmp/opencode/obe2-pg' : '.data/pg'
  ));

  // PostgreSQL requires mode 0700. Some secondary-drive filesystems ignore chmod.
  try {
    fs.mkdirSync(requestedDir, { recursive: true });
    fs.chmodSync(requestedDir, 0o700);
    if ((fs.statSync(requestedDir).mode & 0o777) === 0o700) return requestedDir;
  } catch {
    // Try the user's native filesystem.
  }

  const fallback = path.join(
    process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'),
    'obe-pg', path.basename(requestedDir),
  );
  console.warn(`[db] Cannot secure "${requestedDir}". Using "${fallback}".`);
  fs.mkdirSync(fallback, { recursive: true, mode: 0o700 });
  return fallback;
}

async function connect(url: URL) {
  const client = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 2000 });
  try {
    await client.connect();
    return client;
  } catch (error) {
    await client.end();
    throw error;
  }
}

function postgresUserExists() {
  try {
    execFileSync('id', ['-u', 'postgres'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

async function startEmbedded(url: URL, port: number) {
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  const databaseDir = getDataDirectory();
  const root = process.getuid?.() === 0;
  if (root) fs.chmodSync(databaseDir, 0o777);

  const cluster = new EmbeddedPostgres({
    databaseDir,
    port,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    persistent: true,
    createPostgresUser: root && !postgresUserExists(),
  });

  if (!fs.existsSync(path.join(databaseDir, 'PG_VERSION'))) {
    await cluster.initialise();
  }
  try {
    await cluster.start();
  } catch {
    throw new Error(`PostgreSQL could not start on port ${port}. Check whether "${databaseDir}" or the port is already in use.`);
  }
  return cluster;
}

// A returned cluster belongs to this process. A reachable database is reused.
export async function openDatabase(url: URL) {
  const database = decodeURIComponent(url.pathname.slice(1));
  const port = Number(url.port || 5432);
  let cluster: EmbeddedPostgres | undefined;

  try {
    const existing = await connect(url);
    await existing.end();
    console.log(`[db] Using PostgreSQL at ${url.hostname}:${port} (database: ${database})`);
    return;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ECONNREFUSED' && localHosts.has(url.hostname)) {
      cluster = await startEmbedded(url, port);
    } else if (code !== '3D000') {
      throw error;
    }
  }

  try {
    const maintenanceUrl = new URL(url);
    maintenanceUrl.pathname = '/postgres';
    const client = await connect(maintenanceUrl);
    try {
      const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
      if (existing.rowCount === 0) {
        await client.query(`CREATE DATABASE ${client.escapeIdentifier(database)}`);
      }
    } finally {
      await client.end();
    }
    console.log(`[db] PostgreSQL is ready at ${url.hostname}:${port} (database: ${database})`);
    return cluster;
  } catch (error) {
    await cluster?.stop();
    throw error;
  }
}
