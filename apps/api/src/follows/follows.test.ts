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

const DAY = 24 * HOUR;

async function codeOf(id: string, now = T0) {
  const r = await follows.myCode(id, now);
  if (!r.ok) throw new Error(r.message);
  return r.code;
}

async function befriend(a: string, b: string, now = T0) {
  const r = await follows.join(a, { code: await codeOf(b, now) }, now);
  if (!r.ok) throw new Error(r.message);
}

describe('friends: join through a link, both ways at once (owner decision 14/12/2026)', () => {
  it('keeps one code while it works, makes a new one after 7 days or on renew', async () => {
    const code = await codeOf('B');
    expect(await follows.myCode('B', T0 + DAY)).toEqual({ ok: true, code, expiresAt: T0 + 7 * DAY });
    expect(await follows.previewCode('A', 'aaaa-2222', T0 + DAY)).toMatchObject({ ok: true, person: { id: 'B', displayName: 'Bình', hasAvatar: false }, relation: 'NONE' });
    // Expired: refused, and the owner gets a new one.
    expect(await follows.previewCode('A', code, T0 + 7 * DAY)).toMatchObject({ ok: false, error: 'NOT_FOUND', message: 'Link kết bạn không đúng hoặc đã hết hạn.' });
    expect(await follows.join('A', { code }, T0 + 7 * DAY)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await follows.myCode('B', T0 + 7 * DAY)).toMatchObject({ code: 'BBBB3333', expiresAt: T0 + 14 * DAY });
    const renewed = await follows.renewCode('B', T0 + 8 * DAY);
    expect(renewed).toMatchObject({ ok: true, code: 'CCCC4444' });
    expect(await follows.previewCode('A', 'BBBB3333', T0 + 8 * DAY)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
  });

  it('makes both friends at once: each sees the other, nothing for anyone else', async () => {
    const code = await codeOf('B');
    expect(await follows.canView('A', 'B')).toBe(false);
    expect(await follows.profile('A', 'B')).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await follows.join('A', { code }, T0)).toMatchObject({ ok: true, person: { id: 'B' }, relation: 'FRIEND' });
    expect(await follows.join('A', { code }, T0 + 1)).toMatchObject({ ok: true, relation: 'FRIEND' });
    expect(await follows.canView('A', 'B')).toBe(true);
    expect(await follows.canView('B', 'A')).toBe(true);
    expect(await follows.canView('C', 'B')).toBe(false);
    expect(await follows.previewCode('A', code, T0)).toMatchObject({ relation: 'FRIEND' });
    expect(await follows.profile('A', 'B')).toMatchObject({ ok: true, person: { displayName: 'Bình', hasCover: true, coverUpdatedAt: T0, friendCount: 1 } });
    const listA = await follows.friends('A');
    expect(listA).toEqual({ ok: true, friends: [{ id: 'B', displayName: 'Bình', hasAvatar: false, since: T0 }] });
    expect(await follows.friends('B')).toMatchObject({ friends: [{ id: 'A', displayName: 'An' }] });
    expect(JSON.stringify(listA)).not.toContain('@');
  });

  it('renewing the link keeps friends; removing a friend ends access both ways', async () => {
    await befriend('A', 'B');
    await follows.renewCode('B', T0 + 1);
    expect(await follows.canView('A', 'B')).toBe(true);
    expect(await follows.removeFriend('B', 'A')).toEqual({ ok: true });
    expect(await follows.canView('A', 'B')).toBe(false);
    expect(await follows.canView('B', 'A')).toBe(false);
    expect(await follows.friends('A')).toEqual({ ok: true, friends: [] });
    expect(await follows.removeFriend('A', 'B')).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await follows.removeFriend('A', 'A')).toMatchObject({ ok: false, error: 'NOT_FOUND' });
  });

  it('a one-way row left from the old follows does not count as a friendship', async () => {
    await repo.saveFriendship('A', 'B', T0);
    await repo.removeFriendship('A', 'B');
    // Simulate an old accepted follow A -> B only.
    (repo as unknown as { follows: unknown[] }).follows.push({ followerId: 'A', followeeId: 'B', status: 'ACCEPTED', createdAt: T0, acceptedAt: T0 });
    expect(await follows.canView('A', 'B')).toBe(false);
    expect(await follows.friends('A')).toEqual({ ok: true, friends: [] });
  });

  it('refuses one\'s own link and limits wrong codes', async () => {
    const own = await codeOf('A');
    expect(await follows.previewCode('A', own, T0)).toMatchObject({ ok: true, relation: 'SELF' });
    expect(await follows.join('A', { code: own }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    for (let i = 0; i < 20; i++) expect(await follows.previewCode('C', 'ZZZZ9999', T0 + i)).toMatchObject({ error: 'NOT_FOUND' });
    expect(await follows.previewCode('C', own, T0 + 30)).toMatchObject({ ok: false, error: 'TOO_MANY_TRIES' });
    expect(await follows.previewCode('C', own, T0 + 2 * HOUR)).toMatchObject({ ok: true });
  });

  it('caps the number of friends', async () => {
    const small = new FollowsService(repo, async (id) => people[id] ?? { displayName: id, hasAvatar: false, hasCover: false }, { record: async () => {}, since: async () => [] }, { maxFriends: 1 }, () => codes.shift()!);
    const b = (await small.myCode('B', T0)) as { code: string };
    expect(await small.join('A', { code: b.code }, T0)).toMatchObject({ ok: true });
    expect(await small.join('C', { code: b.code }, T0)).toMatchObject({ ok: false, error: 'LIMIT' });
  });

  it('deleting an account ends its friendships and its code', async () => {
    await befriend('A', 'B');
    await befriend('C', 'B');
    const b = await codeOf('B');
    await follows.deleteAllOf('B');
    expect(await follows.friends('A')).toEqual({ ok: true, friends: [] });
    expect(await follows.friends('C')).toEqual({ ok: true, friends: [] });
    expect(await follows.previewCode('A', b, T0)).toMatchObject({ error: 'NOT_FOUND' });
  });
});

describe('friends: the feed', () => {
  const run = (id: string, startedAt: number, status: 'LIVE' | 'ENDED' = 'ENDED') => ({ id, startedAt, status });
  const runs: Record<string, ReturnType<typeof run>[]> = {
    A: [run('a1', T0 - 5 * HOUR)],
    B: [run('b1', T0 - 1 * HOUR), run('b2', T0 - 3 * HOUR), run('b3', T0, 'LIVE')],
    C: [run('c1', T0 - 2 * HOUR), run('c2', T0 - 4 * HOUR)],
  };
  const runsOf = async (id: string) => runs[id] ?? [];

  it('lists finished runs of friends only, newest first, page by page', async () => {
    await befriend('A', 'B');
    await befriend('A', 'C');
    const first = await follows.feed('A', { limit: '3' }, runsOf);
    expect(first.ok && first.items.map((i) => [i.person.displayName, i.session.id])).toEqual([['Bình', 'b1'], ['Chi', 'c1'], ['Bình', 'b2']]);
    expect(first).toMatchObject({ next: T0 - 3 * HOUR });
    const second = await follows.feed('A', { before: String(T0 - 3 * HOUR), limit: '3' }, runsOf);
    expect(second.ok && second.items.map((i) => i.session.id)).toEqual(['c2']);
    expect(second.ok && 'next' in second).toBe(false);
    // B is friends with A only: sees A's run, not C's.
    const b = await follows.feed('B', {}, runsOf);
    expect(b.ok && b.items.map((i) => i.session.id)).toEqual(['a1']);
    expect(JSON.stringify(b)).not.toContain('@');
  });

  it('is empty without friends and refuses bad paging', async () => {
    expect(await follows.feed('C', {}, runsOf)).toEqual({ ok: true, items: [] });
    expect(await follows.feed('A', { limit: '0' }, runsOf)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await follows.feed('A', { limit: '31' }, runsOf)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await follows.feed('A', { before: 'abc' }, runsOf)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
  });
});

describe('friends: a friend\'s run', () => {
  it('is readable only by friends, only when finished, never with heart rate', async () => {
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
    await befriend('A', 'B');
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
