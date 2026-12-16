import { generateToken, hashToken } from '../share-links/token.js';
import { normalizeDisplayName } from '../share-links/display-name.js';
import type {
  AccountDataCleaner,
  AccountRecord,
  AccountRepository,
  AccountsConfig,
  AvatarStorage,
  CodeSent,
  Mailer,
  OtpPurpose,
  OtpRecord,
  PasswordHasher,
  Profile,
  Result,
} from './types.js';
import { checkCode, generateCode, hashCode, hashIp } from './otp.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MINUTE = 60_000;
const SECOND = 1000;

/** Who signs in: the phone app (sends `client: "app"`) or the web. Older app builds send nothing and get the web length. */
export type SignInClient = 'APP' | 'WEB';
export const signInClient = (raw: unknown): SignInClient => (raw === 'app' ? 'APP' : 'WEB');

export const DEFAULT_ACCOUNTS_CONFIG: AccountsConfig = {
  sessionHours: 24,
  appSessionDays: 30,
  allowedEmailDomain: 'gmail.com',
  passwordMinLength: 8,
  otpDigits: 6,
  otpValidSeconds: 60,
  otpResendSeconds: 60,
  otpMaxAttempts: 5,
  otpMaxPerEmailPerHour: 5,
  otpMaxPerIpPerHour: 20,
  passwordMaxLength: 128,
  maxFailedLogins: 5,
  lockMinutes: 15,
  maxFailedLoginsPerIp: 30,
  displayNameMaxLength: 40,
  avatarMaxBytes: 2 * 1024 * 1024,
  coverMaxBytes: 2 * 1024 * 1024,
};

const MSG = {
  badLogin: 'Email hoặc mật khẩu không đúng.',
  notSignedIn: 'Bạn cần đăng nhập.',
  codeSent: 'Đã gửi mã. Hãy xem hộp thư (cả mục Spam).',
  badCode: 'Mã không đúng.',
  expiredCode: 'Mã đã hết hạn. Bấm "Gửi lại mã" để nhận mã mới.',
  usedCode: 'Mã không còn hiệu lực. Bấm "Gửi lại mã" để nhận mã mới.',
  tooMany: 'Nhập sai quá nhiều lần. Bấm "Gửi lại mã" để nhận mã mới.',
  notVerified: 'Tài khoản chưa kích hoạt. Hãy nhập mã đã gửi tới email.',
  mailFailed: 'Chưa gửi được email. Hãy thử lại sau ít phút.',
  mismatch: 'Hai mật khẩu không giống nhau.',
};

export function normalizeEmail(raw: string): string | undefined {
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : undefined;
}

