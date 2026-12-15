import { beforeEach, describe, expect, it } from 'vitest';
import { InMemorySessionRepository, SessionsService } from '../sessions/index.js';
import { InMemoryShareLinkRepository, ShareLinksService } from '../share-links/index.js';
import { SpectatorService } from '../spectator/spectator.service.js';
import { InMemoryRaceRepository } from './in-memory.js';
import { RacesService } from './races.service.js';

const HOUR = 3_600_000;
const T0 = 1_800_000_000_000;
const GUN = T0 + 48 * HOUR;
const route = {
  name: 'Tuyến thử',
  points: [{ lat: 21, lon: 105, ele: 10 }, { lat: 21.001, lon: 105, ele: 12 }, { lat: 21.002, lon: 105, ele: 15 }],
  elevationSource: 'GPX',
};
const checkpoints = [{ id: 'c1', name: 'Nước 1', type: 'WATER_STATION', distanceMeters: 100, lat: 21.0009, lon: 105, dataSource: 'ROUTE' }];
const body = { name: 'HCMC Marathon', scheduledStartAt: GUN, route, checkpoints };
const RUN_ID = '0b9f5f3c-1c1e-4f63-9a51-0f7a6d1c2b3e';
const RUN_ID_2 = '5a0d7c55-27c3-4f3c-8c88-2e0b1f6f9d11';

let sessions: SessionsService;
let links: ShareLinksService;
let races: RacesService;
let spectator: SpectatorService;
let seq = 0;

beforeEach(() => {
  seq = 0;
  const raceRepo = new InMemoryRaceRepository();
  sessions = new SessionsService(new InMemorySessionRepository(), () => `s${++seq}`);
  links = new ShareLinksService(new InMemoryShareLinkRepository(), sessions, () => `l${++seq}`, {}, {
    getRaceOwner: async (id) => (await raceRepo.findById(id))?.runnerId,
  });
  races = new RacesService(raceRepo, sessions, links, () => `r${++seq}`);
  spectator = new SpectatorService(links, sessions, async (id) => (id === 'runnerA' ? 'Hùng' : undefined), races);
});

async function createRace(runner = 'runnerA') {
  const r = await races.create(runner, body, T0);
  if (!r.ok) throw new Error(r.message);
  return r.race.id;
}

