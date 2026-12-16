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
  /** Cover photo of the home screen (web /runs, app home). Same private storage as the avatar. */
  cover?: Avatar;
  createdAt: number;
  /** When the emailed code was entered. Absent: registered but not activated, cannot sign in. */
  verifiedAt?: number;
  /** Every new account is a Runner (VĐV). Coach/admin roles do not exist yet. */
  role: Role;
}

export type Role = 'RUNNER';

export type OtpPurpose = 'REGISTER' | 'RESET';

/** One emailed code. Only an HMAC of the code is stored, never the code. */
export interface OtpRecord {
  id: string;
  email: string;
  purpose: OtpPurpose;
  codeHash: string;
  createdAt: number;
  expiresAt: number;
  /** Wrong tries so far. */
  attempts: number;
  /** Used, replaced by a newer code, or burnt by too many wrong tries. */
  usedAt?: number;
  /** HMAC of the requesting IP, for the per-IP send limit. */
  ipHash?: string;
}

/** Only the hash of a session or reset token is stored. */
export interface SessionRecord {
  tokenHash: string;
  accountId: string;
  createdAt: number;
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
  insertOtp(record: OtpRecord): Promise<void>;
  updateOtp(record: OtpRecord): Promise<void>;
  /** The newest code for this email and purpose, used or not. */
  latestOtp(email: string, purpose: OtpPurpose): Promise<OtpRecord | undefined>;
  /** Marks every unused code of this email and purpose as used (a new code replaces them). */
  voidOtps(email: string, purpose: OtpPurpose, at: number): Promise<void>;
  /** Codes sent since `since`, all purposes, to this email or from this IP hash. */
  countOtpsSince(by: { email: string } | { ipHash: string }, since: number): Promise<number>;
  deleteOtpsOf(email: string): Promise<void>;
  /** A failed sign-in under `key` ("email:..." or "ip:..."). */
  recordAttempt(key: string, at: number): Promise<void>;
  /** Times of failed sign-ins under `key` since `since`, oldest first. */
  attemptsSince(key: string, since: number): Promise<number[]>;
  clearAttempts(key: string): Promise<void>;
  /** Drops codes and failed sign-ins older than `before` (housekeeping, done now and then). */
  purgeAuthDataBefore(before: number): Promise<void>;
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

/** Sends the emailed codes. The service never returns a code to the caller and never logs it. */
export interface Mailer {
  sendCode(email: string, code: string, purpose: OtpPurpose, validSeconds: number): Promise<void>;
  /** Someone tried to register an email that already has an account: tell its owner, with no code. */
  sendAlreadyRegistered(email: string): Promise<void>;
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
  /** Sign-in session length on the web. Owner decision: 24 hours. */
  sessionHours: number;
  /** Sign-in session length in the phone app (owner decision 16/12/2026: 30 days, so background work keeps going). */
  appSessionDays: number;
  /** Owner decision (13/12/2026): anyone with an address at this domain may register. */
  allowedEmailDomain: string;
  /** Owner decision: at least 8 characters. */
  passwordMinLength: number;
  /** Owner decisions (13/12/2026): 6 digits, valid 60 s, resend after 60 s, 5 wrong tries per code. */
  otpDigits: number;
  otpValidSeconds: number;
  otpResendSeconds: number;
  otpMaxAttempts: number;
  /** Proposed by the assistant, not in the SRS: needs owner approval. */
  otpMaxPerEmailPerHour: number;
  otpMaxPerIpPerHour: number;
  passwordMaxLength: number;
  maxFailedLogins: number;
  lockMinutes: number;
  maxFailedLoginsPerIp: number;
  displayNameMaxLength: number;
  avatarMaxBytes: number;
  /** Proposed: the web and the app shrink the photo to 1600 px JPEG first (a few hundred KB). */
  coverMaxBytes: number;
}

export type AccountError =
  | 'INVALID_INPUT'
  | 'NOT_GMAIL'
  | 'WEAK_PASSWORD'
  | 'PASSWORD_MISMATCH'
  | 'INVALID_CREDENTIALS'
  | 'NOT_VERIFIED'
  | 'LOCKED'
  | 'RATE_LIMITED'
  | 'INVALID_CODE'
  | 'MAIL_FAILED'
  | 'NOT_SIGNED_IN'
  | 'INVALID_AVATAR';

export type Result<T> = ({ ok: true } & T) | { ok: false; error: AccountError; message: string };

/** What the Runner sees of an account. Never the hash. */
export interface Profile {
  id: string;
  email: string;
  displayName: string;
  hasAvatar: boolean;
  /** Absent from API versions before the cover photo. */
  hasCover?: boolean;
  /** Changes with each new cover, so screens reload it. */
  coverUpdatedAt?: number;
  role: Role;
}

/** What the forms get after a code was (or would have been) sent. The same whether or not the email has an account. */
export interface CodeSent {
  message: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
}
