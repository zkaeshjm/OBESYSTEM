import type { Role } from '../db/schema.js';

declare global {
  namespace Express {
    interface Request {
      id: string;
      user?: { id: string; email: string; name: string; role: Role };
      log: import('pino').Logger;
      studentProfileId?: string;
    }
  }
}

export {};
