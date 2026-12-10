import { afterAll } from 'vitest';
import { disconnectDb } from '../src/lib/db.js';

afterAll(async () => {
  await disconnectDb();
});
