import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Db } from './db.js';

export const MIGRATIONS_DIR = fileURLToPath(new URL('../../db/migrations/', import.meta.url));

/**
 * Applies `db/migrations/*.sql` in name order, once each. Applied names are kept in `schema_migrations`.
 * Each file runs as one multi-statement query, so a failing file leaves nothing half-applied.
 * Returns the names applied now.
 */
export async function runMigrations(db: Db, dir: string = MIGRATIONS_DIR): Promise<string[]> {
  await db.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
  const done = new Set((await db.query<{ name: string }>('select name from schema_migrations')).rows.map((r) => r.name));
  const applied: string[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(file)) continue;
    const sql = readFileSync(`${dir}${file}`, 'utf8');
    await db.query(`begin;\n${sql}\ninsert into schema_migrations(name) values ('${file.replace(/'/g, "''")}');\ncommit;`).catch(async (e) => {
      await db.query('rollback').catch(() => undefined);
      throw e;
    });
    applied.push(file);
  }
  return applied;
}
