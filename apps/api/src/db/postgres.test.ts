import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';
import { AccountsService } from '../accounts/accounts.service.js';
import { InMemoryAvatarStorage, OutboxMailer } from '../accounts/in-memory.js';
import { ScryptPasswordHasher } from '../accounts/password.js';
import { PgAccountRepository } from '../accounts/pg-repository.js';
import type { PasswordHasher } from '../accounts/types.js';
import { ShareLinksCleaner } from '../accounts/share-links-cleaner.js';
import { SessionsCleaner, SessionsService } from '../sessions/index.js';
import { PgSessionRepository } from '../sessions/pg-repository.js';
import { ShareLinksService } from '../share-links/index.js';
import { PgShareLinkRepository } from '../share-links/pg-repository.js';
import { MessagesService } from '../messages/messages.service.js';
import { InMemoryVoiceStorage } from '../messages/voice-storage.js';
import { PgMessageRepository } from '../messages/pg-repository.js';
import { RacesCleaner, RacesService } from '../races/index.js';
import { PgRaceRepository } from '../races/pg-repository.js';
import { SpectatorService } from '../spectator/spectator.service.js';
import { CoachingCleaner, CoachingService } from '../coaching/index.js';
import { PgCoachingRepository } from '../coaching/pg-repository.js';
import { TrainingCleaner, TrainingService } from '../training/index.js';
import { PgTrainingRepository } from '../training/pg-repository.js';
import type { Db } from './db.js';
import { runMigrations } from './migrate.js';
import { FollowsCleaner, FollowsService, PgFollowsRepository } from '../follows/index.js';
import { PlanDaysService } from '../training/plan-days.js';
import { PgPlanDaysRepository } from '../training/plan-days-pg.js';
import { PgSignatureRepository, SignaturesCleaner, SignaturesService } from '../signatures/index.js';
import { awardFor } from '../award/award.js';

/** Real PostgreSQL (PGlite, in this process) so the SQL and the schema are tested for real, with no server. */
function pgliteDb(pg: PGlite): Db {
  return {
    query: async <T>(text: string, params?: unknown[]) => {
      if (params === undefined) {
        const results = await pg.exec(text);
        return { rows: (results.at(-1)?.rows ?? []) as T[] };
      }
      return { rows: (await pg.query<T>(text, params)).rows };
    },
  };
}

const HOUR = 3_600_000;
const T0 = 1_800_000_000_000;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const startBody = {
  raceName: 'Giải thử',
  route: { name: 'Tuyến', points: [{ lat: 21, lon: 105, ele: 10 }, { lat: 21.001, lon: 105, ele: 12 }], elevationSource: 'GPX' },
  checkpoints: [{ id: 'c1', name: 'Nước', type: 'WATER_STATION', distanceMeters: 50, lat: 21.0005, lon: 105, dataSource: 'ROUTE' }],
};

let pg: PGlite;
/** Kept across simulated restarts, like the real bucket. */
const voices = new InMemoryVoiceStorage();
let db: Db;

/** Builds the whole app on `db`. Calling it again simulates a server restart: same data, new objects. */
const fakeHasher: PasswordHasher = { hash: async (p) => `h:${p}`, verify: async (p, h) => h === `h:${p}` };

function boot(avatars = new InMemoryAvatarStorage(), mailer = new OutboxMailer(), hasher: PasswordHasher = fakeHasher) {
  const sessions = new SessionsService(new PgSessionRepository(db), randomUUID);
  const raceRepo = new PgRaceRepository(db);
  const links = new ShareLinksService(new PgShareLinkRepository(db), sessions, randomUUID, {}, { getRaceOwner: async (id) => (await raceRepo.findById(id))?.runnerId });
  const races = new RacesService(raceRepo, sessions, links, randomUUID);
  const training = new TrainingService(new PgTrainingRepository(db), randomUUID);
  const planDays = new PlanDaysService(new PgPlanDaysRepository(db), randomUUID);
  const accountRepo = new PgAccountRepository(db);
  const coaching = new CoachingService(
    new PgCoachingRepository(db),
    async (id) => (await accountRepo.findAccountById(id))?.displayName,
    { record: (k, at) => accountRepo.recordAttempt(k, at), since: (k, since) => accountRepo.attemptsSince(k, since) },
    randomUUID,
  );
  const follows = new FollowsService(
    new PgFollowsRepository(db),
    async (id) => {
      const a = await accountRepo.findAccountById(id);
      return a && { displayName: a.displayName, hasAvatar: Boolean(a.avatar), hasCover: Boolean(a.cover) };
    },
    { record: (k, at) => accountRepo.recordAttempt(k, at), since: (k, since) => accountRepo.attemptsSince(k, since) },
  );
  const msgRepo = new PgMessageRepository(db);
  const signatureResolver = new SpectatorService(links, sessions, async () => undefined, races);
  const signatures = new SignaturesService(
    new PgSignatureRepository(db),
    (t, n) => signatureResolver.resolveTarget(t, n),
    races,
    { record: (k, at) => accountRepo.recordAttempt(k, at), since: (k, since) => accountRepo.attemptsSince(k, since) },
    randomUUID,
  );
  races.onDelete((id) => signatures.deleteForRace(id));
  const accounts = new AccountsService(accountRepo, hasher, avatars, mailer, [new ShareLinksCleaner(links), new SessionsCleaner(sessions), new RacesCleaner(races), new TrainingCleaner(training, planDays), new CoachingCleaner(coaching), new FollowsCleaner(follows), new SignaturesCleaner(signatures)], randomUUID, 'test-secret');
  const spectator = new SpectatorService(
    links,
    sessions,
    async (id) => {
      const p = await accounts.getProfile(id);
      return p.ok ? p.profile.displayName : undefined;
    },
    races,
  );
  const messages = new MessagesService(msgRepo, (t, n) => spectator.resolveTarget(t, n), races, sessions, randomUUID, voices);
  races.onDelete((id, runner) => messages.deleteForRace(id, runner));
  sessions.onDelete((id, runner) => messages.deleteForSession(id, runner));
  return { sessions, links, races, accounts, spectator, avatars, mailer, messages, training, planDays, coaching, follows, signatures };
}

