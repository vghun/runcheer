import type {
  AccountRecord,
  AccountRepository,
  AvatarStorage,
  Mailer,
  ResetRecord,
  SessionRecord,
} from './types.js';

/** For tests and local runs. A Supabase repository will implement the same interface. */
export class InMemoryAccountRepository implements AccountRepository {
  private readonly accounts = new Map<string, AccountRecord>();
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly resets = new Map<string, ResetRecord>();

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
  async insertReset(r: ResetRecord) { this.resets.set(r.tokenHash, { ...r }); }
  async findReset(h: string) { const r = this.resets.get(h); return r && { ...r }; }
  async deleteResetsOfAccount(accountId: string) {
    for (const [h, r] of this.resets) if (r.accountId === accountId) this.resets.delete(h);
  }
}

export class InMemoryAvatarStorage implements AvatarStorage {
  readonly files = new Map<string, { bytes: Uint8Array; contentType: string }>();
  async put(key: string, bytes: Uint8Array, contentType: string) { this.files.set(key, { bytes, contentType }); }
  async get(key: string) { return this.files.get(key); }
  async remove(key: string) { this.files.delete(key); }
}

/** Keeps sent mail in memory (tests) and, if `echo` is set, prints it for local runs. No real email is sent. */
export class OutboxMailer implements Mailer {
  readonly sent: { email: string; token: string }[] = [];
  constructor(private readonly echo?: (line: string) => void) {}
  async sendPasswordReset(email: string, token: string) {
    this.sent.push({ email, token });
    this.echo?.(`[DEV mailer] reset password for ${email}: token=${token}`);
  }
}
