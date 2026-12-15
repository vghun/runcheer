import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryRaceRepository } from '../races/in-memory.js';
import { RacesService } from '../races/races.service.js';
import { InMemoryShareLinkRepository, ShareLinksService } from '../share-links/index.js';
import { SpectatorService } from '../spectator/spectator.service.js';
import { InMemorySessionRepository } from './in-memory.js';
import { SessionsService } from './sessions.service.js';

const HOUR = 3_600_000;
const T0 = 1_800_000_000_000;
/** The run being imported: 13 points, 100 m apart, 30 s apart, a day before "now". */
const RUN_AT = T0 - 24 * HOUR;

function activity(startedAt = RUN_AT, extra: Record<string, unknown> = {}) {
  const points = Array.from({ length: 13 }, (_, i) => ({
    time: startedAt + i * 30_000,
    distanceMeters: i * 100,
    lat: 21 + i * 0.0009,
    lon: 105,
    ele: 10,
    heartRate: 140 + i,
    cadence: 170,
  }));
  return { format: 'TCX', source: 'GARMIN', device: 'Forerunner 55', startedAt, timerSeconds: 360, distanceMeters: 1200, distanceFromPositions: false, points, ...extra };
}

let sessions: SessionsService;
let races: RacesService;
let links: ShareLinksService;
let spectator: SpectatorService;
let seq = 0;

beforeEach(() => {
  seq = 0;
  const raceRepo = new InMemoryRaceRepository();
  sessions = new SessionsService(new InMemorySessionRepository(), () => `s${++seq}`);
  links = new ShareLinksService(new InMemoryShareLinkRepository(), sessions, () => `l${++seq}`, {}, { getRaceOwner: async (id) => (await raceRepo.findById(id))?.runnerId });
  races = new RacesService(raceRepo, sessions, links, () => `00000000-0000-4000-8000-00000000000${++seq}`);
  spectator = new SpectatorService(links, sessions, async () => 'Hùng', races);
});

/** What the controller does: check the race, then store the run. */
async function importRun(runner: string, body: Record<string, unknown>, now = T0) {
  const race = await races.raceForImport(runner, body, now);
  if (!race.ok) return race;
  return sessions.importRun(runner, body, now, race.race);
}

async function pastRace(runner = 'runnerA') {
  const r = await races.create(runner, { name: 'VTCT 12K', scheduledStartAt: RUN_AT, route: { points: [{ lat: 21, lon: 105 }, { lat: 21.011, lon: 105 }], elevationSource: 'NONE' }, checkpoints: [] }, RUN_AT - HOUR);
  if (!r.ok) throw new Error(r.message);
  return r.race.id;
}

