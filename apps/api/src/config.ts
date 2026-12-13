import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';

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
  webBaseUrl: string;
  /** HMAC key for emailed codes and IPs (OTP_SECRET). Must be the same on every instance. */
  otpSecret?: string;
  /** Gmail SMTP sender (GMAIL_USER, GMAIL_APP_PASSWORD). Without both, no email is sent. */
  gmailUser?: string;
  gmailAppPassword?: string;
}

/** Trimmed, without one pair of surrounding quotes (pasted from a .env file into a host's settings). */
const clean = (v: string | undefined) => {
  const t = v?.trim().replace(/^(["'])(.*)\1$/, '$2').trim();
  return t ? t : undefined;
};

/** WEB_ORIGIN: comma-separated web addresses allowed to call the API (CORS). Quotes, spaces and a trailing "/" are dropped. */
export function parseOrigins(raw: string | undefined): string[] {
  const list = (clean(raw) ?? 'http://localhost:3000')
    .split(',')
    .map((o) => clean(o)?.replace(/\/+$/, ''))
    .filter((o): o is string => !!o);
  return list.length ? list : ['http://localhost:3000'];
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const config: AppConfig = {
    avatarBucket: clean(env['SUPABASE_AVATAR_BUCKET']) ?? 'avatars',
    voiceBucket: clean(env['SUPABASE_VOICE_BUCKET']) ?? 'voices',
    webBaseUrl: clean(env['WEB_BASE_URL'])?.replace(/\/+$/, '') ?? 'http://localhost:3000',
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
  const otpSecret = clean(env['OTP_SECRET']);
  if (otpSecret) config.otpSecret = otpSecret;
  const gmailUser = clean(env['GMAIL_USER']);
  if (gmailUser) config.gmailUser = gmailUser;
  // Google shows App Passwords in groups of four with spaces; they are not part of it.
  const gmailPass = clean(env['GMAIL_APP_PASSWORD'])?.replace(/\s+/g, '');
  if (gmailPass) config.gmailAppPassword = gmailPass;
  return config;
}

/**
 * The HMAC key for codes. OTP_SECRET is the right setting. Without it, a key derived from the database secret
 * keeps every serverless instance in agreement; with no database (memory only, one process) a random key will do.
 */
export function resolveOtpSecret(config: AppConfig, warn: (line: string) => void = console.warn): string {
  if (config.otpSecret) return config.otpSecret;
  const base = config.databaseUrl ?? config.supabaseServiceRoleKey;
  warn('[tài khoản] chưa đặt OTP_SECRET: ' + (base ? 'dùng khoá suy ra từ DATABASE_URL. Nên đặt OTP_SECRET riêng.' : 'dùng khoá ngẫu nhiên cho tiến trình này.'));
  return base ? createHash('sha256').update(`runcheer-otp\n${base}`).digest('hex') : randomBytes(32).toString('hex');
}
