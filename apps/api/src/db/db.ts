import { readFileSync } from 'node:fs';
import pg from 'pg';

/** The little the repositories need from a database. Implemented by `pg` (Supabase) and by PGlite in tests. */
export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

export interface ClosableDb extends Db {
  close(): Promise<void>;
}

export interface PgOptions {
  connectionString: string;
  /** Path of a CA certificate (Supabase: Project settings > Database > SSL certificate). Enables full verification. */
  sslCaPath?: string | undefined;
  /** Connections per process. Serverless (Vercel) runs many small instances: keep it at 1-2 there. */
  poolMax?: number | undefined;
}

const isLocal = (url: string) => /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);

/**
 * A connection pool to Postgres. Remote hosts (Supabase) use TLS. Without a CA file the certificate is not
 * verified, which protects against sniffing but not against an active attacker: set DATABASE_SSL_CA to verify.
 */
export function createPgDatabase(options: PgOptions, warn: (message: string) => void = console.warn): ClosableDb {
  let ssl: pg.PoolConfig['ssl'];
  if (!isLocal(options.connectionString)) {
    if (options.sslCaPath) ssl = { ca: readFileSync(options.sslCaPath, 'utf8'), rejectUnauthorized: true };
    else {
      ssl = { rejectUnauthorized: false };
      warn('DATABASE_SSL_CA is not set: the database connection is encrypted but the server certificate is not verified.');
    }
  }
  const pool = new pg.Pool({ connectionString: options.connectionString, max: options.poolMax ?? 5, ...(ssl ? { ssl } : {}) });
  return {
    query: async <T>(text: string, params?: unknown[]) => ({ rows: (await pool.query(text, params)).rows as T[] }),
    close: () => pool.end(),
  };
}