/** Image type from the first bytes, so a renamed file is not accepted. */
export function sniffImageType(bytes: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | undefined {
  const starts = (sig: number[], at = 0) => sig.every((b, i) => bytes[at + i] === b);
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  return undefined;
}

/**
 * Runner accounts. Owner decisions (13/12/2026): anyone with a Gmail address registers with a password and
 * an emailed 6-digit code (valid 60 s, single use); forgot password works by code too; every account is a
 * Runner; profile = display name + avatar; 24 h sign-in. Values not decided by the owner are proposed
 * defaults in `AccountsConfig`. Times are epoch ms passed in by the caller.
 * Answers never reveal whether an email has an account, and codes are never logged.
 * Limits (codes sent, failed sign-ins) are kept in the repository, not in memory: the API runs as
 * short-lived serverless instances.
 */
export class AccountsService {
  private readonly config: AccountsConfig;
  private dummyHash?: Promise<string>;

  constructor(
    private readonly repo: AccountRepository,
    private readonly hasher: PasswordHasher,
    private readonly avatars: AvatarStorage,
    private readonly mailer: Mailer,
    private readonly cleaners: AccountDataCleaner[],
    private readonly newId: () => string,
    /** Server secret for the HMAC of codes and IPs (OTP_SECRET). */
    private readonly secret: string,
    config: Partial<AccountsConfig> = {},
  ) {
    this.config = { ...DEFAULT_ACCOUNTS_CONFIG, ...config };
  }

  /**
   * Step 1 of registration. A new email gets an account that is not active yet and a code by email.
   * An email that already has an active account gets the same answer, and its owner a mail with no code.
   */
  async register(
    input: { email: string; password: string; passwordConfirm: string; displayName?: string },
    now: number,
    ip?: string,
  ): Promise<Result<CodeSent>> {
    const email = normalizeEmail(input.email);
    if (!email) return { ok: false, error: 'INVALID_INPUT', message: 'Email không hợp lệ.' };
    if (!email.endsWith(`@${this.config.allowedEmailDomain}`)) {
      return { ok: false, error: 'NOT_GMAIL', message: `Hiện chỉ đăng ký được bằng địa chỉ @${this.config.allowedEmailDomain}.` };
    }
    const weak = this.passwordProblem(input.password, email);
    if (weak) return { ok: false, error: 'WEAK_PASSWORD', message: weak };
    if (input.password !== input.passwordConfirm) return { ok: false, error: 'PASSWORD_MISMATCH', message: MSG.mismatch };
    let displayName = email.split('@')[0]!.slice(0, this.config.displayNameMaxLength);
    if (input.displayName?.trim()) {
      const name = normalizeDisplayName(input.displayName, this.config.displayNameMaxLength);
      if (!name.ok) return { ok: false, error: 'INVALID_INPUT', message: name.message };
      displayName = name.name;
    }

    const limited = await this.sendLimit(email, now, ip);
    if (limited) return limited;
    const existing = await this.repo.findAccountByEmail(email);
    if (existing?.verifiedAt !== undefined) {
      await this.recordSend(email, 'REGISTER', now, ip);
      return this.deliver(() => this.mailer.sendAlreadyRegistered(email));
    }
    const passwordHash = await this.hasher.hash(input.password);
    if (existing) {
      // Registering again before entering the code: the latest password wins.
      existing.passwordHash = passwordHash;
      existing.displayName = displayName;
      await this.repo.updateAccount(existing);
    } else {
      await this.repo.insertAccount({ id: this.newId(), email, passwordHash, displayName, createdAt: now, role: 'RUNNER' });
    }
    return this.issueCode(email, 'REGISTER', now, ip);
  }

  /** Step 2 of registration: the right code activates the account and signs in. */
  async verifyRegistration(emailRaw: string, code: string, now: number, client: SignInClient = 'WEB'): Promise<Result<{ token: string; expiresAt: number; profile: Profile }>> {
    const email = normalizeEmail(emailRaw) ?? '';
    const account = email ? await this.repo.findAccountByEmail(email) : undefined;
    const checked = await this.useCode(email, 'REGISTER', code, now);
    if (!checked.ok) return checked;
    // A code for an email that has no inactive account cannot exist; answer as for a wrong code.
    if (!account || account.verifiedAt !== undefined) return { ok: false, error: 'INVALID_CODE', message: MSG.badCode };
    account.verifiedAt = now;
    await this.repo.updateAccount(account);
    return this.startSession(account, now, client);
  }

  /** "Gửi lại mã". Same answer whether or not there is anything to send. */
  async resendCode(emailRaw: string, purpose: OtpPurpose, now: number, ip?: string): Promise<Result<CodeSent>> {
    const email = normalizeEmail(emailRaw);
    if (!email) return { ok: false, error: 'INVALID_INPUT', message: 'Email không hợp lệ.' };
    const limited = await this.sendLimit(email, now, ip);
    if (limited) return limited;
    const account = await this.repo.findAccountByEmail(email);
    const active = account?.verifiedAt !== undefined;
    if (purpose === 'REGISTER' && account && !active) return this.issueCode(email, 'REGISTER', now, ip);
    if (purpose === 'RESET' && account && active) return this.issueCode(email, 'RESET', now, ip);
    // Nothing to send; still counted, so the answer and the limits look the same as for a real send.
    await this.recordSend(email, purpose, now, ip);
    return { ok: true, ...this.sentReply() };
  }

  /** Forgot password, step 1: a code to the email if it has an active account. */
  async requestPasswordReset(emailRaw: string, now: number, ip?: string): Promise<Result<CodeSent>> {
    return this.resendCode(emailRaw, 'RESET', now, ip);
  }

  /** Forgot password, step 2. Every sign-in of the account is ended, so a stolen session does not survive. */
  async resetPassword(input: { email: string; code: string; password: string; passwordConfirm: string }, now: number): Promise<Result<object>> {
    const email = normalizeEmail(input.email) ?? '';
    const weak = this.passwordProblem(input.password, email);
    if (weak) return { ok: false, error: 'WEAK_PASSWORD', message: weak };
    if (input.password !== input.passwordConfirm) return { ok: false, error: 'PASSWORD_MISMATCH', message: MSG.mismatch };
    const checked = await this.useCode(email, 'RESET', input.code, now);
    if (!checked.ok) return checked;
    const account = await this.repo.findAccountByEmail(email);
    if (!account) return { ok: false, error: 'INVALID_CODE', message: MSG.badCode };
    account.passwordHash = await this.hasher.hash(input.password);
    await this.repo.updateAccount(account);
    await this.repo.deleteSessionsOfAccount(account.id);
    await this.repo.clearAttempts(`email:${email}`);
    return { ok: true };
  }

  async login(emailRaw: string, password: string, now: number, ip?: string, client: SignInClient = 'WEB'): Promise<Result<{ token: string; expiresAt: number; profile: Profile }>> {
    const email = normalizeEmail(emailRaw) ?? emailRaw.trim().toLowerCase();
    const keys = [`email:${email}`, ...(ip ? [`ip:${hashIp(this.secret, ip)}`] : [])];
    const locked = await this.lockedFor(keys, now);
    if (locked) return { ok: false, error: 'LOCKED', message: `Thử sai quá nhiều lần. Hãy thử lại sau ${Math.ceil(locked / MINUTE)} phút.` };
    const account = await this.repo.findAccountByEmail(email);
    // Hash work is done even when the account does not exist, so timing does not reveal it.
    const valid = await this.hasher.verify(password, account?.passwordHash ?? (await this.getDummyHash()));
    if (!account || !valid) {
      for (const key of keys) await this.repo.recordAttempt(key, now);
      return { ok: false, error: 'INVALID_CREDENTIALS', message: MSG.badLogin };
    }
    // Only after the right password, so this does not reveal which emails registered.
    if (account.verifiedAt === undefined) return { ok: false, error: 'NOT_VERIFIED', message: MSG.notVerified };
    await this.repo.clearAttempts(`email:${email}`);
    return this.startSession(account, now, client);
  }

  async logout(token: string): Promise<void> {
    await this.repo.deleteSession(hashToken(token));
  }

  /** Who is this token? Expired sessions are removed and refused. Used by every Runner endpoint. */
  async authenticate(token: string, now: number): Promise<Result<{ accountId: string }>> {
    const session = await this.repo.findSession(hashToken(token));
    if (!session) return { ok: false, error: 'NOT_SIGNED_IN', message: MSG.notSignedIn };
    if (session.expiresAt <= now) {
      await this.repo.deleteSession(session.tokenHash);
      return { ok: false, error: 'NOT_SIGNED_IN', message: MSG.notSignedIn };
    }
    return { ok: true, accountId: session.accountId };
  }

  async getProfile(accountId: string): Promise<Result<{ profile: Profile }>> {
    const account = await this.repo.findAccountById(accountId);
    return account ? { ok: true, profile: toProfile(account) } : { ok: false, error: 'NOT_SIGNED_IN', message: MSG.notSignedIn };
  }

  async updateDisplayName(accountId: string, displayName: string): Promise<Result<{ profile: Profile }>> {
    const account = await this.repo.findAccountById(accountId);
    if (!account) return { ok: false, error: 'NOT_SIGNED_IN', message: MSG.notSignedIn };
    const name = normalizeDisplayName(displayName, this.config.displayNameMaxLength);
    if (!name.ok) return { ok: false, error: 'INVALID_INPUT', message: name.message };
    account.displayName = name.name;
    await this.repo.updateAccount(account);
    return { ok: true, profile: toProfile(account) };
  }

  async setAvatar(accountId: string, bytes: Uint8Array, now: number): Promise<Result<{ profile: Profile }>> {
    const account = await this.repo.findAccountById(accountId);
    if (!account) return { ok: false, error: 'NOT_SIGNED_IN', message: MSG.notSignedIn };
    if (bytes.length === 0 || bytes.length > this.config.avatarMaxBytes) {
      return { ok: false, error: 'INVALID_AVATAR', message: `Ảnh đại diện tối đa ${Math.floor(this.config.avatarMaxBytes / 1024 / 1024)} MB.` };
    }
    const contentType = sniffImageType(bytes);
    if (!contentType) return { ok: false, error: 'INVALID_AVATAR', message: 'Ảnh đại diện phải là PNG, JPEG hoặc WebP.' };
    const storageKey = `avatars/${account.id}/${generateToken()}`;
    await this.avatars.put(storageKey, bytes, contentType);
    const previous = account.avatar;
    account.avatar = { contentType, storageKey, updatedAt: now };
    await this.repo.updateAccount(account);
    if (previous) await this.avatars.remove(previous.storageKey);
    return { ok: true, profile: toProfile(account) };
  }

  /** The Runner's own avatar, for the profile screen. Private: only the owner can read it. */
  async getAvatar(accountId: string): Promise<{ bytes: Uint8Array; contentType: string } | undefined> {
    const account = await this.repo.findAccountById(accountId);
    return account?.avatar ? this.avatars.get(account.avatar.storageKey) : undefined;
  }

  async removeAvatar(accountId: string): Promise<Result<{ profile: Profile }>> {
    const account = await this.repo.findAccountById(accountId);
    if (!account) return { ok: false, error: 'NOT_SIGNED_IN', message: MSG.notSignedIn };
    if (account.avatar) {
      const key = account.avatar.storageKey;
      delete account.avatar;
      await this.repo.updateAccount(account);
      await this.avatars.remove(key);
    }
    return { ok: true, profile: toProfile(account) };
  }

  /** Cover photo: same checks and same private storage as the avatar (PNG/JPEG/WebP read from the bytes). */
  async setCover(accountId: string, bytes: Uint8Array, now: number): Promise<Result<{ profile: Profile }>> {
    const account = await this.repo.findAccountById(accountId);
    if (!account) return { ok: false, error: 'NOT_SIGNED_IN', message: MSG.notSignedIn };
    if (bytes.length === 0 || bytes.length > this.config.coverMaxBytes) {
      return { ok: false, error: 'INVALID_AVATAR', message: `Ảnh bìa tối đa ${Math.floor(this.config.coverMaxBytes / 1024 / 1024)} MB.` };
    }
    const contentType = sniffImageType(bytes);
    if (!contentType) return { ok: false, error: 'INVALID_AVATAR', message: 'Ảnh bìa phải là PNG, JPEG hoặc WebP.' };
    const storageKey = `covers/${account.id}/${generateToken()}`;
    await this.avatars.put(storageKey, bytes, contentType);
    const previous = account.cover;
    account.cover = { contentType, storageKey, updatedAt: now };
    await this.repo.updateAccount(account);
    if (previous) await this.avatars.remove(previous.storageKey);
    return { ok: true, profile: toProfile(account) };
  }

  /** Only the owner reads their cover. */
  async getCover(accountId: string): Promise<{ bytes: Uint8Array; contentType: string } | undefined> {
    const account = await this.repo.findAccountById(accountId);
    return account?.cover ? this.avatars.get(account.cover.storageKey) : undefined;
  }

  /** Back to the default photo. */
  async removeCover(accountId: string): Promise<Result<{ profile: Profile }>> {
    const account = await this.repo.findAccountById(accountId);
    if (!account) return { ok: false, error: 'NOT_SIGNED_IN', message: MSG.notSignedIn };
    if (account.cover) {
      const key = account.cover.storageKey;
      delete account.cover;
      await this.repo.updateAccount(account);
      await this.avatars.remove(key);
    }
    return { ok: true, profile: toProfile(account) };
  }

  /**
   * Needs the password again. Erases the Runner's data through every cleaner first (CLAUDE.md rule 8);
   * if one fails the error propagates and the account is kept, so nothing is left half-deleted unnoticed.
   */
  async deleteAccount(accountId: string, password: string, now: number): Promise<Result<object>> {
    const account = await this.repo.findAccountById(accountId);
    if (!account) return { ok: false, error: 'NOT_SIGNED_IN', message: MSG.notSignedIn };
    if (!(await this.hasher.verify(password, account.passwordHash))) {
      return { ok: false, error: 'INVALID_CREDENTIALS', message: 'Mật khẩu không đúng.' };
    }
    for (const cleaner of this.cleaners) await cleaner.deleteAllDataOf(accountId, now);
    if (account.avatar) await this.avatars.remove(account.avatar.storageKey);
    if (account.cover) await this.avatars.remove(account.cover.storageKey);
    await this.repo.deleteSessionsOfAccount(accountId);
    await this.repo.deleteOtpsOf(account.email);
    await this.repo.clearAttempts(`email:${account.email}`);
    await this.repo.deleteAccount(accountId);
    return { ok: true };
  }

  private async startSession(account: AccountRecord, now: number, client: SignInClient): Promise<Result<{ token: string; expiresAt: number; profile: Profile }>> {
    const token = generateToken();
    // The app runs work in the background (GPS, coach notifications, reminders) that stops silently once signed out.
    const expiresAt = now + (client === 'APP' ? this.config.appSessionDays * DAY : this.config.sessionHours * HOUR);
    await this.repo.insertSession({ tokenHash: hashToken(token), accountId: account.id, createdAt: now, expiresAt });
    return { ok: true, token, expiresAt, profile: toProfile(account) };
  }

  /** Checks the newest code and saves the outcome (a try more, or used). */
  private async useCode(email: string, purpose: OtpPurpose, entered: string, now: number): Promise<Result<object>> {
    const code = entered.trim();
    const record = email ? await this.repo.latestOtp(email, purpose) : undefined;
    const check = checkCode(record, code, hashCode(this.secret, email, purpose, code), now, this.config.otpMaxAttempts);
    if (check.record) await this.repo.updateOtp(check.record);
    switch (check.result) {
      case 'OK':
        return { ok: true };
      case 'EXPIRED':
        return { ok: false, error: 'INVALID_CODE', message: MSG.expiredCode };
      case 'TOO_MANY':
        return { ok: false, error: 'INVALID_CODE', message: MSG.tooMany };
      case 'USED':
        return { ok: false, error: 'INVALID_CODE', message: MSG.usedCode };
      case 'WRONG': {
        const left = this.config.otpMaxAttempts - (check.record?.attempts ?? this.config.otpMaxAttempts);
        return { ok: false, error: 'INVALID_CODE', message: left > 0 ? `${MSG.badCode} Còn ${left} lần thử.` : MSG.tooMany };
      }
    }
  }

  /** A new code voids the older ones of the same email and purpose. */
  private async issueCode(email: string, purpose: OtpPurpose, now: number, ip?: string): Promise<Result<CodeSent>> {
    const code = generateCode(this.config.otpDigits);
    await this.repo.voidOtps(email, purpose, now);
    await this.recordSend(email, purpose, now, ip, hashCode(this.secret, email, purpose, code));
    return this.deliver(() => this.mailer.sendCode(email, code, purpose, this.config.otpValidSeconds));
  }

  /**
   * Every send (real or not) is a row, so the limits count the same either way. A row without a real code
   * has a random hash that no entry can match.
   */
  private async recordSend(email: string, purpose: OtpPurpose, now: number, ip?: string, codeHash?: string): Promise<void> {
    if (Math.random() < 0.05) await this.repo.purgeAuthDataBefore(now - 24 * HOUR);
    const record: OtpRecord = {
      id: this.newId(),
      email,
      purpose,
      codeHash: codeHash ?? hashCode(this.secret, email, purpose, generateToken()),
      createdAt: now,
      expiresAt: now + this.config.otpValidSeconds * SECOND,
      attempts: 0,
    };
    if (!codeHash) record.usedAt = now;
    if (ip) record.ipHash = hashIp(this.secret, ip);
    await this.repo.insertOtp(record);
  }

  private async sendLimit(email: string, now: number, ip?: string): Promise<{ ok: false; error: 'RATE_LIMITED'; message: string } | undefined> {
    const limited = (message: string) => ({ ok: false as const, error: 'RATE_LIMITED' as const, message });
    const latest = [await this.repo.latestOtp(email, 'REGISTER'), await this.repo.latestOtp(email, 'RESET')]
      .filter((r): r is OtpRecord => r !== undefined)
      .reduce((a, r) => Math.max(a, r.createdAt), 0);
    const wait = latest + this.config.otpResendSeconds * SECOND - now;
    if (wait > 0) return limited(`Hãy chờ ${Math.ceil(wait / SECOND)} giây rồi gửi lại mã.`);
    if ((await this.repo.countOtpsSince({ email }, now - HOUR)) >= this.config.otpMaxPerEmailPerHour) {
      return limited('Đã gửi quá nhiều mã cho email này. Hãy thử lại sau 1 giờ.');
    }
    if (ip && (await this.repo.countOtpsSince({ ipHash: hashIp(this.secret, ip) }, now - HOUR)) >= this.config.otpMaxPerIpPerHour) {
      return limited('Đã gửi quá nhiều mã từ mạng này. Hãy thử lại sau 1 giờ.');
    }
    return undefined;
  }

  private async deliver(send: () => Promise<void>): Promise<Result<CodeSent>> {
    try {
      await send();
    } catch (error) {
      // Never the code or the address: only that sending failed.
      console.error('[mail] gửi email thất bại:', error instanceof Error ? error.message : 'lỗi không rõ');
      return { ok: false, error: 'MAIL_FAILED', message: MSG.mailFailed };
    }
    return { ok: true, ...this.sentReply() };
  }

  private sentReply(): CodeSent {
    return { message: MSG.codeSent, expiresInSeconds: this.config.otpValidSeconds, resendAfterSeconds: this.config.otpResendSeconds };
  }

  /** Milliseconds left on a lock, 0 when none. A key is locked once it has the limit of failures in the window. */
  private async lockedFor(keys: string[], now: number): Promise<number> {
    const window = this.config.lockMinutes * MINUTE;
    let wait = 0;
    for (const key of keys) {
      const limit = key.startsWith('ip:') ? this.config.maxFailedLoginsPerIp : this.config.maxFailedLogins;
      const times = await this.repo.attemptsSince(key, now - window);
      if (times.length >= limit) wait = Math.max(wait, times[times.length - limit]! + window - now);
    }
    return wait;
  }

  private passwordProblem(password: string, email: string): string | undefined {
    const { passwordMinLength: min, passwordMaxLength: max } = this.config;
    if ([...password].length < min) return `Mật khẩu cần ít nhất ${min} ký tự.`;
    if ([...password].length > max) return `Mật khẩu tối đa ${max} ký tự.`;
    if (password.toLowerCase() === email) return 'Mật khẩu không được trùng email.';
    return undefined;
  }

  private getDummyHash(): Promise<string> {
    return (this.dummyHash ??= this.hasher.hash(generateToken()));
  }
}

function toProfile(a: AccountRecord): Profile {
  return {
    id: a.id,
    email: a.email,
    displayName: a.displayName,
    hasAvatar: Boolean(a.avatar),
    hasCover: Boolean(a.cover),
    ...(a.cover ? { coverUpdatedAt: a.cover.updatedAt } : {}),
    role: a.role,
  };
}
