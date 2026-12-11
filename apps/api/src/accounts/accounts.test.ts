import { beforeEach, describe, expect, it } from 'vitest';
import { AccountsService } from './accounts.service.js';
import { InMemoryAccountRepository, InMemoryAvatarStorage, OutboxMailer } from './in-memory.js';
import { ScryptPasswordHasher } from './password.js';
import { ShareLinksCleaner } from './share-links-cleaner.js';
import { InMemoryShareLinkRepository, ShareLinksService } from '../share-links/index.js';
import type { PasswordHasher } from './types.js';

const HOUR = 3_600_000;
const MIN = 60_000;
const T0 = 1_800_000_000_000;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

/** Cheap hasher so most tests stay fast; the real one has its own test. */
class FakeHasher implements PasswordHasher {
  async hash(p: string) { return `h:${p}`; }
  async verify(p: string, h: string) { return h === `h:${p}`; }
}

let repo: InMemoryAccountRepository;
let avatars: InMemoryAvatarStorage;
let mailer: OutboxMailer;
let links: ShareLinksService;
let service: AccountsService;
let seq = 0;

beforeEach(() => {
  seq = 0;
  repo = new InMemoryAccountRepository();
  avatars = new InMemoryAvatarStorage();
  mailer = new OutboxMailer();
  links = new ShareLinksService(new InMemoryShareLinkRepository(), { getSession: async () => undefined }, () => `id${++seq}`);
  service = new AccountsService(repo, new FakeHasher(), avatars, mailer, [new ShareLinksCleaner(links)], () => `acc${++seq}`, {
    invitedEmails: ['Runner@Example.com', 'b@example.com'],
  });
});

async function registered() {
  const r = await service.register({ email: 'runner@example.com', password: 'matkhau-dai', displayName: 'Hùng' }, T0);
  if (!r.ok) throw new Error(r.message);
  return r.profile;
}

describe('accounts: registration (invited emails only)', () => {
  it('registers an invited email, case-insensitive', async () => {
    const r = await service.register({ email: ' RUNNER@example.com ', password: 'matkhau-dai', displayName: '  Hùng  ' }, T0);
    expect(r).toMatchObject({ ok: true, profile: { email: 'runner@example.com', displayName: 'Hùng', hasAvatar: false } });
  });

  it('refuses an email that is not invited', async () => {
    const r = await service.register({ email: 'stranger@example.com', password: 'matkhau-dai', displayName: 'X' }, T0);
    expect(r).toMatchObject({ ok: false, error: 'NOT_INVITED' });
  });

  it('gives the same answer for a taken email as for an uninvited one', async () => {
    await registered();
    const taken = await service.register({ email: 'runner@example.com', password: 'matkhau-dai', displayName: 'Y' }, T0);
    const stranger = await service.register({ email: 'stranger@example.com', password: 'matkhau-dai', displayName: 'Y' }, T0);
    expect(taken).toEqual(stranger);
  });

  it('refuses weak passwords, bad emails and empty names', async () => {
    expect(await service.register({ email: 'runner@example.com', password: 'short', displayName: 'A' }, T0)).toMatchObject({ error: 'WEAK_PASSWORD' });
    expect(await service.register({ email: 'runner@example.com', password: 'runner@example.com', displayName: 'A' }, T0)).toMatchObject({ error: 'WEAK_PASSWORD' });
    expect(await service.register({ email: 'not-an-email', password: 'matkhau-dai', displayName: 'A' }, T0)).toMatchObject({ error: 'INVALID_INPUT' });
    expect(await service.register({ email: 'runner@example.com', password: 'matkhau-dai', displayName: '   ' }, T0)).toMatchObject({ error: 'INVALID_INPUT' });
  });

  it('never stores the password in clear text', async () => {
    const real = new AccountsService(repo, new ScryptPasswordHasher(), avatars, mailer, [], () => 'real1', { invitedEmails: ['runner@example.com'] });
    await real.register({ email: 'runner@example.com', password: 'matkhau-dai', displayName: 'A' }, T0);
    const account = await repo.findAccountByEmail('runner@example.com');
    expect(account?.passwordHash).toMatch(/^scrypt\$/);
    expect(account?.passwordHash).not.toContain('matkhau-dai');
  });
});