describe('runs imported from a watch file (label FILE)', () => {
  it('stores a finished run: the path run as route, the watch distance as samples, heart rate apart', async () => {
    const r = await importRun('runnerA', { activity: activity(), name: 'Chạy sáng' });
    expect(r).toMatchObject({
      ok: true,
      session: { source: 'FILE', status: 'ENDED', startedAt: RUN_AT, startedBy: 'IMPORT', raceName: 'Chạy sáng', imported: { source: 'GARMIN', device: 'Forerunner 55', distanceMeters: 1200, timerSeconds: 360 } },
    });
    if (!r.ok) return;
    const result = await sessions.getResult('runnerA', r.session.id);
    if (!result.ok) throw new Error(result.message);
    expect(result.route.points).toHaveLength(13);
    expect(result.route.elevationSource).toBe('GPX');
    expect(result.samples.at(-1)).toEqual({ time: RUN_AT + 12 * 30_000, progressMeters: 1200 });
    expect(result.import?.routeDistances.at(-1)).toBe(1200);
    expect(result.metrics?.[0]).toEqual({ time: RUN_AT, heartRate: 140, cadence: 170 });
    // Listed like any run, without the health data.
    const listed = (await sessions.listForRunner('runnerA'))[0]!;
    expect(listed).toMatchObject({ source: 'FILE' });
    expect(JSON.stringify(listed)).not.toContain('heartRate');
  });

  it('never stores the same run twice: DUPLICATE, unless the Runner chose to replace it', async () => {
    const first = await importRun('runnerA', { activity: activity() });
    if (!first.ok) throw new Error(first.message);
    // The same run again (from Strava, 20 s apart): refused, with the run already there.
    const again = await importRun('runnerA', { activity: activity(RUN_AT + 20_000, { source: 'STRAVA', format: 'GPX' }) });
    expect(again).toMatchObject({ ok: false, error: 'DUPLICATE', duplicate: { id: first.session.id, startedAt: RUN_AT } });
    const replaced = await importRun('runnerA', { activity: activity(RUN_AT + 20_000, { source: 'STRAVA', format: 'GPX' }), replaceSessionId: first.session.id });
    expect(replaced).toMatchObject({ ok: true, session: { imported: { source: 'STRAVA' } } });
    expect(await sessions.listForRunner('runnerA')).toHaveLength(1);
    // Another Runner's run at the same moment is not a duplicate of this one.
    expect(await importRun('runnerB', { activity: activity() })).toMatchObject({ ok: true });
  });

  it('links the run to a past race of the Runner; the race is then FINISHED', async () => {
    const raceId = await pastRace();
    const r = await importRun('runnerA', { activity: activity(), raceId });
    expect(r).toMatchObject({ ok: true, session: { raceId, raceName: 'VTCT 12K' } });
    expect((await races.list('runnerA'))[0]).toMatchObject({ status: 'FINISHED' });
    // A second run for the same race is refused; replacing the run it has is fine.
    expect(await importRun('runnerA', { activity: activity(RUN_AT + HOUR), raceId })).toMatchObject({ ok: false, error: 'STARTED' });
    if (!r.ok) return;
    expect(await importRun('runnerA', { activity: activity(RUN_AT + 30_000), raceId, replaceSessionId: r.session.id })).toMatchObject({ ok: true });
  });

  it('refuses another Runner\'s race (not found) and a race still ahead', async () => {
    const raceId = await pastRace('runnerB');
    expect(await importRun('runnerA', { activity: activity(), raceId })).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    const ahead = await races.create('runnerA', { name: 'Sắp tới', scheduledStartAt: T0 + HOUR, route: { points: [{ lat: 21, lon: 105 }, { lat: 21.01, lon: 105 }], elevationSource: 'NONE' }, checkpoints: [] }, T0);
    if (!ahead.ok) throw new Error(ahead.message);
    expect(await importRun('runnerA', { activity: activity(), raceId: ahead.race.id })).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
  });

  it('only the owner sees the run and its heart rate; spectators of the race never do', async () => {
    const raceId = await pastRace();
    const r = await importRun('runnerA', { activity: activity(), raceId });
    if (!r.ok) throw new Error(r.message);
    expect(await sessions.getResult('runnerB', r.session.id)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    const link = await links.createLink('runnerA', { kind: 'RACE', raceId }, T0);
    if (!link.ok) throw new Error(link.message);
    const view = await spectator.snapshotForToken(link.token, T0);
    expect(view).toMatchObject({ ok: true });
    const text = JSON.stringify(view);
    expect(text).not.toContain('heartRate');
    expect(text).not.toContain('cadence');
    expect(text).not.toContain('Forerunner');
  });

  it('refuses broken runs instead of fixing them', async () => {
    const pts = activity().points;
    const bad = (patch: Record<string, unknown>) => importRun('runnerA', { activity: activity(RUN_AT, patch) });
    expect(await bad({ points: [pts[1], pts[0]] })).toMatchObject({ ok: false, message: 'Các điểm phải theo thứ tự thời gian.' });
    expect(await bad({ points: [pts[0], { ...pts[1], distanceMeters: -5 }] })).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await bad({ points: [{ ...pts[0], distanceMeters: 50 }, { ...pts[1], distanceMeters: 10 }] })).toMatchObject({ ok: false, message: 'Quãng đường của đồng hồ không được lùi.' });
    expect(await bad({ points: pts.map((p) => ({ ...p, heartRate: 400 })) })).toMatchObject({ ok: false, message: 'Nhịp tim không hợp lệ.' });
    expect(await bad({ distanceMeters: 400_000 })).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await bad({ source: 'POLAR' })).toMatchObject({ ok: false, message: 'Nguồn file không hợp lệ.' });
    expect(await bad({ points: pts.map(({ lat: _a, lon: _b, ...p }) => p) })).toMatchObject({ ok: false, message: 'File không có tọa độ để vẽ đường chạy.' });
    expect(await importRun('runnerA', { activity: activity(T0 + 2 * HOUR) })).toMatchObject({ ok: false, message: 'Buổi chạy ở trong tương lai.' });
  });
});