describe('FR-063 races', () => {
  it('creates a race planned ahead, with the route the phone will download', async () => {
    const id = await createRace();
    const r = await races.get('runnerA', id);
    expect(r).toMatchObject({ ok: true, race: { name: 'HCMC Marathon', scheduledStartAt: GUN, status: 'DRAFT' } });
    if (r.ok) expect(r.race.route.points).toHaveLength(3);
    expect(await races.get('runnerB', id)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
  });

  it('refuses a missing name, a bad time and a bad route', async () => {
    expect(await races.create('runnerA', { ...body, name: ' ' }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await races.create('runnerA', { ...body, scheduledStartAt: T0 - 25 * HOUR }, T0)).toMatchObject({ ok: false, message: 'Giờ xuất phát không hợp lệ.' });
    expect(await races.create('runnerA', { ...body, route: { ...route, points: [{ lat: 91, lon: 105 }, { lat: 21, lon: 105 }] } }, T0)).toMatchObject({
      ok: false,
      message: 'Điểm thứ 1 của tuyến có tọa độ không hợp lệ.',
    });
  });

  it('is SHARED once a live link exists, and the link shows the race before it starts (no progress)', async () => {
    const id = await createRace();
    const link = await links.createLink('runnerA', { kind: 'RACE', raceId: id }, T0);
    if (!link.ok) throw new Error(link.message);
    expect((await races.list('runnerA'))[0]).toMatchObject({ status: 'SHARED' });

    const view = await spectator.snapshotForToken(link.token, T0 + HOUR);
    expect(view).toMatchObject({ ok: true, snapshot: { status: 'SCHEDULED', scheduledStartAt: GUN, raceName: 'HCMC Marathon', runnerName: 'Hùng', samples: [] } });
    if (view.ok) {
      expect(view.snapshot.startedAt).toBeUndefined();
      expect(view.snapshot.lastFix).toBeUndefined();
    }
  });

  it('a link to a race of another Runner cannot be made', async () => {
    const id = await createRace();
    expect(await links.createLink('runnerB', { kind: 'RACE', raceId: id }, T0)).toMatchObject({ ok: false, reason: 'RACE_NOT_FOUND' });
  });

  it('starts from the phone with its own id and GPS start time; sending again is safe', async () => {
    const id = await createRace();
    const start = { sessionId: RUN_ID, startedAt: GUN + 30_000, startedBy: 'AUTO_GPS' };
    const first = await races.start('runnerA', id, start, GUN + 40_000);
    expect(first).toMatchObject({ ok: true, race: { status: 'LIVE', sessionId: RUN_ID, startedAt: GUN + 30_000, startedBy: 'AUTO_GPS' } });
    expect(await races.start('runnerA', id, start, GUN + 50_000)).toMatchObject({ ok: true, race: { sessionId: RUN_ID } });
    expect(await races.start('runnerA', id, { ...start, sessionId: RUN_ID_2 }, GUN + 60_000)).toMatchObject({ ok: false, error: 'STARTED' });

    // The run carries the race name, route and checkpoints, and is a normal session for updates.
    const run = await sessions.getRecord(RUN_ID);
    expect(run).toMatchObject({ raceId: id, raceName: 'HCMC Marathon', startedAt: GUN + 30_000, startedBy: 'AUTO_GPS' });
    expect(await sessions.update('runnerA', RUN_ID, { samples: [{ time: GUN + 45_000, progressMeters: 60 }] }, GUN + 45_000)).toMatchObject({ ok: true });
  });

  it('a start made offline can arrive hours later; a start time in the future or a day old is refused', async () => {
    const id = await createRace();
    expect(await races.start('runnerA', id, { sessionId: RUN_ID, startedAt: GUN + 5 * 60_000, startedBy: 'MANUAL' }, GUN)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await races.start('runnerA', id, { sessionId: RUN_ID, startedAt: GUN - 25 * HOUR, startedBy: 'MANUAL' }, GUN)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await races.start('runnerA', id, { sessionId: 'not-a-uuid', startedAt: GUN, startedBy: 'MANUAL' }, GUN)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await races.start('runnerA', id, { sessionId: RUN_ID, startedAt: GUN, startedBy: 'MANUAL' }, GUN + 3 * HOUR)).toMatchObject({ ok: true });
  });

  it('one live run per Runner still holds', async () => {
    await sessions.start('runnerA', { route, checkpoints }, T0);
    const id = await createRace();
    expect(await races.start('runnerA', id, { sessionId: RUN_ID, startedAt: GUN, startedBy: 'MANUAL' }, GUN)).toMatchObject({ ok: false, error: 'ALREADY_LIVE' });
  });

  it('the race link follows the run once started, with the start source and the scheduled time', async () => {
    const id = await createRace();
    const link = await links.createLink('runnerA', { kind: 'RACE', raceId: id }, T0);
    if (!link.ok) throw new Error(link.message);
    await races.start('runnerA', id, { sessionId: RUN_ID, startedAt: GUN + 30_000, startedBy: 'AUTO_GPS' }, GUN + 40_000);
    const view = await spectator.snapshotForToken(link.token, GUN + 41_000);
    expect(view).toMatchObject({ ok: true, snapshot: { status: 'LIVE', startedAt: GUN + 30_000, startSource: 'GPS', scheduledStartAt: GUN } });
    // The share-link rules accept the race's run for this RACE link.
    expect(await links.resolveForSession(link.token, RUN_ID, GUN + 41_000)).toMatchObject({ ok: true });
  });

  it('can be changed until it starts, not after', async () => {
    const id = await createRace();
    expect(await races.update('runnerA', id, { name: 'Đổi tên', scheduledStartAt: GUN + HOUR }, T0 + 1)).toMatchObject({ ok: true, race: { name: 'Đổi tên', scheduledStartAt: GUN + HOUR } });
    await races.start('runnerA', id, { sessionId: RUN_ID, startedAt: GUN, startedBy: 'MANUAL' }, GUN);
    expect(await races.update('runnerA', id, { name: 'Muộn' }, GUN + 1)).toMatchObject({ ok: false, error: 'STARTED' });
  });

  it('FR-067: a live race cannot be deleted; deleting removes its links and its run', async () => {
    const id = await createRace();
    const link = await links.createLink('runnerA', { kind: 'RACE', raceId: id }, T0);
    if (!link.ok) throw new Error(link.message);
    await races.start('runnerA', id, { sessionId: RUN_ID, startedAt: GUN, startedBy: 'MANUAL' }, GUN);
    expect(await races.delete('runnerA', id, GUN + 1)).toMatchObject({ ok: false, error: 'LIVE' });
    await sessions.end('runnerA', RUN_ID, GUN + HOUR);
    expect(await races.delete('runnerA', id, GUN + HOUR + 1)).toMatchObject({ ok: true });
    expect(await races.list('runnerA')).toEqual([]);
    expect(await spectator.snapshotForToken(link.token, GUN + HOUR + 2)).toMatchObject({ ok: false });
    expect(await sessions.getRecord(RUN_ID)).toBeUndefined();
    expect(await links.listLinks('runnerA')).toEqual([]);
  });

  it('a run can be deleted once ended, with the links made for it; a link can be deleted', async () => {
    const id = await createRace();
    await races.start('runnerA', id, { sessionId: RUN_ID, startedAt: GUN, startedBy: 'MANUAL' }, GUN);
    const runLink = await links.createLink('runnerA', { kind: 'SESSION', sessionId: RUN_ID }, GUN + 1);
    const all = await links.createLink('runnerA', { kind: 'ALL_SESSIONS' }, GUN + 1);
    if (!runLink.ok || !all.ok) throw new Error('link');
    expect(await sessions.deleteSession('runnerA', RUN_ID)).toMatchObject({ ok: false, error: 'LIVE' });
    expect(await sessions.deleteSession('runnerB', RUN_ID)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    await sessions.end('runnerA', RUN_ID, GUN + HOUR);
    expect(await sessions.deleteSession('runnerA', RUN_ID)).toMatchObject({ ok: true });
    await links.deleteLinksFor('runnerA', { sessionId: RUN_ID });
    expect((await links.listLinks('runnerA')).map((l) => l.id)).toEqual([all.link.id]);
    expect(await links.deleteLink('runnerB', all.link.id)).toMatchObject({ ok: false });
    expect(await links.deleteLink('runnerA', all.link.id)).toMatchObject({ ok: true });
    expect(await links.listLinks('runnerA')).toEqual([]);
    expect(await spectator.snapshotForToken(all.token, GUN + HOUR + 2)).toMatchObject({ ok: false });
  });
});

describe('race kinds: "Giải chạy" or a watched training run (owner 14/12/2026)', () => {
  it('stores a race with its registered distance and bib, a training run without', async () => {
    const event = await races.create('runnerA', { ...body, kind: 'EVENT', eventDistance: 'HALF', bib: ' 21-0042 ' }, T0);
    expect(event).toMatchObject({ ok: true, race: { kind: 'EVENT', eventDistance: 'HALF', bib: '21-0042' } });
    const training = await races.create('runnerA', { ...body, kind: 'TRAINING', eventDistance: '5K', bib: '1' }, T0);
    expect(training.ok && training.race).toMatchObject({ kind: 'TRAINING' });
    expect(training.ok && training.race.eventDistance).toBeUndefined();
    const list = await races.list('runnerA');
    expect(list.map((r) => r.kind)).toEqual(['EVENT', 'TRAINING']);
  });

  it('refuses a race without a distance, "Khác" without its meters, a long bib, an unknown kind', async () => {
    for (const extra of [
      { kind: 'EVENT' },
      { kind: 'EVENT', eventDistance: '15K' },
      { kind: 'EVENT', eventDistance: 'OTHER' },
      { kind: 'EVENT', eventDistance: 'OTHER', eventMeters: 50 },
      { kind: 'EVENT', eventDistance: '5K', bib: 'x'.repeat(21) },
      { kind: 'RACE' },
      { eventDistance: '5K' },
    ]) {
      expect(await races.create('runnerA', { ...body, ...extra }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    }
    expect(await races.create('runnerA', { ...body, kind: 'EVENT', eventDistance: 'OTHER', eventMeters: 15_000 }, T0)).toMatchObject({
      ok: true,
      race: { eventDistance: 'OTHER', eventMeters: 15_000 },
    });
  });

  it('an app built before kinds makes an unclassified race, given its kind once, even after the run', async () => {
    const id = await createRace();
    expect((await races.get('runnerA', id)).ok && (await races.get('runnerA', id))).not.toHaveProperty('race.kind');
    await races.start('runnerA', id, { sessionId: RUN_ID, startedAt: GUN, startedBy: 'MANUAL' }, GUN);
    await sessions.end('runnerA', RUN_ID, GUN + HOUR);
    expect(await races.update('runnerA', id, { name: 'Đổi tên', kind: 'TRAINING' }, GUN + 2 * HOUR)).toMatchObject({ ok: false, error: 'STARTED' });
    expect(await races.update('runnerA', id, { kind: 'EVENT', eventDistance: '10K', bib: '7' }, GUN + 2 * HOUR)).toMatchObject({
      ok: true,
      race: { kind: 'EVENT', eventDistance: '10K', bib: '7', status: 'FINISHED' },
    });
    expect(await races.update('runnerA', id, { kind: 'TRAINING' }, GUN + 3 * HOUR)).toMatchObject({ ok: false, error: 'STARTED' });
  });

  it('changes kind freely before the start', async () => {
    const r = await races.create('runnerA', { ...body, kind: 'EVENT', eventDistance: '5K', bib: '9' }, T0);
    if (!r.ok) throw new Error(r.message);
    const changed = await races.update('runnerA', r.race.id, { kind: 'TRAINING' }, T0 + 1);
    expect(changed.ok && changed.race).toMatchObject({ kind: 'TRAINING' });
    expect(changed.ok && changed.race.bib).toBeUndefined();
  });
});
