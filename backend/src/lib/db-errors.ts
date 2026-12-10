interface PostgresError extends Error {
  code?: string;
  constraint?: string;
  detail?: string;
  cause?: unknown;
}

export function getPostgresError(error: unknown): PostgresError | undefined {
  let current = error;
  while (current instanceof Error) {
    const candidate = current as PostgresError;
    if (candidate.code) return candidate;
    current = candidate.cause;
  }
  return undefined;
}
