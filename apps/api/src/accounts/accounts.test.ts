import { beforeEach, describe, expect, it } from 'vitest';
import { AccountsService, signInClient } from './accounts.service.js';
import { InMemoryAccountRepository, InMemoryAvatarStorage, OutboxMailer } from './in-memory.js';
import { checkCode, generateCode, hashCode } from './otp.js';
import { ScryptPasswordHasher } from './password.js';
import { ShareLinksCleaner } from './share-links-cleaner.js';
import { InMemoryShareLinkRepository, ShareLinksService } from '../share-links/index.js';
import type { OtpRecord, PasswordHasher } from './types.js';

const HOUR = 3_600_000;
const MIN = 60_000;
const SEC = 1000;
const T0 = 1_800_000_000_000;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const SECRET = 'test-secret';
const EMAIL = 'runner@gmail.com';
const PW = 'matkhau-dai';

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
  service = new AccountsService(repo, new FakeHasher(), avatars, mailer, [new ShareLinksCleaner(links)], () => `acc${++seq}`, SECRET);
});

const lastCode = () => {
  const mail = [...mailer.sent].reverse().find((m) => m.code);
  if (!mail?.code) throw new Error('no code sent');
  return mail.code;
};

/** Registers and activates EMAIL (code entered at T0 + 10 s). */
async function registered(s: AccountsService = service, email = EMAIL) {
  const r = await s.register({ email, password: PW, passwordConfirm: PW }, T0, '1.2.3.4');
  if (!r.ok) throw new Error(r.message);
  const v = await s.verifyRegistration(email, lastCode(), T0 + 10 * SEC);
  if (!v.ok) throw new Error(v.message);
  return v.profile;
}

describe('accounts: open registration for Gmail with an emailed code', () => {
  it('any @gmail.com registers: code sent, account inactive until the code, then signed in as a Runner', async () => {
    const r = await service.register({ email: ' Runner@Gmail.com ', password: PW, passwordConfirm: PW }, T0);
    expect(r).toMatchObject({ ok: true, expiresInSeconds: 60, resendAfterSeconds: 60 });
    expect(mailer.sent).toEqual([{ email: EMAIL, code: expect.stringMatching(/^\d{6}$/), purpose: 'REGISTER' }]);
    expect(await service.login(EMAIL, PW, T0 + SEC)).toMatchObject({ ok: false, error: 'NOT_VERIFIED' });
    const v = await service.verifyRegistration(EMAIL, lastCode(), T0 + 30 * SEC);
    expect(v).toMatchObject({ ok: true, profile: { email: EMAIL, displayName: 'runner', role: 'RUNNER' } });
    expect(await service.login(EMAIL, PW, T0 + MIN)).toMatchObject({ ok: true });
  });

  it('refuses other domains, short passwords and a confirmation that does not match', async () => {
    expect(await service.register({ email: 'a@yahoo.com', password: PW, passwordConfirm: PW }, T0)).toMatchObject({ error: 'NOT_GMAIL' });
    expect(await service.register({ email: 'a@gmail.com.vn', password: PW, passwordConfirm: PW }, T0)).toMatchObject({ error: 'NOT_GMAIL' });
    expect(await service.register({ email: EMAIL, password: 'short12', passwordConfirm: 'short12' }, T0)).toMatchObject({ error: 'WEAK_PASSWORD' });
    expect(await service.register({ email: EMAIL, password: PW, passwordConfirm: PW + 'x' }, T0)).toMatchObject({ error: 'PASSWORD_MISMATCH' });
    expect(await service.register({ email: 'not-an-email', password: PW, passwordConfirm: PW }, T0)).toMatchObject({ error: 'INVALID_INPUT' });
    expect(mailer.sent).toHaveLength(0);
  });

  it('an email that already has an account gets the same answer, and its owner a mail with no code', async () => {
    await registered();
    const again = await service.register({ email: EMAIL, password: 'mat-khau-khac', passwordConfirm: 'mat-khau-khac' }, T0 + 5 * MIN);
    const fresh = await service.register({ email: 'other@gmail.com', password: PW, passwordConfirm: PW }, T0 + 5 * MIN);
    expect(again).toEqual(fresh);
    expect(mailer.sent.at(-2)).toEqual({ email: EMAIL, alreadyRegistered: true });
    expect(await service.login(EMAIL, PW, T0 + 6 * MIN)).toMatchObject({ ok: true }); // password unchanged
  });

  it('never stores the password or the code in clear text', async () => {
    const real = new AccountsService(repo, new ScryptPasswordHasher(), avatars, mailer, [], () => `r${++seq}`, SECRET);
    await real.register({ email: EMAIL, password: PW, passwordConfirm: PW }, T0, '1.2.3.4');
    const account = await repo.findAccountByEmail(EMAIL);
    expect(account?.passwordHash).toMatch(/^scrypt\$/);
    const otp = await repo.latestOtp(EMAIL, 'REGISTER');
    expect(JSON.stringify(otp)).not.toContain(lastCode());
    expect(JSON.stringify(otp)).not.toContain('1.2.3.4');
  });
});

