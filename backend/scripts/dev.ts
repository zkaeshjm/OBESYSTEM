import { connect } from 'node:net';
import concurrently from 'concurrently';
import { env } from '../src/config/env.js';
import { openDatabase } from './database.js';

const webPort = 5173;

function portInUse(port: number) {
  return new Promise<boolean>((resolve, reject) => {
    const socket = connect({ port, host: 'localhost' });
    socket.setTimeout(1500, () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ECONNREFUSED') resolve(false);
      else reject(error);
    });
  });
}

async function dev() {
  const ports = [env.PORT, webPort];
  const busy = await Promise.all(ports.map(portInUse));
  const occupied = ports.filter((_port, index) => busy[index]);
  if (occupied.length > 0) {
    throw new Error(`Port ${occupied.join(' and port ')} already in use. Stop the process using the port before starting another dev stack.`);
  }

  const cluster = await openDatabase(new URL(env.DATABASE_URL));
  try {
    const { result } = concurrently(
      [
        { command: 'npm run dev:server', name: 'api', prefixColor: 'magenta' },
        { command: 'npm run dev:web', name: 'web', prefixColor: 'green' },
      ],
      { killOthersOn: ['failure', 'success'] },
    );
    await result.catch(() => { process.exitCode = 1; });
  } finally {
    await cluster?.stop();
  }
}

dev().catch((error) => {
  console.error('[dev]', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
