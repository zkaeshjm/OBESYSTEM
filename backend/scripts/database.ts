import pg from 'pg';

export async function verifyDatabaseConnection(url: URL) {
  const database = decodeURIComponent(url.pathname.slice(1));
  const port = Number(url.port || 5432);
  const client = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 2000 });

  try {
    await client.connect();
    const result = await client.query('SELECT current_database() AS database');
    if (result.rows[0]?.database !== database) {
      throw new Error(`Connected to unexpected database "${result.rows[0]?.database ?? 'unknown'}".`);
    }
    console.log(`[db] Connected to system PostgreSQL at ${url.hostname}:${port} (database: ${database})`);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ECONNREFUSED' || code === 'ENOENT') {
      throw new Error(`Cannot connect to system PostgreSQL at ${url.hostname}:${port}; start the system PostgreSQL service.`);
    }
    if (code === '3D000') {
      throw new Error(`Database "${database}" does not exist on system PostgreSQL at ${url.hostname}:${port}.`);
    }
    throw error;
  } finally {
    await client.end();
  }
}
