import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Loads `.env` files (never committed) into process.env. Variables already set in the shell win.
 * Looks in the current folder (apps/api) and in the repository root.
 */
export function loadEnvFiles(cwd: string = process.cwd()): string[] {
  const loaded: string[] = [];
  for (const file of [resolve(cwd, '.env'), resolve(cwd, '../../.env')]) {
    if (existsSync(file)) {
      process.loadEnvFile(file);
      loaded.push(file);
    }
  }
  return loaded;
}

export interface AppConfig {
  databaseUrl?: string;
  databaseSslCa?: string;
  /** DATABASE_POOL_MAX: connections per process (default 5; 2 on Vercel). */
  databasePoolMax?: number;
  supabaseUrl?: string;
  supabaseServiceRoleKey?: string;
  avatarBucket: string;
  /** Private bucket for spectators' voice recordings. */
  voiceBucket: string;
  invitedEmails: string[];
  webBaseUrl: string;
}

const clean = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

export function readConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const config: AppConfig = {
    avatarBucket: clean(env['SUPABASE_AVATAR_BUCKET']) ?? 'avatars',
    voiceBucket: clean(env['SUPABASE_VOICE_BUCKET']) ?? 'voices',
    invitedEmails: (env['INVITED_EMAILS'] ?? '').split(',').map((e) => e.trim()).filter(Boolean),
    webBaseUrl: clean(env['WEB_BASE_URL']) ?? 'http://localhost:3000',
  };
  const databaseUrl = clean(env['DATABASE_URL']);
  if (databaseUrl) config.databaseUrl = databaseUrl;
  const poolMax = Number(clean(env['DATABASE_POOL_MAX']));
  if (Number.isInteger(poolMax) && poolMax > 0) config.databasePoolMax = poolMax;
  const ca = clean(env['DATABASE_SSL_CA']);
  if (ca) config.databaseSslCa = ca;
  const url = clean(env['SUPABASE_URL']);
  if (url) config.supabaseUrl = url;
  const key = clean(env['SUPABASE_SERVICE_ROLE_KEY']);
  if (key) config.supabaseServiceRoleKey = key;
  return config;
}
