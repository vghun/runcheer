import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryRaceRepository } from '../races/in-memory.js';
import { RacesService } from '../races/races.service.js';
import { InMemorySessionRepository, SessionsService } from '../sessions/index.js';
import { InMemoryShareLinkRepository, ShareLinksService } from '../share-links/index.js';
import { FollowsService } from './follows.service.js';
import { InMemoryFollowsRepository } from './in-memory.js';
import { personRun } from './person-run.js';
import type { PersonInfo } from './types.js';

const T0 = 1_800_000_000_000;
const HOUR = 3_600_000;
const people: Record<string, PersonInfo> = {
  A: { displayName: 'An', hasAvatar: true, hasCover: false },
  B: { displayName: 'Bình', hasAvatar: false, hasCover: true, coverUpdatedAt: T0 },
  C: { displayName: 'Chi', hasAvatar: false, hasCover: false },
};

let repo: InMemoryFollowsRepository;
let follows: FollowsService;
let tries: Record<string, number[]>;
let codes: string[];

beforeEach(() => {
  repo = new InMemoryFollowsRepository();
  tries = {};
  codes = ['AAAA2222', 'BBBB3333', 'CCCC4444', 'DDDD5555', 'EEEE6666'];
  follows = new FollowsService(
    repo,
    async (id) => people[id],
    { record: async (k, at) => void (tries[k] ??= []).push(at), since: async (k, since) => (tries[k] ?? []).filter((t) => t >= since) },
    {},
    () => codes.shift()!,
  );
});

async function codeOf(id: string) {
  const r = await follows.myCode(id);
  if (!r.ok) throw new Error(r.message);
  return r.code;
}

