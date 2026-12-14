import type { Db } from '../db/db.js';
import type { AccountRecord, AccountRepository, OtpPurpose, OtpRecord, SessionRecord } from './types.js';

interface AccountRow {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  avatar_content_type: string | null;
  avatar_storage_key: string | null;
  avatar_updated_at: string | number | null;
  /** Migration 009; absent before it ran. */
  cover_content_type?: string | null;
  cover_storage_key?: string | null;
  cover_updated_at?: string | number | null;
  created_at: string | number;
  verified_at: string | number | null;
  role: string;
}

interface OtpRow {
  id: string;
  email: string;
  purpose: OtpPurpose;
  code_hash: string;
  created_at: string | number;
  expires_at: string | number;
  attempts: number;
  used_at: string | number | null;
  ip_hash: string | null;
}

function toOtp(r: OtpRow): OtpRecord {
  const o: OtpRecord = {
    id: r.id,
    email: r.email,
    purpose: r.purpose,
    codeHash: r.code_hash,
    createdAt: Number(r.created_at),
    expiresAt: Number(r.expires_at),
    attempts: Number(r.attempts),
  };
  if (r.used_at !== null) o.usedAt = Number(r.used_at);
  if (r.ip_hash !== null) o.ipHash = r.ip_hash;
  return o;
}

function toAccount(r: AccountRow): AccountRecord {
  const account: AccountRecord = {
    id: r.id,
    email: r.email,
    passwordHash: r.password_hash,
    displayName: r.display_name,
    createdAt: Number(r.created_at),
    role: 'RUNNER',
  };
  if (r.verified_at !== null) account.verifiedAt = Number(r.verified_at);
  if (r.avatar_storage_key && r.avatar_content_type && r.avatar_updated_at !== null) {
    account.avatar = {
      contentType: r.avatar_content_type as NonNullable<AccountRecord['avatar']>['contentType'],
      storageKey: r.avatar_storage_key,
      updatedAt: Number(r.avatar_updated_at),
    };
  }
  if (r.cover_storage_key && r.cover_content_type && r.cover_updated_at !== null && r.cover_updated_at !== undefined) {
    account.cover = {
      contentType: r.cover_content_type as NonNullable<AccountRecord['cover']>['contentType'],
      storageKey: r.cover_storage_key,
      updatedAt: Number(r.cover_updated_at),
    };
  }
  return account;
}

/** Accounts, sign-in sessions, emailed codes and failed sign-ins in Postgres (Supabase). Same contract as the in-memory one. */
export class PgAccountRepository implements AccountRepository {
  constructor(private readonly db: Db) {}

