import type {
  AccountRecord,
  AccountRepository,
  AvatarStorage,
  Mailer,
  OtpPurpose,
  OtpRecord,
  SessionRecord,
} from './types.js';

/** For tests and local runs. A Supabase repository will implement the same interface. */
export class InMemoryAccountRepository implements AccountRepository {
  private readonly accounts = new Map<string, AccountRecord>();
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly otps = new Map<string, OtpRecord>();
  private attempts: { key: string; at: number }[] = [];

  async insertAccount(r: AccountRecord) { this.accounts.set(r.id, { ...r }); }
  async updateAccount(r: AccountRecord) { this.accounts.set(r.id, { ...r }); }
  async deleteAccount(id: string) { this.accounts.delete(id); }
  async findAccountById(id: string) { const a = this.accounts.get(id); return a && { ...a }; }
  async findAccountByEmail(email: string) {
    for (const a of this.accounts.values()) if (a.email === email) return { ...a };
    return undefined;
  }
  async insertSession(r: SessionRecord) { this.sessions.set(r.tokenHash, { ...r }); }
  async findSession(h: string) { const s = this.sessions.get(h); return s && { ...s }; }
  async deleteSession(h: string) { this.sessions.delete(h); }
  async deleteSessionsOfAccount(accountId: string) {
    for (const [h, s] of this.sessions) if (s.accountId === accountId) this.sessions.delete(h);
  }
  async insertOtp(r: OtpRecord) { this.otps.set(r.id, { ...r }); }
  async updateOtp(r: OtpRecord) { this.otps.set(r.id, { ...r }); }
  async latestOtp(email: string, purpose: OtpPurpose) {
    let latest: OtpRecord | undefined;
    // Insertion order breaks ties, like the id order in Postgres would not: the newest row wins.
    for (const r of this.otps.values()) if (r.email === email && r.purpose === purpose && (!latest || r.createdAt >= latest.createdAt)) latest = r;
    return latest && { ...latest };
  }
  async voidOtps(email: string, purpose: OtpPurpose, at: number) {
    for (const r of this.otps.values()) if (r.email === email && r.purpose === purpose && r.usedAt === undefined) r.usedAt = at;
  }
  async countOtpsSince(by: { email: string } | { ipHash: string }, since: number) {
    let n = 0;
    for (const r of this.otps.values()) {
      if (r.createdAt < since) continue;
      if ('email' in by ? r.email === by.email : r.ipHash === by.ipHash) n++;
    }
    return n;
  }
  async deleteOtpsOf(email: string) {
    for (const [id, r] of this.otps) if (r.email === email) this.otps.delete(id);
  }
  async recordAttempt(key: string, at: number) { this.attempts.push({ key, at }); }
  async attemptsSince(key: string, since: number) {
    return this.attempts.filter((a) => a.key === key && a.at >= since).map((a) => a.at).sort((x, y) => x - y);
  }
  async clearAttempts(key: string) { this.attempts = this.attempts.filter((a) => a.key !== key); }
  async purgeAuthDataBefore(before: number) {
    for (const [id, r] of this.otps) if (r.createdAt < before) this.otps.delete(id);
    this.attempts = this.attempts.filter((a) => a.at >= before);
  }
}

export class InMemoryAvatarStorage implements AvatarStorage {
  readonly files = new Map<string, { bytes: Uint8Array; contentType: string }>();
  async put(key: string, bytes: Uint8Array, contentType: string) { this.files.set(key, { bytes, contentType }); }
  async get(key: string) { return this.files.get(key); }
  async remove(key: string) { this.files.delete(key); }
}

/**
 * Keeps sent mail in memory (tests). Used when no mail server is configured: it says so on the console but never
 * prints a code. For local browser tests only, `fileSink` appends each mail as a JSON line to a file.
 */
export class OutboxMailer implements Mailer {
  readonly sent: { email: string; code?: string; purpose?: OtpPurpose; alreadyRegistered?: boolean }[] = [];
  constructor(
    private readonly echo?: (line: string) => void,
    private readonly fileSink?: (line: string) => void,
  ) {}
  async sendCode(email: string, code: string, purpose: OtpPurpose) {
    this.sent.push({ email, code, purpose });
    this.echo?.(`[mail] chưa cấu hình GMAIL_USER/GMAIL_APP_PASSWORD: mã ${purpose === 'REGISTER' ? 'đăng ký' : 'đặt lại mật khẩu'} không được gửi.`);
    this.fileSink?.(JSON.stringify({ email, code, purpose }));
  }
  async sendAlreadyRegistered(email: string) {
    this.sent.push({ email, alreadyRegistered: true });
    this.fileSink?.(JSON.stringify({ email, alreadyRegistered: true }));
  }
}