describe('accounts: 24 h sign-in', () => {
  it('signs in and the session lasts exactly 24 hours', async () => {
    await registered();
    const login = await service.login('runner@example.com', 'matkhau-dai', T0);
    if (!login.ok) throw new Error(login.message);
    expect(login.expiresAt).toBe(T0 + 24 * HOUR);
    expect(await service.authenticate(login.token, T0 + 24 * HOUR - 1)).toMatchObject({ ok: true });
    expect(await service.authenticate(login.token, T0 + 24 * HOUR)).toMatchObject({ ok: false, error: 'NOT_SIGNED_IN' });
  });

  it('wrong password and unknown email give the same message', async () => {
    await registered();
    const wrong = await service.login('runner@example.com', 'sai-mat-khau', T0);
    const unknown = await service.login('nobody@example.com', 'sai-mat-khau', T0);
    expect(wrong).toEqual(unknown);
  });

  it('locks after 5 wrong attempts, even for the right password, then unlocks', async () => {
    await registered();
    for (let i = 0; i < 5; i++) await service.login('runner@example.com', 'sai', T0);
    expect(await service.login('runner@example.com', 'matkhau-dai', T0 + MIN)).toMatchObject({ error: 'LOCKED' });
    expect(await service.login('runner@example.com', 'matkhau-dai', T0 + 15 * MIN)).toMatchObject({ ok: true });
  });

  it('logout ends that session only', async () => {
    await registered();
    const a = await service.login('runner@example.com', 'matkhau-dai', T0);
    const b = await service.login('runner@example.com', 'matkhau-dai', T0);
    if (!a.ok || !b.ok) throw new Error('login failed');
    await service.logout(a.token);
    expect(await service.authenticate(a.token, T0)).toMatchObject({ ok: false });
    expect(await service.authenticate(b.token, T0)).toMatchObject({ ok: true });
  });

  it('refuses a made-up token', async () => {
    expect(await service.authenticate('nope', T0)).toMatchObject({ ok: false, error: 'NOT_SIGNED_IN' });
  });
});

describe('accounts: profile (name + avatar)', () => {
  it('changes the display name with the same rules as spectators', async () => {
    const p = await registered();
    expect(await service.updateDisplayName(p.id, '  Hùng   Nguyễn ')).toMatchObject({ ok: true, profile: { displayName: 'Hùng Nguyễn' } });
    expect(await service.updateDisplayName(p.id, 'x'.repeat(41))).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
  });

  it('stores a real image and replaces the old file', async () => {
    const p = await registered();
    await service.setAvatar(p.id, PNG, T0);
    expect(avatars.files.size).toBe(1);
    expect(await service.setAvatar(p.id, PNG, T0 + 1)).toMatchObject({ ok: true, profile: { hasAvatar: true } });
    expect(avatars.files.size).toBe(1);
  });

  it('refuses a non-image renamed as an image, empty and oversized files', async () => {
    const p = await registered();
    expect(await service.setAvatar(p.id, new TextEncoder().encode('<script>alert(1)</script>'), T0)).toMatchObject({ error: 'INVALID_AVATAR' });
    expect(await service.setAvatar(p.id, new Uint8Array(), T0)).toMatchObject({ error: 'INVALID_AVATAR' });
    const big = new Uint8Array(2 * 1024 * 1024 + 1);
    big.set(PNG);
    expect(await service.setAvatar(p.id, big, T0)).toMatchObject({ error: 'INVALID_AVATAR' });
    expect(avatars.files.size).toBe(0);
  });

  it('removes the avatar file', async () => {
    const p = await registered();
    await service.setAvatar(p.id, PNG, T0);
    expect(await service.removeAvatar(p.id)).toMatchObject({ ok: true, profile: { hasAvatar: false } });
    expect(avatars.files.size).toBe(0);
  });
});