describe('replacing an app run by the watch file (owner 14/12/2026)', () => {
  /** An app run along the same line as `activity()`, 1.2 km, that lost GPS at 600 m. */
  async function appRun(startedAt = RUN_AT - 10 * 60_000) {
    const route = { points: Array.from({ length: 13 }, (_, i) => ({ lat: 21 + i * 0.0009, lon: 105 })), elevationSource: 'NONE' };
    const run = await sessions.start('A', { raceName: 'Chạy sáng', route, checkpoints: [] }, startedAt);
    if (!run.ok) throw new Error(run.message);
    await sessions.update('A', run.session.id, { samples: [{ time: startedAt + 60_000, progressMeters: 600 }] }, startedAt + 60_000);
    return run.session.id;
  }

  it('keeps the run (id, name) and takes the watch numbers, even with the watch started late', async () => {
    const id = await appRun();
    expect(await sessions.replaceWithFile('A', id, { activity: activity() }, T0)).toMatchObject({ ok: false, error: 'LIVE' });
    await sessions.end('A', id, RUN_AT + HOUR);
    const r = await sessions.replaceWithFile('A', id, { activity: activity() }, T0);
    expect(r).toMatchObject({ ok: true, session: { id, raceName: 'Chạy sáng', source: 'FILE', startedAt: RUN_AT, imported: { source: 'GARMIN', distanceMeters: 1200 } } });
    const result = await sessions.getResult('A', id);
    expect(result.ok && result.samples).toHaveLength(13);
    expect(result.ok && result.metrics?.[0]).toEqual({ time: RUN_AT, heartRate: 140, cadence: 170 });
    expect(await sessions.listForRunner('A')).toHaveLength(1);
    expect(await sessions.replaceWithFile('A', id, { activity: activity() }, T0)).toMatchObject({ ok: false, error: 'NOT_APP_RUN' });
  });

  it('refuses another day, another route, a file without positions', async () => {
    const id = await appRun();
    await sessions.end('A', id, RUN_AT + HOUR);
    expect(await sessions.replaceWithFile('A', id, { activity: activity(RUN_AT + 24 * HOUR - 60 * 60_000) }, T0 + 24 * HOUR)).toMatchObject({ ok: false, error: 'NOT_SAME_DAY' });
    const elsewhere = activity();
    elsewhere.points = elsewhere.points.map((p) => ({ ...p, lon: 105.01 }));
    expect(await sessions.replaceWithFile('A', id, { activity: elsewhere }, T0)).toMatchObject({ ok: false, error: 'OFF_ROUTE' });
    const few = activity();
    few.points = few.points.map((p, i) => (i < 5 ? p : { ...p, lat: undefined, lon: undefined })) as typeof few.points;
    expect(await sessions.replaceWithFile('A', id, { activity: few }, T0)).toMatchObject({ ok: false, error: 'NO_POSITIONS' });
    expect(await sessions.replaceWithFile('A', id, { activity: { format: 'TCX' } }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
  });
});
