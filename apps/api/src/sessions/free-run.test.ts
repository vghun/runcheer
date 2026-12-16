import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryShareLinkRepository, ShareLinksService } from '../share-links/index.js';
import { SpectatorService } from '../spectator/spectator.service.js';
import { InMemorySessionRepository } from './in-memory.js';
import { SessionsService } from './sessions.service.js';

const T0 = 1_800_000_000_000;
const ID = '6f1c2a34-5b6d-4e7f-8a9b-0c1d2e3f4a5b';

let sessions: SessionsService;
let links: ShareLinksService;
let spectator: SpectatorService;
let seq = 0;

beforeEach(() => {
  seq = 0;
  sessions = new SessionsService(new InMemorySessionRepository(), () => `s${++seq}`);
  links = new ShareLinksService(new InMemoryShareLinkRepository(), sessions, () => `l${++seq}`);
  spectator = new SpectatorService(links, sessions, async () => 'Hùng');
});

/** Ten GPS samples, 30 m and 10 s apart. */
const samples = (from = 0, n = 10) =>
  Array.from({ length: n }, (_, i) => ({ time: T0 + (from + i) * 10_000, progressMeters: (from + i) * 30, lat: 21 + (from + i) * 0.00027, lon: 105 }));

describe('free run ("Chạy ngay", no route)', () => {
  it('starts with the id and time the phone chose; sending again is safe', async () => {
    const a = await sessions.startFree('runnerA', { id: ID, startedAt: T0 - 5_000, name: 'Chạy sáng' }, T0);
    expect(a).toMatchObject({ ok: true, session: { id: ID, status: 'LIVE', source: 'GPS', startedAt: T0 - 5_000, raceName: 'Chạy sáng' } });
    expect(await sessions.startFree('runnerA', { id: ID, startedAt: T0 - 5_000 }, T0 + 1000)).toMatchObject({ ok: true });
    // Another Runner cannot take the id; a second live run is refused.
    expect(await sessions.startFree('runnerB', { id: ID, startedAt: T0 }, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await sessions.startFree('runnerA', { id: '6f1c2a34-5b6d-4e7f-8a9b-0c1d2e3f4a5c', startedAt: T0 }, T0)).toMatchObject({ ok: false, error: 'ALREADY_LIVE' });
    expect(await sessions.startFree('runnerB', { id: 'x', startedAt: T0 }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await sessions.startFree('runnerB', { id: '6f1c2a34-5b6d-4e7f-8a9b-0c1d2e3f4a5d', startedAt: T0 - 2 * 86_400_000 }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
  });

  it('keeps the path in the samples and gives it back as the route, with the moving time', async () => {
    await sessions.startFree('runnerA', { id: ID, startedAt: T0 }, T0);
    expect(await sessions.update('runnerA', ID, { samples: samples(), moving: { seconds: 88, distanceMeters: 270 }, lastFix: { lat: 21, lon: 105, time: T0 } }, T0 + 100_000)).toMatchObject({ ok: true });
    // A free run's sample needs its position.
    expect(await sessions.update('runnerA', ID, { samples: [{ time: T0 + 200_000, progressMeters: 400 }] }, T0 + 200_000)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    await sessions.update('runnerA', ID, { samples: samples(10, 5), moving: { seconds: 135, distanceMeters: 420 } }, T0 + 150_000);
    await sessions.end('runnerA', ID, T0 + 160_000);

    const r = await sessions.getResult('runnerA', ID);
    if (!r.ok) throw new Error(r.message);
    expect(r.route.points).toHaveLength(15);
    expect(r.import).toMatchObject({ source: 'PHONE', format: 'LIVE', distanceMeters: 420, timerSeconds: 135 });
    expect(r.import!.routeDistances).toEqual(samples(0, 15).map((s) => s.progressMeters));
    expect(r.session).toMatchObject({ status: 'ENDED', source: 'GPS', imported: { source: 'PHONE', distanceMeters: 420, timerSeconds: 135 } });
  });

  it('spectators see the path so far and the GPS numbers', async () => {
    await sessions.startFree('runnerA', { id: ID, startedAt: T0 }, T0);
    await sessions.update('runnerA', ID, { samples: samples(), moving: { seconds: 88, distanceMeters: 270 } }, T0 + 100_000);
    const link = await links.createLink('runnerA', { kind: 'ALL_SESSIONS' }, T0);
    if (!link.ok) throw new Error(link.message);
    const view = await spectator.snapshotForToken(link.token, T0 + 100_000);
    if (!view.ok) throw new Error('no view');
    expect(view.snapshot.status).toBe('LIVE');
    expect(view.snapshot.route.points).toHaveLength(10);
    expect(view.snapshot.free).toEqual({ moving: { seconds: 88, distanceMeters: 270 } });
    expect(view.snapshot.samples[0]).toEqual({ time: T0, progressMeters: 0 });
  });

  it('a route run never stores positions in its samples', async () => {
    const started = await sessions.start('runnerA', { route: { points: [{ lat: 21, lon: 105 }, { lat: 21.01, lon: 105 }], elevationSource: 'NONE' } }, T0);
    if (!started.ok) throw new Error(started.message);
    await sessions.update('runnerA', started.session.id, { samples: samples(0, 2) }, T0 + 20_000);
    const r = await sessions.getResult('runnerA', started.session.id);
    if (!r.ok) throw new Error(r.message);
    expect(r.samples[1]).toEqual({ time: T0 + 10_000, progressMeters: 30 });
    expect(r.route.points).toHaveLength(2);
  });
});
