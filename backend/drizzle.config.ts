import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './backend/src/db/schema.ts',
  out: './backend/src/db',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? '',
  },
  strict: false,
  verbose: true,
});