describe('accounts: the emailed code (OTP)', () => {
  it('expires after exactly 60 seconds (checked on the server)', async () => {
    await service.register({ email: EMAIL, password: PW, passwordConfirm: PW }, T0);
    const code = lastCode();
    expect(await service.verifyRegistration(EMAIL, code, T0 + 60 * SEC)).toMatchObject({ ok: false, error: 'INVALID_CODE', message: expect.stringContaining('hết hạn') });
    expect(await service.verifyRegistration(EMAIL, code, T0 + 60 * SEC - 1)).toMatchObject({ ok: true });
  });

  it('works once only', async () => {
    await service.register({ email: EMAIL, password: PW, passwordConfirm: PW }, T0);
    const code = lastCode();
    expect(await service.verifyRegistration(EMAIL, code, T0 + SEC)).toMatchObject({ ok: true });
    expect(await service.verifyRegistration(EMAIL, code, T0 + 2 * SEC)).toMatchObject({ ok: false, error: 'INVALID_CODE' });
  });

  it('a wrong code counts a try; 5 wrong tries burn the code, even the right one fails after', async () => {
    await service.register({ email: EMAIL, password: PW, passwordConfirm: PW }, T0);
    const code = lastCode();
    const wrong = code === '000000' ? '111111' : '000000';
    expect(await service.verifyRegistration(EMAIL, wrong, T0 + SEC)).toMatchObject({ error: 'INVALID_CODE', message: expect.stringContaining('Còn 4 lần') });
    for (let i = 0; i < 4; i++) await service.verifyRegistration(EMAIL, wrong, T0 + SEC);
    expect(await service.verifyRegistration(EMAIL, code, T0 + 2 * SEC)).toMatchObject({ ok: false, message: expect.stringContaining('quá nhiều') });
  });

  it('resend is allowed after 60 s only, and the new code voids the old one', async () => {
    await service.register({ email: EMAIL, password: PW, passwordConfirm: PW }, T0);
    const first = lastCode();
    expect(await service.resendCode(EMAIL, 'REGISTER', T0 + 30 * SEC)).toMatchObject({ ok: false, error: 'RATE_LIMITED', message: expect.stringContaining('30 giây') });
    expect(await service.resendCode(EMAIL, 'REGISTER', T0 + 60 * SEC)).toMatchObject({ ok: true });
    const second = lastCode();
    if (first !== second) expect(await service.verifyRegistration(EMAIL, first, T0 + 61 * SEC)).toMatchObject({ ok: false });
    expect(await service.verifyRegistration(EMAIL, second, T0 + 62 * SEC)).toMatchObject({ ok: true });
  });

  it('limits codes per email (5 an hour) and per IP (20 an hour)', async () => {
    await service.register({ email: EMAIL, password: PW, passwordConfirm: PW }, T0, '9.9.9.9');
    for (let i = 1; i < 5; i++) expect(await service.resendCode(EMAIL, 'REGISTER', T0 + i * MIN, '9.9.9.9')).toMatchObject({ ok: true });
    expect(await service.resendCode(EMAIL, 'REGISTER', T0 + 5 * MIN, '9.9.9.9')).toMatchObject({ error: 'RATE_LIMITED', message: expect.stringContaining('email') });
    expect(await service.resendCode(EMAIL, 'REGISTER', T0 + HOUR + MIN, '9.9.9.9')).toMatchObject({ ok: true });

    for (let i = 0; i < 20; i++) {
      expect(await service.register({ email: `u${i}@gmail.com`, password: PW, passwordConfirm: PW }, T0 + 2 * HOUR, '7.7.7.7')).toMatchObject({ ok: true });
    }
    expect(await service.register({ email: 'u99@gmail.com', password: PW, passwordConfirm: PW }, T0 + 2 * HOUR, '7.7.7.7')).toMatchObject({ error: 'RATE_LIMITED', message: expect.stringContaining('mạng') });
    expect(await service.register({ email: 'u99@gmail.com', password: PW, passwordConfirm: PW }, T0 + 2 * HOUR, '8.8.8.8')).toMatchObject({ ok: true });
  });

  it('a code for one purpose does not work for the other', async () => {
    await registered();
    await service.requestPasswordReset(EMAIL, T0 + 5 * MIN);
    expect(await service.verifyRegistration(EMAIL, lastCode(), T0 + 5 * MIN + SEC)).toMatchObject({ ok: false });
  });

  it('pure helpers: 6 digits with leading zeros, keyed hash, check outcomes', () => {
    for (let i = 0; i < 50; i++) expect(generateCode(6)).toMatch(/^\d{6}$/);
    const h = (c: string) => hashCode(SECRET, EMAIL, 'REGISTER', c);
    const rec: OtpRecord = { id: 'o', email: EMAIL, purpose: 'REGISTER', codeHash: h('012345'), createdAt: T0, expiresAt: T0 + MIN, attempts: 0 };
    expect(checkCode(rec, '012345', h('012345'), T0, 5).result).toBe('OK');
    expect(checkCode(rec, '12345', h('12345'), T0, 5).result).toBe('WRONG');
    expect(checkCode(rec, '012345', h('012345'), T0 + MIN, 5).result).toBe('EXPIRED');
    expect(checkCode({ ...rec, usedAt: T0 }, '012345', h('012345'), T0, 5).result).toBe('USED');
    expect(checkCode(undefined, '012345', h('012345'), T0, 5).result).toBe('USED');
    expect(hashCode(SECRET, EMAIL, 'RESET', '012345')).not.toBe(h('012345'));
    expect(hashCode('other-secret', EMAIL, 'REGISTER', '012345')).not.toBe(h('012345'));
  });
});

