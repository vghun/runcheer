export interface Avatar {
  contentType: 'image/png' | 'image/jpeg' | 'image/webp';
  /** Where the storage adapter keeps the file. Never a public URL: files are private, served by signed URL. */
  storageKey: string;
  updatedAt: number;
}

export interface AccountRecord {
  id: string;
  /** Lower-case, trimmed. */
  email: string;
  passwordHash: string;
  displayName: string;
  avatar?: Avatar;
  createdAt: number;
}

/** Only the hash of a session or reset token is stored. */
export interface SessionRecord {
  tokenHash: string;
  accountId: string;
  createdAt: number;
  expiresAt: number;
}

export interface ResetRecord {
  tokenHash: string;
  accountId: string;
  expiresAt: number;
}

export interface AccountRepository {
  insertAccount(record: AccountRecord): Promise<void>;
  updateAccount(record: AccountRecord): Promise<void>;
  deleteAccount(id: string): Promise<void>;
  findAccountById(id: string): Promise<AccountRecord | undefined>;
  findAccountByEmail(email: string): Promise<AccountRecord | undefined>;
  insertSession(record: SessionRecord): Promise<void>;
  findSession(tokenHash: string): Promise<SessionRecord | undefined>;
  deleteSession(tokenHash: string): Promise<void>;
  deleteSessionsOfAccount(accountId: string): Promise<void>;
  insertReset(record: ResetRecord): Promise<void>;
  findReset(tokenHash: string): Promise<ResetRecord | undefined>;
  deleteResetsOfAccount(accountId: string): Promise<void>;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, hash: string): Promise<boolean>;
}

/** Private storage for avatar files (Supabase Storage later). */
export interface AvatarStorage {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<{ bytes: Uint8Array; contentType: string } | undefined>;
  remove(key: string): Promise<void>;
}

/** Sends the password reset link. The service never returns the token to the caller. */
export interface Mailer {
  sendPasswordReset(email: string, token: string): Promise<void>;
}

/**
 * Anything that owns data of a Runner and must be erased with the account (CLAUDE.md rule 8):
 * share links now; races, messages and voice files on Storage when those exist.
 */
export interface AccountDataCleaner {
  readonly name: string;
  deleteAllDataOf(accountId: string, now: number): Promise<void>;
}

export interface AccountsConfig {
  /** Sign-in session length. Owner decision: 24 hours. */
  sessionHours: number;
  /** Emails allowed to register (trial: 3-4 people). Owner decision: internal only. */
  invitedEmails: string[];
  /** Proposed by the assistant, not in the SRS: needs owner approval. */
  passwordMinLength: number;
  passwordMaxLength: number;
  resetTokenMinutes: number;
  maxFailedLogins: number;
  lockMinutes: number;
  displayNameMaxLength: number;
  avatarMaxBytes: number;
}

export type AccountError =
  | 'INVALID_INPUT'
  | 'NOT_INVITED'
  | 'WEAK_PASSWORD'
  | 'INVALID_CREDENTIALS'
  | 'LOCKED'
  | 'NOT_SIGNED_IN'
  | 'INVALID_RESET_TOKEN'
  | 'INVALID_AVATAR';

export type Result<T> = ({ ok: true } & T) | { ok: false; error: AccountError; message: string };

/** What the Runner sees of an account. Never the hash. */
export interface Profile {
  id: string;
  email: string;
  displayName: string;
  hasAvatar: boolean;
}