beforeEach(async () => {
  pg = new PGlite();
  db = pgliteDb(pg);
  await runMigrations(db);
});

/** Registers and activates an account (code entered right away). */
async function activated(app: { accounts: AccountsService; mailer: OutboxMailer }, email = 'runner@gmail.com', displayName = 'Hùng', password = 'matkhau-dai') {
  const r = await app.accounts.register({ email, password, passwordConfirm: password, displayName }, T0, '1.2.3.4');
  if (!r.ok) throw new Error(r.message);
  const code = [...app.mailer.sent].reverse().find((m) => m.email === email && m.code)!.code!;
  const v = await app.accounts.verifyRegistration(email, code, T0 + 1000);
  if (!v.ok) throw new Error(v.message);
  return v;
}

const count = async (table: string) => Number((await db.query<{ n: string | number }>(`select count(*) as n from ${table}`)).rows[0]?.n);

describe('database: schema and migrations', () => {
  it('applies each migration once', async () => {
    expect(await runMigrations(db)).toEqual([]);
    expect(await count('schema_migrations')).toBe(16);
  });

  it('turns row level security on for every table, so the public Supabase key reads nothing', async () => {
    const { rows } = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and c.relname <> 'schema_migrations'`,
    );
    expect(rows.map((r) => r.relname).sort()).toEqual(['accounts', 'assignment_targets', 'auth_attempts', 'auth_sessions', 'coach_assignments', 'coach_groups', 'coach_members', 'email_otps', 'follows', 'messages', 'personal_plan_days', 'profile_codes', 'races', 'run_sessions', 'session_metrics', 'session_samples', 'share_links', 'signatures', 'training_workouts']);
    expect(rows.every((r) => r.relrowsecurity)).toBe(true);
  });

  it('refuses a second account with the same email and a SESSION link without a session', async () => {
    const app = boot();
    await activated(app);
    const row = (id: string) => db.query('insert into accounts (id,email,password_hash,display_name,created_at) values ($1,$2,$3,$4,$5)', [id, 'runner@gmail.com', 'x', 'B', T0]);
    await expect(row(randomUUID())).rejects.toThrow();
    const acc = (await db.query<{ id: string }>('select id from accounts')).rows[0]!.id;
    await expect(db.query(`insert into share_links (id,runner_id,scope_kind,token_hash,created_at) values ($1,$2,'SESSION','h',1)`, [randomUUID(), acc])).rejects.toThrow();
  });
});

describe('database: accounts survive a restart', () => {
  it('register with a code, sign in, profile, avatar, password reset all persist', async () => {
    const first = boot();
    const reg = await first.accounts.register({ email: 'Runner@Gmail.com', password: 'matkhau-dai', passwordConfirm: 'matkhau-dai' }, T0, '1.2.3.4');
    if (!reg.ok) throw new Error(reg.message);
    expect(await first.accounts.login('runner@gmail.com', 'matkhau-dai', T0)).toMatchObject({ error: 'NOT_VERIFIED' });
    const code = first.mailer.sent[0]!.code!;
    const restarted = boot(first.avatars); // the code survives a restart: it is in the database
    expect(await restarted.accounts.resendCode('runner@gmail.com', 'REGISTER', T0 + 1000, '1.2.3.4')).toMatchObject({ error: 'RATE_LIMITED' });
    const verified = await restarted.accounts.verifyRegistration('runner@gmail.com', code, T0 + 2000);
    if (!verified.ok) throw new Error(verified.message);
    const id = verified.profile.id;
    const login = await restarted.accounts.login('runner@gmail.com', 'matkhau-dai', T0 + 3000);
    if (!login.ok) throw new Error(login.message);
    await restarted.accounts.setAvatar(id, PNG, T0);
    await restarted.accounts.setCover(id, PNG, T0 + 7);
    await restarted.accounts.updateDisplayName(id, 'Hùng Chạy');

    const second = boot(first.avatars); // restart
    expect(await second.accounts.authenticate(login.token, T0 + HOUR)).toMatchObject({ ok: true, accountId: id });
    expect(await second.accounts.authenticate(login.token, T0 + 3000 + 24 * HOUR)).toMatchObject({ ok: false });
    expect(await second.accounts.getProfile(id)).toMatchObject({ ok: true, profile: { displayName: 'Hùng Chạy', hasAvatar: true, email: 'runner@gmail.com', role: 'RUNNER' } });
    expect((await second.accounts.getAvatar(id))?.contentType).toBe('image/png');
    expect(await second.accounts.getProfile(id)).toMatchObject({ ok: true, profile: { hasCover: true, coverUpdatedAt: T0 + 7 } });
    expect((await second.accounts.getCover(id))?.contentType).toBe('image/png');

    // Failed sign-ins are counted in the database, so a restart does not reset the lock.
    for (let i = 0; i < 5; i++) await second.accounts.login('runner@gmail.com', 'sai', T0 + HOUR);
    expect(await boot(first.avatars).accounts.login('runner@gmail.com', 'matkhau-dai', T0 + HOUR + 1000)).toMatchObject({ error: 'LOCKED' });

    await second.accounts.requestPasswordReset('runner@gmail.com', T0 + 2 * HOUR);
    const resetCode = second.mailer.sent.at(-1)!.code!;
    const third = boot(first.avatars);
    const input = { email: 'runner@gmail.com', code: resetCode, password: 'mat-khau-moi-1', passwordConfirm: 'mat-khau-moi-1' };
    expect(await third.accounts.resetPassword(input, T0 + 2 * HOUR + 1000)).toMatchObject({ ok: true });
    expect(await third.accounts.authenticate(login.token, T0 + 2 * HOUR + 1000)).toMatchObject({ ok: false });
    expect(await third.accounts.login('runner@gmail.com', 'mat-khau-moi-1', T0 + 2 * HOUR + 1000)).toMatchObject({ ok: true });
    expect(await third.accounts.resetPassword(input, T0 + 2 * HOUR + 2000)).toMatchObject({ error: 'INVALID_CODE' });
  });

  it('the stored password is the hash, and tokens are stored hashed', async () => {
    const app = boot(new InMemoryAvatarStorage(), new OutboxMailer(), new ScryptPasswordHasher());
    await activated(app);
    const login = await app.accounts.login('runner@gmail.com', 'matkhau-dai', T0);
    if (!login.ok) throw new Error('login');
    const dump = JSON.stringify((await db.query('select * from accounts')).rows) + JSON.stringify((await db.query('select * from auth_sessions')).rows);
    expect(dump).not.toContain('matkhau-dai');
    expect(dump).not.toContain(login.token);
  });
});

describe('database: sessions, links and the spectator view survive a restart', () => {
  it('a Runner\'s session, samples (in order) and link keep working after restart', async () => {
    const a = boot();
    const reg = await activated(a);
    const id = reg.profile.id;
    const started = await a.sessions.start(id, startBody, T0);
    if (!started.ok) throw new Error(started.message);
    await a.sessions.update(id, started.session.id, {
      samples: [{ time: T0 + 1000, progressMeters: 10.5 }, { time: T0 + 2000, progressMeters: 25 }],
      match: { status: 'ON_ROUTE', confidence: { value: 0.9, level: 'HIGH' } },
      lastFix: { lat: 21, lon: 105, time: T0 + 2000 },
      gpsLostSinceMs: T0 + 1500,
    }, T0 + 2000);
    await a.sessions.update(id, started.session.id, { samples: [{ time: T0 + 3000, progressMeters: 40 }] }, T0 + 3000);
    await a.sessions.confirmCheckpoint(id, started.session.id, 'c1', {}, T0 + 3500);
    const link = await a.links.createLink(id, { kind: 'ALL_SESSIONS' }, T0);
    if (!link.ok) throw new Error('link');

    const b = boot(); // restart
    const r = await b.spectator.snapshotForToken(link.token, T0 + 4000);
    expect(r).toMatchObject({ ok: true, snapshot: { runnerName: 'Hùng', raceName: 'Giải thử', status: 'LIVE', asOf: T0 + 3000 } });
    if (!r.ok) return;
    expect(r.snapshot.samples).toEqual([
      { time: T0 + 1000, progressMeters: 10.5 },
      { time: T0 + 2000, progressMeters: 25 },
      { time: T0 + 3000, progressMeters: 40 },
    ]);
    // The second update sent no match/fix/gpsLost: they are cleared, as for the in-memory version.
    expect(r.snapshot.match).toBeUndefined();
    expect(r.snapshot.lastFix).toBeUndefined();
    expect(r.snapshot.gpsLostSinceMs).toBeUndefined();
    expect(r.snapshot.route.points).toHaveLength(2);
    expect(r.snapshot.checkpoints[0]?.name).toBe('Nước');
    // A confirmation (CONFIRMED) is saved with the checkpoint and survives the restart.
    expect(r.snapshot.checkpoints[0]).toMatchObject({ id: 'c1', confirmed: true, confirmedAt: T0 + 3500 });
    // Epoch milliseconds stay exact numbers.
    expect(r.snapshot.startedAt).toBe(T0);
    expect(JSON.stringify(r.snapshot)).not.toContain('runner@gmail.com');
  });

  it('refuses backwards progress against stored samples, and ending is persisted', async () => {
    const a = boot();
    const reg = await activated(a);
    const s = await a.sessions.start(reg.profile.id, startBody, T0);
    if (!s.ok) throw new Error('start');
    await a.sessions.update(reg.profile.id, s.session.id, { samples: [{ time: T0 + 1000, progressMeters: 50 }] }, T0 + 1000);
    const b = boot();
    expect(await b.sessions.update(reg.profile.id, s.session.id, { samples: [{ time: T0 + 2000, progressMeters: 40 }] }, T0 + 2000)).toMatchObject({ ok: false });
    await b.sessions.end(reg.profile.id, s.session.id, T0 + HOUR);
    const c = boot();
    expect(await c.sessions.listForRunner(reg.profile.id)).toMatchObject([{ status: 'ENDED', endedAt: T0 + HOUR }]);
    expect(await c.sessions.start(reg.profile.id, startBody, T0 + 2 * HOUR)).toMatchObject({ ok: true });
  });

  it('times with a fraction of a millisecond (as iOS sends them) are stored as whole milliseconds', async () => {
    const a = boot();
    const reg = await activated(a);
    const s = await a.sessions.start(reg.profile.id, startBody, T0);
    if (!s.ok) throw new Error('start');
    const r = await a.sessions.update(reg.profile.id, s.session.id, {
      samples: [{ time: T0 + 1000.2224, progressMeters: 10 }],
      lastFix: { lat: 21, lon: 105, time: T0 + 1000.2224 },
      gpsLostSinceMs: T0 + 1000.2224,
    }, T0 + 2000);
    expect(r).toMatchObject({ ok: true });
    const stored = await boot().sessions.getRecord(s.session.id);
    expect(stored).toMatchObject({ gpsLostSinceMs: T0 + 1000, lastFix: { time: T0 + 1000 }, samples: [{ time: T0 + 1000 }] });
  });

  it('a revoked link stays revoked after restart', async () => {
    const a = boot();
    const reg = await activated(a);
    await a.sessions.start(reg.profile.id, startBody, T0);
    const link = await a.links.createLink(reg.profile.id, { kind: 'ALL_SESSIONS' }, T0);
    if (!link.ok) throw new Error('link');
    await a.links.revokeLink(reg.profile.id, link.link.id, T0 + 10);
    const b = boot();
    expect(await b.spectator.snapshotForToken(link.token, T0 + 20)).toMatchObject({ ok: false });
    expect(await b.links.listLinks(reg.profile.id)).toMatchObject([{ status: 'REVOKED', revokedAt: T0 + 10 }]);
  });
});

describe('database: races (FR-063, migration 002)', () => {
  it('a race, its link and the run it became survive a restart; a mistyped race id finds nothing', async () => {
    const a = boot();
    const reg = await activated(a);
    const id = reg.profile.id;
    const gun = T0 + 48 * HOUR;
    const created = await a.races.create(id, { name: 'Giải thử', scheduledStartAt: gun, route: startBody.route, checkpoints: startBody.checkpoints }, T0);
    if (!created.ok) throw new Error(created.message);
    const link = await a.links.createLink(id, { kind: 'RACE', raceId: created.race.id }, T0);
    if (!link.ok) throw new Error(link.message);

    const b = boot(); // restart
    expect(await b.spectator.snapshotForToken(link.token, T0 + 1)).toMatchObject({ ok: true, snapshot: { status: 'SCHEDULED', scheduledStartAt: gun } });
    expect(await b.races.list(id)).toMatchObject([{ status: 'SHARED', scheduledStartAt: gun }]);
    expect(await b.races.get(id, 'not-a-uuid')).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    const runId = randomUUID();
    expect(await b.races.start(id, created.race.id, { sessionId: runId, startedAt: gun + 30_000, startedBy: 'AUTO_GPS' }, gun + 40_000)).toMatchObject({ ok: true });

    const c = boot();
    expect(await c.spectator.snapshotForToken(link.token, gun + 50_000)).toMatchObject({
      ok: true,
      snapshot: { status: 'LIVE', startedAt: gun + 30_000, startSource: 'GPS', scheduledStartAt: gun },
    });
    // Retry after restart: same run, nothing doubled.
    expect(await c.races.start(id, created.race.id, { sessionId: runId, startedAt: gun + 30_000, startedBy: 'AUTO_GPS' }, gun + 60_000)).toMatchObject({ ok: true });
    expect(await count('run_sessions')).toBe(1);

    await c.sessions.end(id, runId, gun + HOUR);
    expect(await c.races.delete(id, created.race.id, gun + HOUR + 1)).toMatchObject({ ok: true });
    expect(await count('races')).toBe(0);
    // Deleting a race deletes its run (and samples) and its links, as the owner decided.
    expect(await count('run_sessions')).toBe(0);
    expect(await count('session_samples')).toBe(0);
    expect(await count('share_links')).toBe(0);
    expect(await c.spectator.snapshotForToken(link.token, gun + HOUR + 2)).toMatchObject({ ok: false });
  });
});

describe('database: deleting an account (CLAUDE.md rule 8)', () => {
  it('removes every row of the Runner, leaves other Runners alone, and removes the avatar file', async () => {
    const mine = boot();
    const other = new AccountsService(new PgAccountRepository(db), fakeHasher, mine.avatars, mine.mailer, [], randomUUID, 'test-secret');
    const o = await activated({ accounts: other, mailer: mine.mailer }, 'other@gmail.com', 'Lan');
    const reg = await activated(mine);
    await mine.accounts.login('runner@gmail.com', 'matkhau-dai', T0);
    await mine.accounts.setAvatar(reg.profile.id, PNG, T0);
    const s = await mine.sessions.start(reg.profile.id, startBody, T0);
    if (!s.ok) throw new Error('start');
    await mine.sessions.update(reg.profile.id, s.session.id, { samples: [{ time: T0 + 1, progressMeters: 1 }] }, T0 + 1);
    await mine.links.createLink(reg.profile.id, { kind: 'ALL_SESSIONS' }, T0);
    await mine.accounts.requestPasswordReset('runner@gmail.com', T0 + 2 * HOUR);

    expect(await mine.accounts.deleteAccount(reg.profile.id, 'matkhau-dai', T0 + 5)).toEqual({ ok: true });
    for (const table of ['run_sessions', 'session_samples', 'share_links']) expect(await count(table)).toBe(0);
    expect((await db.query('select 1 from auth_sessions where account_id=$1', [reg.profile.id])).rows).toHaveLength(0);
    expect(await count('auth_sessions')).toBe(1); // the other Runner's
    expect((await db.query(`select 1 from email_otps where email='runner@gmail.com'`)).rows).toHaveLength(0);
    expect(await count('accounts')).toBe(1);
    expect(mine.avatars.files.size).toBe(0);
    expect(await other.getProfile(o.profile.id)).toMatchObject({ ok: true });
  });
});

describe('database: messages (FR-064/066, migration 003)', () => {
  it('scheduled and instant messages survive a restart; the race and account deletes cascade', async () => {
    const a = boot();
    const reg = await activated(a);
    const id = reg.profile.id;
    const gun = T0 + 48 * HOUR;
    const created = await a.races.create(id, { name: 'Giải thử', scheduledStartAt: gun, route: startBody.route, checkpoints: startBody.checkpoints }, T0);
    if (!created.ok) throw new Error(created.message);
    const raceId = created.race.id;
    const link = await a.links.createLink(id, { kind: 'RACE', raceId }, T0);
    if (!link.ok) throw new Error(link.message);
    const key = 'k'.repeat(40);
    const posted = await a.messages.postFromSpectator(link.token, key, { text: 'Cố lên', authorName: 'Mẹ', trigger: { kind: 'CHECKPOINT', checkpointId: 'c1' } }, T0 + 1);
    const pcm = Buffer.alloc(44 + 32_000);
    pcm.write('RIFF', 0); pcm.write('WAVE', 8); pcm.write('fmt ', 12); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22);
    pcm.writeUInt32LE(16_000, 24); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(32_000, 40);
    expect(await a.messages.postFromSpectator(link.token, key, { text: '', trigger: { kind: 'KM', meters: 50 }, audio: { wav: pcm.toString('base64') } }, T0 + 1)).toMatchObject({ ok: true, message: { audio: { durationMs: 1000 } } });
    expect(posted).toMatchObject({ ok: true });
    if (!posted.ok) return;
    expect(await a.messages.setHidden(id, 'not-a-uuid', { hidden: true }, T0 + 2)).toMatchObject({ ok: false, error: 'NOT_FOUND' });

    const b = boot();
    expect(await b.messages.listForRace(id, raceId)).toMatchObject({
      ok: true,
      messages: [{ text: 'Cố lên', authorName: 'Mẹ', trigger: { kind: 'CHECKPOINT', checkpointId: 'c1' }, hidden: false }, { text: '', audio: { durationMs: 1000 } }],
    });
    expect(await b.messages.editFromSpectator(link.token, key, posted.message.id, { text: 'Sửa', authorName: '' }, T0 + 3)).toMatchObject({ ok: true, message: { text: 'Sửa' } });
    const runId = randomUUID();
    await b.races.start(id, raceId, { sessionId: runId, startedAt: gun, startedBy: 'MANUAL' }, gun);
    await b.messages.postFromSpectator(link.token, key, { text: 'Tức thời' }, gun + 1000);

    const c = boot();
    const instant = await c.messages.instantForSession(id, runId, String(gun));
    expect(instant).toMatchObject({ ok: true, messages: [{ text: 'Tức thời', createdAt: gun + 1000 }] });
    const view = await c.messages.viewForSpectator(link.token, key, gun + 2000);
    expect(view.ok && view.view.mine.map((m) => m.text).sort()).toEqual(['', 'Sửa', 'Tức thời']);
    await c.sessions.end(id, runId, gun + HOUR);
    await c.races.delete(id, raceId, gun + 2 * HOUR);
    expect(await count('messages')).toBe(0);
    expect(voices.files.size).toBe(0); // the row was gone by cascade, the file went by folder
  });
});

describe('database: training calendar (migration 006)', () => {
  it('stores, edits, lists by range, survives a restart; deleting the account deletes the plan', async () => {
    const a = boot();
    const reg = await activated(a);
    const id = reg.profile.id;
    const easy = await a.training.create(id, { date: '2026-12-15', type: 'EASY', distanceMeters: 8000, targetPaceSecondsPerKm: 390, notes: 'Công viên' }, T0);
    const iv = await a.training.create(id, { date: '2026-12-17', type: 'INTERVAL', intervals: { reps: 6, repMeters: 800, repPaceSecondsPerKm: 240, restSeconds: 90 } }, T0 + 1);
    if (!easy.ok || !iv.ok) throw new Error('create');
    expect(await a.training.update(id, easy.workout.id, { status: 'DONE', notes: null }, T0 + 2)).toMatchObject({ ok: true });
    expect(await a.training.update(id, 'not-a-uuid', { status: 'DONE' }, T0 + 2)).toMatchObject({ ok: false, error: 'NOT_FOUND' });

    const b = boot(); // restart
    const week = await b.training.list(id, '2026-12-14', '2026-12-20');
    expect(week.ok && week.workouts).toEqual([
      { id: easy.workout.id, date: '2026-12-15', type: 'EASY', distanceMeters: 8000, targetPaceSecondsPerKm: 390, status: 'DONE', createdAt: T0, updatedAt: T0 + 2 },
      { id: iv.workout.id, date: '2026-12-17', type: 'INTERVAL', status: 'PLANNED', intervals: { reps: 6, repMeters: 800, repPaceSecondsPerKm: 240, restSeconds: 90 }, createdAt: T0 + 1, updatedAt: T0 + 1 },
    ]);
    const outside = await b.training.list(id, '2026-12-18', '2026-12-31');
    expect(outside.ok && outside.workouts).toEqual([]);

    const del = await b.accounts.deleteAccount(id, 'matkhau-dai', T0 + 3);
    expect(del).toMatchObject({ ok: true });
    expect(await count('training_workouts')).toBe(0);
  });
});

describe('database: coach groups (migration 007)', () => {
  it('group, join, plan, status; leaving and deleting accounts clean up', async () => {
    const a = boot();
    const coach = (await activated(a, 'hlv@gmail.com', 'Thầy Long')).profile.id;
    const runner = (await activated(a, 'hv@gmail.com', 'Lan')).profile.id;
    const g = await a.coaching.createGroup(coach, { name: 'CLB Thủ Đức' }, T0);
    if (!g.ok) throw new Error(g.message);
    expect(g.group.inviteCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    const joined = await a.coaching.join(runner, { code: g.group.inviteCode.toLowerCase() }, T0);
    expect(joined).toMatchObject({ ok: true, group: { name: 'CLB Thủ Đức', coachName: 'Thầy Long' } });
    const plan = await a.coaching.assignPlan(coach, g.group.id, { days: [
      { date: '2027-01-12', title: 'Interval', detail: 'KĐ 2 km, 6×1 km @4:40, TL 2 km', plannedKm: 10 },
      { date: '2027-01-13', title: 'Nhẹ', detail: '5 km', plannedKm: 5.5 },
    ] }, T0);
    if (!plan.ok) throw new Error(plan.message);
    const first = plan.assignments[0]!.id;
    expect(await a.coaching.updateMyStatus(runner, first, { status: 'DONE', feedback: 'Ổn' }, T0 + 5)).toEqual({ ok: true, status: 'DONE', feedback: 'Ổn' });

    const b = boot(); // restart
    const mine = await b.coaching.assignedTo(runner, '2027-01-01', '2027-01-31');
    expect(mine.map((w) => [w.title, w.plannedKm, w.status, w.feedback, w.group.coachName])).toEqual([
      ['Interval', 10, 'DONE', 'Ổn', 'Thầy Long'],
      ['Nhẹ', 5.5, 'PLANNED', undefined, 'Thầy Long'],
    ]);
    const detail = await b.coaching.groupDetail(coach, g.group.id, '2027-01-01', '2027-01-31');
    expect(detail.ok && detail.members.map((m) => m.displayName)).toEqual(['Lan']);
    expect(detail.ok && detail.assignments[0]!.targets).toEqual([{ runnerId: runner, status: 'DONE', feedback: 'Ổn', statusAt: T0 + 5 }]);
    expect(await b.coaching.groupDetail(runner, g.group.id, '2027-01-01', '2027-01-31')).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    // Coach notifications (migration 015): the reply and when it was sent survive a restart.
    expect(await b.coaching.coachFeedback(coach, String(T0), T0 + 6)).toMatchObject({
      ok: true, items: [{ assignmentId: first, groupName: 'CLB Thủ Đức', title: 'Interval', runnerName: 'Lan', feedback: 'Ổn', feedbackAt: T0 + 5 }],
    });
    expect(await b.coaching.coachFeedback(coach, String(T0 + 5), T0 + 6)).toMatchObject({ ok: true, items: [] });
    expect(await b.coaching.coachFeedback(runner, '0', T0 + 6)).toMatchObject({ ok: true, items: [] });

    expect(await b.coaching.leave(runner, g.group.id)).toEqual({ ok: true });
    expect(await count('assignment_targets')).toBe(0);
    expect(await b.accounts.deleteAccount(coach, 'matkhau-dai', T0 + 6)).toMatchObject({ ok: true });
    expect(await count('coach_groups')).toBe(0);
    expect(await count('coach_assignments')).toBe(0);
  });
});

describe('database: runs imported from a watch file (migration 008)', () => {
  it('keeps the run, its source and heart rate across a restart; deleting the account removes them', async () => {
    const a = boot();
    const runner = (await activated(a)).profile.id;
    const at = T0 - 24 * HOUR;
    const points = [0, 1, 2].map((i) => ({ time: at + i * 60_000, distanceMeters: i * 250, lat: 21 + i * 0.002, lon: 105, ele: 10, heartRate: 150 + i, cadence: 170 }));
    const r = await a.sessions.importRun(runner, { activity: { format: 'FIT', source: 'GARMIN', startedAt: at, timerSeconds: 120, distanceMeters: 500, distanceFromPositions: false, points } }, T0);
    if (!r.ok) throw new Error(r.message);

    const b = boot(); // restart
    const result = await b.sessions.getResult(runner, r.session.id);
    if (!result.ok) throw new Error(result.message);
    expect(result.session).toMatchObject({ source: 'FILE', startedBy: 'IMPORT', status: 'ENDED', imported: { source: 'GARMIN', distanceMeters: 500, timerSeconds: 120 } });
    expect(result.samples.map((s) => s.progressMeters)).toEqual([0, 250, 500]);
    expect(result.metrics).toEqual(points.map((p) => ({ time: p.time, heartRate: p.heartRate, cadence: 170 })));
    expect(await b.sessions.importRun(runner, { activity: { format: 'FIT', source: 'GARMIN', startedAt: at, distanceMeters: 500, distanceFromPositions: false, points } }, T0)).toMatchObject({ ok: false, error: 'DUPLICATE' });
    await expect(db.query(`update run_sessions set source='WATCH'`)).rejects.toThrow();

    expect(await b.accounts.deleteAccount(runner, 'matkhau-dai', T0 + 1)).toMatchObject({ ok: true });
    expect(await count('session_metrics')).toBe(0);
    expect(await count('run_sessions')).toBe(0);
  });
});

describe('database: free runs, no route (migration 016)', () => {
  it('keeps the GPS path in the samples and the moving time across a restart', async () => {
    const a = boot();
    const runner = (await activated(a)).profile.id;
    const id = randomUUID();
    expect(await a.sessions.startFree(runner, { id, startedAt: T0 }, T0)).toMatchObject({ ok: true });
    const samples = [0, 1, 2].map((i) => ({ time: T0 + i * 10_000, progressMeters: i * 30, lat: 21 + i * 0.00027, lon: 105.5 }));
    expect(await a.sessions.update(runner, id, { samples, moving: { seconds: 20, distanceMeters: 60 } }, T0 + 25_000)).toMatchObject({ ok: true });
    await a.sessions.end(runner, id, T0 + 30_000);

    const b = boot(); // restart
    const result = await b.sessions.getResult(runner, id);
    if (!result.ok) throw new Error(result.message);
    expect(result.session).toMatchObject({ source: 'GPS', status: 'ENDED', imported: { source: 'PHONE', distanceMeters: 60, timerSeconds: 20 } });
    expect(result.route.points).toEqual(samples.map((x) => ({ lat: x.lat, lon: x.lon })));
    expect(result.import!.routeDistances).toEqual([0, 30, 60]);
    // The path is stored once: the run's route column stays empty.
    const row = (await db.query<{ route: { points: unknown[] } }>('select route from run_sessions where id=$1', [id])).rows[0]!;
    expect(row.route.points).toEqual([]);
  });
});

describe('database: friends through a link (migrations 010, 012)', () => {
  it('keeps codes and friendships across a restart; deleting an account ends them', async () => {
    const a = boot();
    const an = (await activated(a, 'an@gmail.com', 'An')).profile.id;
    const binh = (await activated(a, 'binh@gmail.com', 'Bình')).profile.id;
    const code = await a.follows.myCode(binh, T0);
    if (!code.ok) throw new Error(code.message);
    expect(await a.follows.join(an, { code: code.code }, T0)).toMatchObject({ ok: true, relation: 'FRIEND' });
    expect(await count('follows')).toBe(2);

    const b = boot(); // restart
    expect(await b.follows.myCode(binh, T0 + 1)).toEqual({ ok: true, code: code.code, expiresAt: T0 + 7 * 24 * HOUR });
    expect(await b.follows.canView(an, binh)).toBe(true);
    expect(await b.follows.canView(binh, an)).toBe(true);
    expect(await b.follows.profile(an, binh)).toMatchObject({ ok: true, person: { displayName: 'Bình', friendCount: 1 } });
    expect(await b.follows.canView(an, 'not-a-uuid')).toBe(false);
    await expect(db.query('insert into follows (follower_id, followee_id, status, created_at) values ($1, $1, $2, 1)', [an, 'ACCEPTED'])).rejects.toThrow();

    expect(await b.follows.removeFriend(binh, an)).toEqual({ ok: true });
    expect(await count('follows')).toBe(0);
    expect(await b.follows.join(an, { code: code.code }, T0 + 2)).toMatchObject({ ok: true });
    expect(await b.accounts.deleteAccount(binh, 'matkhau-dai', T0 + 3)).toMatchObject({ ok: true });
    expect(await count('follows')).toBe(0);
    expect(await count('profile_codes')).toBe(0);
  });

  it('migration 012 drops requests and turns accepted follows into friendships both ways', async () => {
    const a = boot();
    const an = (await activated(a, 'an@gmail.com', 'An')).profile.id;
    const binh = (await activated(a, 'binh@gmail.com', 'Bình')).profile.id;
    const chi = (await activated(a, 'chi@gmail.com', 'Chi')).profile.id;
    await db.query(`insert into follows (follower_id, followee_id, status, created_at, accepted_at) values ($1, $2, 'ACCEPTED', 1, 2), ($3, $2, 'PENDING', 3, null)`, [an, binh, chi]);
    await db.query(`insert into profile_codes (account_id, code) values ($1, 'OLDC2222')`, [binh]);
    const { readFile } = await import('node:fs/promises');
    const { MIGRATIONS_DIR } = await import('./migrate.js');
    await db.query(await readFile(`${MIGRATIONS_DIR}012_friends.sql`, 'utf8'));
    expect(await a.follows.canView(binh, an)).toBe(true);
    expect(await a.follows.canView(an, binh)).toBe(true);
    expect(await a.follows.canView(chi, binh)).toBe(false);
    expect(await count('follows')).toBe(2);
    // A code from before 012 has no issue time: it no longer works, and its owner gets a new one.
    expect(await a.follows.previewCode(chi, 'OLDC2222', T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await a.follows.myCode(binh, T0)).toMatchObject({ ok: true, expiresAt: T0 + 7 * 24 * HOUR });
  });
});

describe('database: personal plan pasted by the Runner (migration 011)', () => {
  it('keeps the pasted days, km and status across a restart; replace and account delete clean up', async () => {
    const a = boot();
    const id = (await activated(a)).profile.id;
    const added = await a.planDays.add(id, { days: [
      { date: '2026-12-15', title: 'Interval', detail: 'KĐ 2 km, 6×1 km @4:40', plannedKm: 10.5 },
      { date: '2026-12-16', title: 'Nghỉ', detail: '' },
    ] }, T0);
    if (!added.ok) throw new Error(added.message);
    expect(await a.planDays.update(id, added.days[0]!.id, { status: 'DONE' }, T0 + 1)).toMatchObject({ ok: true });
    expect(await a.planDays.update(id, 'not-a-uuid', { status: 'DONE' }, T0 + 1)).toMatchObject({ ok: false, error: 'NOT_FOUND' });

    const b = boot(); // restart
    expect(await b.planDays.list(id, '2026-12-14', '2026-12-20')).toEqual([
      { id: added.days[0]!.id, date: '2026-12-15', title: 'Interval', detail: 'KĐ 2 km, 6×1 km @4:40', plannedKm: 10.5, status: 'DONE', createdAt: T0, updatedAt: T0 + 1 },
      { id: added.days[1]!.id, date: '2026-12-16', title: 'Nghỉ', detail: '', status: 'PLANNED', createdAt: T0 + 1, updatedAt: T0 + 1 },
    ]);
    expect(await b.planDays.add(id, { days: [{ date: '2026-12-16', title: 'Tempo', detail: '' }], replace: true }, T0 + 2)).toMatchObject({ ok: true });
    expect((await b.planDays.list(id, '2026-12-16', '2026-12-16')).map((d) => d.title)).toEqual(['Tempo']);

    expect(await b.accounts.deleteAccount(id, 'matkhau-dai', T0 + 3)).toMatchObject({ ok: true });
    expect(await count('personal_plan_days')).toBe(0);
  });
});

describe('database: race kinds, signatures, a run replaced by a watch file (migration 014)', () => {
  it('keeps the kind and the signatures across a restart; the run keeps its id; deleting the account deletes all', async () => {
    const a = boot();
    const id = (await activated(a)).profile.id;
    const created = await a.races.create(
      id,
      { name: 'Giải thử', scheduledStartAt: T0 + 30 * HOUR, route: startBody.route, checkpoints: [], kind: 'EVENT', eventDistance: 'OTHER', eventMeters: 111, bib: 'A123' },
      T0,
    );
    if (!created.ok) throw new Error(created.message);
    const raceId = created.race.id;
    expect(created.race).toMatchObject({ kind: 'EVENT', eventDistance: 'OTHER', eventMeters: 111, bib: 'A123' });
    // A race keeps its registered distance; a training run has none.
    await expect(db.query('update races set event_distance=null where id=$1', [raceId])).rejects.toThrow();
    await expect(db.query("update races set kind='TRAINING' where id=$1", [raceId])).rejects.toThrow();

    const link = await a.links.createLink(id, { kind: 'RACE', raceId }, T0);
    if (!link.ok) throw new Error('link');
    const strokes = [[[0.1, 0.2], [0.3, 0.4]]];
    expect(await a.signatures.signFromSpectator(link.token, 'k'.repeat(40), { strokes }, T0 + 1)).toMatchObject({ ok: true });
    expect(await a.signatures.signFromSpectator(link.token, 'j'.repeat(40), { strokes: [[[0.5, 0.5]]] }, T0 + 2)).toMatchObject({ ok: true });
    // A typed wish is kept in the same column (17/12/2026), read back after a restart.
    expect(await a.signatures.signFromSpectator(link.token, 'w'.repeat(40), { text: 'Cố lên!', font: 'HAND' }, T0 + 2)).toMatchObject({ ok: true });

    const b = boot(); // restart
    expect((await b.races.get(id, raceId)).ok && (await b.races.get(id, raceId))).toMatchObject({ race: { kind: 'EVENT', bib: 'A123' } });
    const listed = await b.signatures.listForRace(id, raceId);
    if (!listed.ok) throw new Error(listed.message);
    expect(listed.signatures.map((s) => s.strokes)).toEqual([strokes, [[[0.5, 0.5]]], []]);
    expect(listed.signatures[2]).toMatchObject({ text: 'Cố lên!', font: 'HAND' });
    await b.signatures.setHidden(id, listed.signatures[2]!.id, { hidden: true }, T0 + 3);
    await b.signatures.reorder(id, raceId, { ids: [listed.signatures[1]!.id, listed.signatures[0]!.id, listed.signatures[2]!.id] });
    await b.signatures.setHidden(id, listed.signatures[1]!.id, { hidden: true }, T0 + 3);
    expect(await b.signatures.forAward(raceId)).toEqual([{ strokes }]);

    // The run: started on the phone, the app lost GPS (reached 60 m of 111 m), then replaced by the watch's file.
    const start = T0 + 30 * HOUR;
    const sessionId = '5b0c6a9e-2f53-4f0e-9d8b-6a1e1b0f4c21';
    expect(await b.races.start(id, raceId, { sessionId, startedAt: start, startedBy: 'AUTO_GPS' }, start)).toMatchObject({ ok: true });
    await b.sessions.update(id, sessionId, { samples: [{ time: start + 30_000, progressMeters: 60 }] }, start + 30_000);
    await b.sessions.end(id, sessionId, start + 60_000);
    const raceRecord = await b.races.getRecord(raceId);
    expect(await awardFor((await b.sessions.getRecord(sessionId))!, raceRecord, (r) => b.signatures.forAward(r))).toEqual({ eligible: false, reason: 'INCOMPLETE' });

    const points = Array.from({ length: 12 }, (_, i) => ({ time: start + 20_000 + i * 6_000, distanceMeters: i * 10.1, lat: 21 + i * 0.0000909, lon: 105, heartRate: 150 }));
    const activity = { format: 'FIT', source: 'GARMIN', startedAt: start + 20_000, distanceMeters: 111, distanceFromPositions: false, points };
    const replaced = await b.sessions.replaceWithFile(id, sessionId, { activity }, start + HOUR);
    expect(replaced).toMatchObject({ ok: true, session: { id: sessionId, source: 'FILE', raceId } });
    expect(await count('session_samples')).toBe(12);
    expect(await count('session_metrics')).toBe(12);
    const c = boot(); // restart
    const run = (await c.sessions.getRecord(sessionId))!;
    expect(run).toMatchObject({ source: 'FILE', startedBy: 'IMPORT', import: { source: 'GARMIN', distanceMeters: 111 } });
    expect(run.checkpoints).toEqual([]);
    expect(await awardFor(run, raceRecord, (r) => c.signatures.forAward(r))).toMatchObject({
      eligible: true,
      race: { name: 'Giải thử', eventDistance: 'OTHER', eventMeters: 111, bib: 'A123' },
      signatures: [strokes],
    });
    expect(await c.sessions.replaceWithFile(id, sessionId, { activity }, start + HOUR)).toMatchObject({ ok: false, error: 'NOT_APP_RUN' });

    expect(await c.accounts.deleteAccount(id, 'matkhau-dai', start + 2 * HOUR)).toMatchObject({ ok: true });
    expect(await count('signatures')).toBe(0);
    expect(await count('races')).toBe(0);
  });
});
