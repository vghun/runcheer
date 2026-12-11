import type { Db } from '../db/db.js';
import type { AccountRecord, AccountRepository, ResetRecord, SessionRecord } from './types.js';

interface AccountRow {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  avatar_content_type: string | null;
  avatar_storage_key: string | null;
  avatar_updated_at: string | number | null;
  created_at: string | number;
}

function toAccount(r: AccountRow): AccountRecord {
  const account: AccountRecord = {
    id: r.id,
    email: r.email,
    passwordHash: r.password_hash,
    displayName: r.display_name,
    createdAt: Number(r.created_at),
  };
  if (r.avatar_storage_key && r.avatar_content_type && r.avatar_updated_at !== null) {
    account.avatar = {
      contentType: r.avatar_content_type as NonNullable<AccountRecord['avatar']>['contentType'],
      storageKey: r.avatar_storage_key,
      updatedAt: Number(r.avatar_updated_at),
    };
  }
  return account;
}

/** Accounts, sign-in sessions and password resets in Postgres (Supabase). Same contract as the in-memory one. */
export class PgAccountRepository implements AccountRepository {
  constructor(private readonly db: Db) {}

  async insertAccount(a: AccountRecord): Promise<void> {
    await this.db.query(
      `insert into accounts (id, email, password_hash, display_name, avatar_content_type, avatar_storage_key, avatar_updated_at, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [a.id, a.email, a.passwordHash, a.displayName, a.avatar?.contentType ?? null, a.avatar?.storageKey ?? null, a.avatar?.updatedAt ?? null, a.createdAt],
    );
  }

  async updateAccount(a: AccountRecord): Promise<void> {
    await this.db.query(
      `update accounts set email=$2, password_hash=$3, display_name=$4, avatar_content_type=$5, avatar_storage_key=$6, avatar_updated_at=$7 where id=$1`,
      [a.id, a.email, a.passwordHash, a.displayName, a.avatar?.contentType ?? null, a.avatar?.storageKey ?? null, a.avatar?.updatedAt ?? null],
    );
  }

  /** Sessions, resets, run sessions and share links go with it (ON DELETE CASCADE). */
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

  async insertReset(r: ResetRecord): Promise<void> {
    await this.db.query('insert into password_resets (token_hash, account_id, expires_at) values ($1,$2,$3)', [r.tokenHash, r.accountId, r.expiresAt]);
  }

  async findReset(tokenHash: string): Promise<ResetRecord | undefined> {
    const { rows } = await this.db.query<{ token_hash: string; account_id: string; expires_at: string | number }>('select * from password_resets where token_hash=$1', [tokenHash]);
    const r = rows[0];
    return r && { tokenHash: r.token_hash, accountId: r.account_id, expiresAt: Number(r.expires_at) };
  }

  async deleteResetsOfAccount(accountId: string): Promise<void> {
    await this.db.query('delete from password_resets where account_id=$1', [accountId]);
  }
}