describe('accounts: 24 h sign-in', () => {
  it('signs in and the session lasts exactly 24 hours', async () => {
    await registered();
    const login = await service.login(EMAIL, PW, T0);
    if (!login.ok) throw new Error(login.message);
    expect(login.expiresAt).toBe(T0 + 24 * HOUR);
    expect(await service.authenticate(login.token, T0 + 24 * HOUR - 1)).toMatchObject({ ok: true });
    expect(await service.authenticate(login.token, T0 + 24 * HOUR)).toMatchObject({ ok: false, error: 'NOT_SIGNED_IN' });
  });

  it('the phone app signs in for 30 days (owner decision 16/12/2026); the web and older apps keep 24 hours', async () => {
    await registered();
    const app = await service.login(EMAIL, PW, T0, undefined, signInClient('app'));
    if (!app.ok) throw new Error(app.message);
    expect(app.expiresAt).toBe(T0 + 30 * 24 * HOUR);
    expect(await service.authenticate(app.token, T0 + 30 * 24 * HOUR - 1)).toMatchObject({ ok: true });
    expect(await service.authenticate(app.token, T0 + 30 * 24 * HOUR)).toMatchObject({ ok: false, error: 'NOT_SIGNED_IN' });
    for (const raw of [undefined, 'web', 'APP', 1]) expect(signInClient(raw)).toBe('WEB');
    const web = await service.login(EMAIL, PW, T0, undefined, signInClient(undefined));
    expect(web.ok && web.expiresAt).toBe(T0 + 24 * HOUR);
  });

  it('wrong password and unknown email give the same message', async () => {
    await registered();
    const wrong = await service.login(EMAIL, 'sai-mat-khau', T0);
    const unknown = await service.login('nobody@gmail.com', 'sai-mat-khau', T0);
    expect(wrong).toEqual(unknown);
  });

  it('an inactive account with a wrong password looks like any wrong password', async () => {
    await service.register({ email: EMAIL, password: PW, passwordConfirm: PW }, T0);
    expect(await service.login(EMAIL, 'sai-mat-khau', T0)).toMatchObject({ error: 'INVALID_CREDENTIALS' });
  });

  it('locks after 5 wrong attempts, even for the right password, then unlocks', async () => {
    await registered();
    for (let i = 0; i < 5; i++) await service.login(EMAIL, 'sai', T0);
    expect(await service.login(EMAIL, PW, T0 + MIN)).toMatchObject({ error: 'LOCKED', message: expect.stringContaining('14 phút') });
    expect(await service.login(EMAIL, PW, T0 + 15 * MIN)).toMatchObject({ ok: true });
  });

  it('limits failed sign-ins per IP across emails (30 in 15 minutes)', async () => {
    await registered();
    for (let i = 0; i < 30; i++) await service.login(`x${i}@gmail.com`, 'sai', T0, '5.5.5.5');
    expect(await service.login(EMAIL, PW, T0 + MIN, '5.5.5.5')).toMatchObject({ error: 'LOCKED' });
    expect(await service.login(EMAIL, PW, T0 + MIN, '6.6.6.6')).toMatchObject({ ok: true });
  });

  it('logout ends that session only', async () => {
    await registered();
    const a = await service.login(EMAIL, PW, T0);
    const b = await service.login(EMAIL, PW, T0);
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

describe('accounts: cover photo', () => {
  it('stores a cover apart from the avatar, replaces it and goes back to the default', async () => {
    const p = await registered();
    await service.setAvatar(p.id, PNG, T0);
    expect(await service.setCover(p.id, PNG, T0 + 5)).toMatchObject({ ok: true, profile: { hasAvatar: true, hasCover: true, coverUpdatedAt: T0 + 5 } });
    expect(avatars.files.size).toBe(2);
    await service.setCover(p.id, PNG, T0 + 6);
    expect(avatars.files.size).toBe(2);
    expect((await service.getCover(p.id))?.contentType).toBe('image/png');
    const removed = await service.removeCover(p.id);
    expect(removed).toMatchObject({ ok: true, profile: { hasAvatar: true, hasCover: false } });
    expect(removed.ok && 'coverUpdatedAt' in removed.profile).toBe(false);
    expect(avatars.files.size).toBe(1);
    expect(await service.getCover(p.id)).toBeUndefined();
  });

  it('refuses a non-image and an oversized cover', async () => {
    const p = await registered();
    expect(await service.setCover(p.id, new TextEncoder().encode('<svg onload=alert(1)>'), T0)).toMatchObject({ error: 'INVALID_AVATAR', message: 'Ảnh bìa phải là PNG, JPEG hoặc WebP.' });
    const big = new Uint8Array(2 * 1024 * 1024 + 1);
    big.set(PNG);
    expect(await service.setCover(p.id, big, T0)).toMatchObject({ error: 'INVALID_AVATAR' });
    expect(avatars.files.size).toBe(0);
  });

  it('deleting the account deletes the cover file', async () => {
    const p = await registered();
    await service.setCover(p.id, PNG, T0);
    expect(await service.deleteAccount(p.id, 'matkhau-dai', T0 + MIN)).toEqual({ ok: true });
    expect(avatars.files.size).toBe(0);
  });
});

describe('accounts: forgot password by code', () => {
  it('mails a code, resets the password and ends every session', async () => {
    await registered();
    const session = await service.login(EMAIL, PW, T0 + MIN);
    if (!session.ok) throw new Error('login failed');
    expect(await service.requestPasswordReset(EMAIL, T0 + 2 * MIN)).toMatchObject({ ok: true });
    const code = lastCode();
    expect(mailer.sent.at(-1)).toMatchObject({ email: EMAIL, purpose: 'RESET' });
    const input = { email: EMAIL, code, password: 'mat-khau-moi-1', passwordConfirm: 'mat-khau-moi-1' };
    expect(await service.resetPassword(input, T0 + 2 * MIN + 20 * SEC)).toMatchObject({ ok: true });
    expect(await service.authenticate(session.token, T0 + 3 * MIN)).toMatchObject({ ok: false });
    expect(await service.login(EMAIL, PW, T0 + 3 * MIN)).toMatchObject({ ok: false });
    expect(await service.login(EMAIL, 'mat-khau-moi-1', T0 + 3 * MIN)).toMatchObject({ ok: true });
    expect(await service.resetPassword({ ...input, password: 'mat-khau-moi-2', passwordConfirm: 'mat-khau-moi-2' }, T0 + 3 * MIN)).toMatchObject({ error: 'INVALID_CODE' });
  });

  it('gives the same answer and sends nothing for an unknown email', async () => {
    await registered();
    const known = await service.requestPasswordReset(EMAIL, T0 + 2 * MIN);
    const sent = mailer.sent.length;
    expect(await service.requestPasswordReset('nobody@gmail.com', T0 + 2 * MIN)).toEqual(known);
    expect(mailer.sent).toHaveLength(sent);
  });

  it('expires after 60 s and checks the new password and its confirmation', async () => {
    await registered();
    await service.requestPasswordReset(EMAIL, T0 + 2 * MIN);
    const code = lastCode();
    expect(await service.resetPassword({ email: EMAIL, code, password: 'short', passwordConfirm: 'short' }, T0 + 2 * MIN)).toMatchObject({ error: 'WEAK_PASSWORD' });
    expect(await service.resetPassword({ email: EMAIL, code, password: 'mat-khau-moi-1', passwordConfirm: 'khac-nhau-1' }, T0 + 2 * MIN)).toMatchObject({ error: 'PASSWORD_MISMATCH' });
    expect(await service.resetPassword({ email: EMAIL, code, password: 'mat-khau-moi-1', passwordConfirm: 'mat-khau-moi-1' }, T0 + 3 * MIN)).toMatchObject({ error: 'INVALID_CODE' });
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
    const session = await service.login(EMAIL, 'matkhau-dai', T0);
    if (!session.ok) throw new Error('login failed');
    await service.setAvatar(p.id, PNG, T0);
    const link = await links.createLink(p.id, { kind: 'ALL_SESSIONS' }, T0);
    if (!link.ok) throw new Error('link failed');
    expect(await service.deleteAccount(p.id, 'matkhau-dai', T0 + MIN)).toEqual({ ok: true });
    expect(await service.getProfile(p.id)).toMatchObject({ ok: false });
    expect(await service.authenticate(session.token, T0 + MIN)).toMatchObject({ ok: false });
    expect(await service.login(EMAIL, 'matkhau-dai', T0 + MIN)).toMatchObject({ ok: false });
    expect(avatars.files.size).toBe(0);
    expect((await links.listLinks(p.id)).every((l) => l.status === 'REVOKED')).toBe(true);
  });

  it('keeps the account when a cleaner fails', async () => {
    const failing = { name: 'broken', deleteAllDataOf: async () => { throw new Error('storage down'); } };
    const s = new AccountsService(repo, new FakeHasher(), avatars, mailer, [failing], () => `acc${++seq}`, SECRET);
    const p = await registered(s);
    await expect(s.deleteAccount(p.id, PW, T0)).rejects.toThrow('storage down');
    expect(await s.getProfile(p.id)).toMatchObject({ ok: true });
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