describe('accounts: forgot password', () => {
  it('mails a one-time link, resets the password and ends every session', async () => {
    await registered();
    const session = await service.login('runner@example.com', 'matkhau-dai', T0);
    if (!session.ok) throw new Error('login failed');
    await service.requestPasswordReset('runner@example.com', T0);
    expect(mailer.sent).toHaveLength(1);
    const token = mailer.sent[0]!.token;
    expect(await service.resetPassword(token, 'mat-khau-moi-1', T0 + MIN)).toMatchObject({ ok: true });
    expect(await service.authenticate(session.token, T0 + MIN)).toMatchObject({ ok: false });
    expect(await service.login('runner@example.com', 'matkhau-dai', T0 + MIN)).toMatchObject({ ok: false });
    expect(await service.login('runner@example.com', 'mat-khau-moi-1', T0 + MIN)).toMatchObject({ ok: true });
    expect(await service.resetPassword(token, 'mat-khau-moi-2', T0 + MIN)).toMatchObject({ error: 'INVALID_RESET_TOKEN' });
  });

  it('says nothing and sends nothing for an unknown email', async () => {
    await expect(service.requestPasswordReset('nobody@example.com', T0)).resolves.toBeUndefined();
    expect(mailer.sent).toHaveLength(0);
  });

  it('expires after 30 minutes and a new request voids the old link', async () => {
    await registered();
    await service.requestPasswordReset('runner@example.com', T0);
    await service.requestPasswordReset('runner@example.com', T0 + MIN);
    const [first, second] = mailer.sent;
    expect(await service.resetPassword(first!.token, 'mat-khau-moi-1', T0 + 2 * MIN)).toMatchObject({ error: 'INVALID_RESET_TOKEN' });
    expect(await service.resetPassword(second!.token, 'mat-khau-moi-1', T0 + MIN + 30 * MIN)).toMatchObject({ error: 'INVALID_RESET_TOKEN' });
  });

  it('applies the password rules to the new password', async () => {
    await registered();
    await service.requestPasswordReset('runner@example.com', T0);
    expect(await service.resetPassword(mailer.sent[0]!.token, 'short', T0)).toMatchObject({ error: 'WEAK_PASSWORD' });
  });
});

describe('accounts: delete account (CLAUDE.md rule 8)', () => {
  it('needs the right password', async () => {
    const p = await registered();
    expect(await service.deleteAccount(p.id, 'sai', T0)).toMatchObject({ ok: false, error: 'INVALID_CREDENTIALS' });
    expect(await service.getProfile(p.id)).toMatchObject({ ok: true });
  });

  it('erases account, sessions, avatar and revokes share links', async () => {
    const p = await registered();
    const session = await service.login('runner@example.com', 'matkhau-dai', T0);
    if (!session.ok) throw new Error('login failed');
    await service.setAvatar(p.id, PNG, T0);
    const link = await links.createLink(p.id, { kind: 'ALL_SESSIONS' }, T0);
    if (!link.ok) throw new Error('link failed');
    expect(await service.deleteAccount(p.id, 'matkhau-dai', T0 + MIN)).toEqual({ ok: true });
    expect(await service.getProfile(p.id)).toMatchObject({ ok: false });
    expect(await service.authenticate(session.token, T0 + MIN)).toMatchObject({ ok: false });
    expect(await service.login('runner@example.com', 'matkhau-dai', T0 + MIN)).toMatchObject({ ok: false });
    expect(avatars.files.size).toBe(0);
    expect((await links.listLinks(p.id)).every((l) => l.status === 'REVOKED')).toBe(true);
  });

  it('keeps the account when a cleaner fails', async () => {
    const failing = { name: 'broken', deleteAllDataOf: async () => { throw new Error('storage down'); } };
    const s = new AccountsService(repo, new FakeHasher(), avatars, mailer, [failing], () => `acc${++seq}`, { invitedEmails: ['runner@example.com'] });
    const r = await s.register({ email: 'runner@example.com', password: 'matkhau-dai', displayName: 'A' }, T0);
    if (!r.ok) throw new Error(r.message);
    await expect(s.deleteAccount(r.profile.id, 'matkhau-dai', T0)).rejects.toThrow('storage down');
    expect(await s.getProfile(r.profile.id)).toMatchObject({ ok: true });
  });
});

describe('accounts: password hashing', () => {
  it('scrypt verifies the right password only and salts each hash', async () => {
    const hasher = new ScryptPasswordHasher();
    const a = await hasher.hash('matkhau-dai');
    const b = await hasher.hash('matkhau-dai');
    expect(a).not.toBe(b);
    expect(await hasher.verify('matkhau-dai', a)).toBe(true);
    expect(await hasher.verify('matkhau-khac', a)).toBe(false);
    expect(await hasher.verify('x', 'garbage')).toBe(false);
  });
});