describe('follows: ask with a profile code, the other accepts (owner decision 14/12/2026)', () => {
  it('gives each Runner one code, made on first use; renewing it ends the old one', async () => {
    const code = await codeOf('B');
    expect(await codeOf('B')).toBe(code);
    const renewed = await follows.renewCode('B');
    expect(renewed).toMatchObject({ ok: true, code: 'BBBB3333' });
    expect(await follows.previewCode('A', code, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await follows.previewCode('A', 'bbbb-3333', T0)).toMatchObject({ ok: true, person: { id: 'B', displayName: 'Bình', hasAvatar: false }, relation: 'NONE' });
  });

  it('shows nothing until the request is accepted, everything after, nothing once removed', async () => {
    const code = await codeOf('B');
    expect(await follows.request('A', { code }, T0)).toMatchObject({ ok: true, relation: 'PENDING' });
    expect(await follows.request('A', { code }, T0 + 1)).toMatchObject({ ok: true, relation: 'PENDING' });
    expect(await follows.canView('A', 'B')).toBe(false);
    expect(await follows.profile('A', 'B')).toMatchObject({ ok: false, error: 'NOT_FOUND' });

    const listB = await follows.list('B');
    expect(listB).toMatchObject({ ok: true, requests: [{ id: 'A', displayName: 'An' }], followers: [], following: [] });
    expect(JSON.stringify(listB)).not.toContain('@');

    expect(await follows.accept('B', 'A', T0 + 2)).toMatchObject({ ok: true, follower: { id: 'A' } });
    expect(await follows.canView('A', 'B')).toBe(true);
    expect(await follows.profile('A', 'B')).toMatchObject({ ok: true, person: { displayName: 'Bình', hasCover: true, coverUpdatedAt: T0, followerCount: 1, followingCount: 0 } });
    // One way: B does not see A because A follows B.
    expect(await follows.canView('B', 'A')).toBe(false);
    expect(await follows.request('A', { code }, T0 + 3)).toMatchObject({ relation: 'ACCEPTED' });

    expect(await follows.removeFollower('B', 'A')).toEqual({ ok: true });
    expect(await follows.canView('A', 'B')).toBe(false);
    expect(await follows.list('A')).toMatchObject({ following: [] });
  });

  it('lets the follower cancel or unfollow; declining a request removes it', async () => {
    const code = await codeOf('B');
    await follows.request('A', { code }, T0);
    expect(await follows.unfollow('A', 'B')).toEqual({ ok: true });
    expect(await follows.list('B')).toMatchObject({ requests: [] });
    await follows.request('C', { code }, T0);
    expect(await follows.removeFollower('B', 'C')).toEqual({ ok: true });
    expect(await follows.accept('B', 'C', T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await follows.unfollow('A', 'B')).toMatchObject({ ok: false, error: 'NOT_FOUND' });
  });

  it('refuses following oneself and limits wrong codes', async () => {
    const own = await codeOf('A');
    expect(await follows.previewCode('A', own, T0)).toMatchObject({ ok: true, relation: 'SELF' });
    expect(await follows.request('A', { code: own }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    for (let i = 0; i < 20; i++) expect(await follows.previewCode('C', 'ZZZZ9999', T0 + i)).toMatchObject({ error: 'NOT_FOUND' });
    expect(await follows.previewCode('C', own, T0 + 30)).toMatchObject({ ok: false, error: 'TOO_MANY_TRIES' });
    expect(await follows.previewCode('C', own, T0 + 2 * HOUR)).toMatchObject({ ok: true });
  });

  it('caps pending requests per person', async () => {
    const small = new FollowsService(repo, async (id) => people[id] ?? { displayName: id, hasAvatar: false, hasCover: false }, { record: async () => {}, since: async () => [] }, { maxPendingRequests: 1 }, () => codes.shift()!);
    const code = (await small.myCode('B')) as { code: string };
    expect(await small.request('A', { code: code.code }, T0)).toMatchObject({ ok: true });
    expect(await small.request('C', { code: code.code }, T0)).toMatchObject({ ok: false, error: 'LIMIT' });
  });

  it('deleting an account ends follows both ways and its code', async () => {
    const b = await codeOf('B');
    const c = await codeOf('C');
    await follows.request('A', { code: b }, T0);
    await follows.accept('B', 'A', T0);
    await follows.request('B', { code: c }, T0);
    await follows.deleteAllOf('B');
    expect(await follows.list('A')).toMatchObject({ following: [] });
    expect(await follows.list('C')).toMatchObject({ requests: [] });
    expect(await follows.previewCode('A', b, T0)).toMatchObject({ error: 'NOT_FOUND' });
  });
});

describe('follows: a followed Runner\'s run', () => {
  it('is readable only after acceptance, only when finished, never with heart rate', async () => {
    let seq = 0;
    const sessions = new SessionsService(new InMemorySessionRepository(), () => `s${++seq}`);
    const raceRepo = new InMemoryRaceRepository();
    const links = new ShareLinksService(new InMemoryShareLinkRepository(), sessions, () => `l${++seq}`, {}, { getRaceOwner: async (id) => (await raceRepo.findById(id))?.runnerId });
    const races = new RacesService(raceRepo, sessions, links, () => `r${++seq}`);
    const at = T0 - 24 * HOUR;
    const points = Array.from({ length: 5 }, (_, i) => ({ time: at + i * 60_000, distanceMeters: i * 250, lat: 21 + i * 0.002, lon: 105, heartRate: 150 + i, cadence: 170 }));
    const imported = await sessions.importRun('B', { activity: { format: 'FIT', source: 'GARMIN', startedAt: at, timerSeconds: 240, distanceMeters: 1000, distanceFromPositions: false, points } }, T0);
    if (!imported.ok) throw new Error(imported.message);
    const id = imported.session.id;

    expect(await personRun(follows, sessions, races, 'A', 'B', id)).toBeUndefined();
    await follows.request('A', { code: await codeOf('B') }, T0);
    expect(await personRun(follows, sessions, races, 'A', 'B', id)).toBeUndefined();
    await follows.accept('B', 'A', T0);
    const run = await personRun(follows, sessions, races, 'A', 'B', id);
    expect(run).toMatchObject({ session: { id, source: 'FILE' }, import: { source: 'GARMIN' } });
    expect(run && 'metrics' in run).toBe(false);
    expect(JSON.stringify(run)).not.toMatch(/heartRate|cadence/);
    // Someone else's id with a run of B: nothing.
    expect(await personRun(follows, sessions, races, 'A', 'C', id)).toBeUndefined();

    const live = await sessions.start('B', { raceName: 'Đang chạy', route: { name: 'R', points: [{ lat: 21, lon: 105 }, { lat: 21.01, lon: 105 }], elevationSource: 'NONE' }, checkpoints: [] }, T0);
    if (!live.ok) throw new Error(live.message);
    expect(await personRun(follows, sessions, races, 'A', 'B', live.session.id)).toBeUndefined();
  });
});