  async insertAccount(a: AccountRecord): Promise<void> {
    await this.db.query(
      `insert into accounts (id, email, password_hash, display_name, avatar_content_type, avatar_storage_key, avatar_updated_at, created_at, verified_at, role)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [a.id, a.email, a.passwordHash, a.displayName, a.avatar?.contentType ?? null, a.avatar?.storageKey ?? null, a.avatar?.updatedAt ?? null, a.createdAt, a.verifiedAt ?? null, a.role],
    );
  }

  async updateAccount(a: AccountRecord): Promise<void> {
    await this.db.query(
      `update accounts set email=$2, password_hash=$3, display_name=$4, avatar_content_type=$5, avatar_storage_key=$6, avatar_updated_at=$7, verified_at=$8,
         cover_content_type=$9, cover_storage_key=$10, cover_updated_at=$11 where id=$1`,
      [a.id, a.email, a.passwordHash, a.displayName, a.avatar?.contentType ?? null, a.avatar?.storageKey ?? null, a.avatar?.updatedAt ?? null, a.verifiedAt ?? null,
        a.cover?.contentType ?? null, a.cover?.storageKey ?? null, a.cover?.updatedAt ?? null],
    );
  }

  /** Sessions, run sessions and share links go with it (ON DELETE CASCADE). */
  async deleteAccount(id: string): Promise<void> {
    await this.db.query('delete from accounts where id=$1', [id]);
  }

  async findAccountById(id: string): Promise<AccountRecord | undefined> {
    const { rows } = await this.db.query<AccountRow>('select * from accounts where id=$1', [id]);
    return rows[0] && toAccount(rows[0]);
  }

  async findAccountByEmail(email: string): Promise<AccountRecord | undefined> {
    const { rows } = await this.db.query<AccountRow>('select * from accounts where email=$1', [email]);
    return rows[0] && toAccount(rows[0]);
  }

  async insertSession(s: SessionRecord): Promise<void> {
    await this.db.query('insert into auth_sessions (token_hash, account_id, created_at, expires_at) values ($1,$2,$3,$4)', [s.tokenHash, s.accountId, s.createdAt, s.expiresAt]);
  }

  async findSession(tokenHash: string): Promise<SessionRecord | undefined> {
    const { rows } = await this.db.query<{ token_hash: string; account_id: string; created_at: string | number; expires_at: string | number }>(
      'select * from auth_sessions where token_hash=$1',
      [tokenHash],
    );
    const r = rows[0];
    return r && { tokenHash: r.token_hash, accountId: r.account_id, createdAt: Number(r.created_at), expiresAt: Number(r.expires_at) };
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.db.query('delete from auth_sessions where token_hash=$1', [tokenHash]);
  }

  async deleteSessionsOfAccount(accountId: string): Promise<void> {
    await this.db.query('delete from auth_sessions where account_id=$1', [accountId]);
  }

  async insertOtp(o: OtpRecord): Promise<void> {
    await this.db.query(
      'insert into email_otps (id, email, purpose, code_hash, created_at, expires_at, attempts, used_at, ip_hash) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [o.id, o.email, o.purpose, o.codeHash, o.createdAt, o.expiresAt, o.attempts, o.usedAt ?? null, o.ipHash ?? null],
    );
  }

  async updateOtp(o: OtpRecord): Promise<void> {
    await this.db.query('update email_otps set attempts=$2, used_at=$3 where id=$1', [o.id, o.attempts, o.usedAt ?? null]);
  }

  async latestOtp(email: string, purpose: OtpPurpose): Promise<OtpRecord | undefined> {
    const { rows } = await this.db.query<OtpRow>(
      'select * from email_otps where email=$1 and purpose=$2 order by created_at desc, seq desc limit 1',
      [email, purpose],
    );
    return rows[0] && toOtp(rows[0]);
  }

  async voidOtps(email: string, purpose: OtpPurpose, at: number): Promise<void> {
    await this.db.query('update email_otps set used_at=$3 where email=$1 and purpose=$2 and used_at is null', [email, purpose, at]);
  }

  async countOtpsSince(by: { email: string } | { ipHash: string }, since: number): Promise<number> {
    const [column, value] = 'email' in by ? ['email', by.email] : ['ip_hash', by.ipHash];
    const { rows } = await this.db.query<{ n: string | number }>(`select count(*) as n from email_otps where ${column}=$1 and created_at >= $2`, [value, since]);
    return Number(rows[0]?.n ?? 0);
  }

  async deleteOtpsOf(email: string): Promise<void> {
    await this.db.query('delete from email_otps where email=$1', [email]);
  }

  async recordAttempt(key: string, at: number): Promise<void> {
    await this.db.query('insert into auth_attempts (key, at) values ($1,$2)', [key, at]);
  }

  async attemptsSince(key: string, since: number): Promise<number[]> {
    const { rows } = await this.db.query<{ at: string | number }>('select at from auth_attempts where key=$1 and at >= $2 order by at', [key, since]);
    return rows.map((r) => Number(r.at));
  }

  async clearAttempts(key: string): Promise<void> {
    await this.db.query('delete from auth_attempts where key=$1', [key]);
  }

  async purgeAuthDataBefore(before: number): Promise<void> {
    await this.db.query('delete from email_otps where created_at < $1', [before]);
    await this.db.query('delete from auth_attempts where at < $1', [before]);
  }
}
