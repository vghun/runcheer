import { generateToken, hashToken } from '../share-links/token.js';
import { normalizeDisplayName } from '../share-links/display-name.js';
import type {
  AccountDataCleaner,
  AccountRecord,
  AccountRepository,
  AccountsConfig,
  AvatarStorage,
  Mailer,
  PasswordHasher,
  Profile,
  Result,
} from './types.js';

const HOUR = 3_600_000;
const MINUTE = 60_000;

export const DEFAULT_ACCOUNTS_CONFIG: AccountsConfig = {
  sessionHours: 24,
  invitedEmails: [],
  passwordMinLength: 8,
  passwordMaxLength: 128,
  resetTokenMinutes: 30,
  maxFailedLogins: 5,
  lockMinutes: 15,
  displayNameMaxLength: 40,
  avatarMaxBytes: 2 * 1024 * 1024,
};

const MSG = {
  badLogin: 'Email hoặc mật khẩu không đúng.',
  notInvited: 'Không thể đăng ký với email này.',
  notSignedIn: 'Bạn cần đăng nhập.',
  badReset: 'Liên kết đặt lại mật khẩu không còn hiệu lực hoặc không hợp lệ.',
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
 * Runner accounts. Owner decisions: email + password, registration only for invited emails,
 * profile = display name + avatar, delete account, forgot password, 24 h sign-in.
 * The SRS has no original FR-001..039 text; everything not decided by the owner is a proposed
 * default in `AccountsConfig`. Times are epoch ms passed in by the caller.
 * Failure messages never reveal whether an email has an account.
 */
export class AccountsService {
  private readonly config: AccountsConfig;
  private readonly failures = new Map<string, { count: number; lockedUntil: number }>();
  private dummyHash?: Promise<string>;

  constructor(
    private readonly repo: AccountRepository,
    private readonly hasher: PasswordHasher,
    private readonly avatars: AvatarStorage,
    private readonly mailer: Mailer,
    private readonly cleaners: AccountDataCleaner[],
    private readonly newId: () => string,
    config: Partial<AccountsConfig> = {},
  ) {
    this.config = { ...DEFAULT_ACCOUNTS_CONFIG, ...config };
    this.config.invitedEmails = this.config.invitedEmails.map((e) => e.trim().toLowerCase());
  }

  async register(input: { email: string; password: string; displayName: string }, now: number): Promise<Result<{ profile: Profile }>> {
    const email = normalizeEmail(input.email);
    if (!email) return { ok: false, error: 'INVALID_INPUT', message: 'Email không hợp lệ.' };
    const name = normalizeDisplayName(input.displayName, this.config.displayNameMaxLength);
    if (!name.ok) return { ok: false, error: 'INVALID_INPUT', message: name.message };
    const weak = this.passwordProblem(input.password, email);
    if (weak) return { ok: false, error: 'WEAK_PASSWORD', message: weak };
    // Not invited and already registered look the same, so the form cannot be used to probe emails.
    if (!this.config.invitedEmails.includes(email) || (await this.repo.findAccountByEmail(email))) {
      return { ok: false, error: 'NOT_INVITED', message: MSG.notInvited };
    }
    const account: AccountRecord = {
      id: this.newId(),
      email,
      passwordHash: await this.hasher.hash(input.password),
      displayName: name.name,
      createdAt: now,
    };
    await this.repo.insertAccount(account);
    return { ok: true, profile: toProfile(account) };
  }

  async login(emailRaw: string, password: string, now: number): Promise<Result<{ token: string; expiresAt: number; profile: Profile }>> {
    const email = normalizeEmail(emailRaw) ?? emailRaw.trim().toLowerCase();
    const state = this.failures.get(email);
    if (state && state.lockedUntil > now) {
      return { ok: false, error: 'LOCKED', message: `Thử sai quá nhiều lần. Hãy thử lại sau ${Math.ceil((state.lockedUntil - now) / MINUTE)} phút.` };
    }
    const account = await this.repo.findAccountByEmail(email);
    // Hash work is done even when the account does not exist, so timing does not reveal it.
    const valid = await this.hasher.verify(password, account?.passwordHash ?? (await this.getDummyHash()));
    if (!account || !valid) {
      this.recordFailure(email, now);
      return { ok: false, error: 'INVALID_CREDENTIALS', message: MSG.badLogin };
    }
    this.failures.delete(email);
    const token = generateToken();
    const expiresAt = now + this.config.sessionHours * HOUR;
    await this.repo.insertSession({ tokenHash: hashToken(token), accountId: account.id, createdAt: now, expiresAt });
    return { ok: true, token, expiresAt, profile: toProfile(account) };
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

  /** Always succeeds from the caller's view: an unknown email gets the same answer and no mail. */
  async requestPasswordReset(emailRaw: string, now: number): Promise<void> {
    const email = normalizeEmail(emailRaw);
    const account = email ? await this.repo.findAccountByEmail(email) : undefined;
    if (!account) return;
    await this.repo.deleteResetsOfAccount(account.id);
    const token = generateToken();
    await this.repo.insertReset({ tokenHash: hashToken(token), accountId: account.id, expiresAt: now + this.config.resetTokenMinutes * MINUTE });
    await this.mailer.sendPasswordReset(account.email, token);
  }

  /** The link works once. Every sign-in of the account is ended, so a stolen session does not survive. */
  async resetPassword(token: string, newPassword: string, now: number): Promise<Result<object>> {
    const reset = await this.repo.findReset(hashToken(token));
    const account = reset && reset.expiresAt > now ? await this.repo.findAccountById(reset.accountId) : undefined;
    if (!reset || !account) return { ok: false, error: 'INVALID_RESET_TOKEN', message: MSG.badReset };
    const weak = this.passwordProblem(newPassword, account.email);
    if (weak) return { ok: false, error: 'WEAK_PASSWORD', message: weak };
    account.passwordHash = await this.hasher.hash(newPassword);
    await this.repo.updateAccount(account);
    await this.repo.deleteResetsOfAccount(account.id);
    await this.repo.deleteSessionsOfAccount(account.id);
    this.failures.delete(account.email);
    return { ok: true };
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
    await this.repo.deleteSessionsOfAccount(accountId);
    await this.repo.deleteResetsOfAccount(accountId);
    await this.repo.deleteAccount(accountId);
    return { ok: true };
  }

  private passwordProblem(password: string, email: string): string | undefined {
    const { passwordMinLength: min, passwordMaxLength: max } = this.config;
    if ([...password].length < min) return `Mật khẩu cần ít nhất ${min} ký tự.`;
    if ([...password].length > max) return `Mật khẩu tối đa ${max} ký tự.`;
    if (password.toLowerCase() === email) return 'Mật khẩu không được trùng email.';
    return undefined;
  }

  private recordFailure(email: string, now: number) {
    const state = this.failures.get(email) ?? { count: 0, lockedUntil: 0 };
    state.count += 1;
    if (state.count >= this.config.maxFailedLogins) {
      state.lockedUntil = now + this.config.lockMinutes * MINUTE;
      state.count = 0;
    }
    this.failures.set(email, state);
  }

  private getDummyHash(): Promise<string> {
    return (this.dummyHash ??= this.hasher.hash(generateToken()));
  }
}

function toProfile(a: AccountRecord): Profile {
  return { id: a.id, email: a.email, displayName: a.displayName, hasAvatar: Boolean(a.avatar) };
}
