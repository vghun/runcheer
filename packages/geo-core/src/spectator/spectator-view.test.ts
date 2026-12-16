import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Checkpoint } from '../checkpoints';
import { parseGpx } from '../gpx-import';
import { analyzeRoute } from '../route-metrics/analyze-route';
import { pointAtDistance } from '../route-metrics/pick-point';
import { buildSpectatorView, type SpectatorSnapshot } from './spectator-view';

const parsed = parseGpx(readFileSync(new URL('../../fixtures/hbs_suoi_da_nam_ho_la_ban.gpx', import.meta.url)));
if (!parsed.ok) throw new Error('fixture rejected');
const real = analyzeRoute(parsed.route);

const cp = (id: string, distanceMeters: number, over: Partial<Checkpoint> = {}): Checkpoint => {
  const p = pointAtDistance(real.points, distanceMeters)!;
  return { id, name: id, type: 'WATER_STATION', distanceMeters, lat: p.lat, lon: p.lon, dataSource: 'ROUTE', ...over };
};

/** A runner at 3 m/s on the real route, matched exactly, for `seconds` seconds, starting at t = 1_000_000. */
function snapshot(seconds: number, over: Partial<SpectatorSnapshot> = {}): SpectatorSnapshot {
  const start = 1_000_000;
  const samples = Array.from({ length: seconds + 1 }, (_, i) => ({ time: start + i * 1000, progressMeters: i * 3 }));
  const last = samples.at(-1)!;
  const raw = pointAtDistance(real.points, last.progressMeters)!;
  return {
    runnerName: 'Hùng',
    raceName: 'Thử nghiệm',
    status: 'LIVE',
    startedAt: start,
    asOf: last.time,
    route: { name: real.name ?? 'Tuyến', points: real.points.map((p) => ({ lat: p.lat, lon: p.lon, ...(p.ele !== undefined ? { ele: p.ele } : {}) })), elevationSource: 'GPX' },
    checkpoints: [cp('a', 500), cp('b', 2000), cp('c', 3500)],
    samples,
    match: { status: 'ON_ROUTE', confidence: { value: 0.9, level: 'HIGH' } },
    lastFix: { lat: raw.lat, lon: raw.lon, time: last.time },
    ...over,
  };
}

describe('FR-052 buildSpectatorView', () => {
  it('shows progress, pace, terrain ahead and checkpoints from one snapshot', () => {
    const view = buildSpectatorView(snapshot(400)); // 1.2 km in
    if (view.progress.status !== 'MATCHED') throw new Error('not matched');
    expect(view.progress.matchedMeters).toBe(1200);
    expect(view.progress.dataSource).toBe('ESTIMATED');
    expect(view.progress.percentComplete).toBeCloseTo((1200 / real.totalDistanceMeters) * 100, 6);
    expect(view.progress.nextCheckpoint?.checkpoint.id).toBe('b');
    expect(view.progress.nextCheckpoint?.distanceMeters).toBe(800);
    expect(view.pace.current!.secondsPerKm).toBeCloseTo(333.33, 1);
    expect(view.pace.average!.secondsPerKm).toBeCloseTo(333.33, 1);
    expect(view.checkpoints.map((c) => c.status)).toEqual(['ESTIMATED_PASSED', 'UPCOMING', 'UPCOMING']);
    expect(view.stats.totalDistanceMeters).toBeCloseTo(real.totalDistanceMeters, 6);
    expect(view.stale).toBe(false);
  });

  it('gives the pace of each km run so far (ESTIMATED), and none before the start', () => {
    const view = buildSpectatorView(snapshot(800)); // 2.4 km at 3 m/s
    expect(view.splits.map((x) => [x.index, x.partial, x.status])).toEqual([
      [1, false, 'OK'],
      [2, false, 'OK'],
      [3, true, 'OK'],
    ]);
    expect(view.splits[0]!.pace!.secondsPerKm).toBeCloseTo(333.33, 1);
    const scheduled = snapshot(0, { status: 'SCHEDULED', samples: [], match: undefined, lastFix: undefined });
    delete (scheduled as { startedAt?: number }).startedAt;
    expect(buildSpectatorView(scheduled).splits).toEqual([]);
  });

  it('keeps the raw GPS position and the matched position apart', () => {
    const view = buildSpectatorView(snapshot(400, { lastFix: { lat: 10.52, lon: 107.12, time: 1_400_000 } }));
    expect(view.positions.rawGps).toEqual({ lat: 10.52, lon: 107.12, time: 1_400_000 });
    expect(view.positions.matched).toEqual(pointAtDistance(real.points, 1200));
    expect(view.positions.matched).not.toEqual({ lat: 10.52, lon: 107.12 });
  });

  it('describes the terrain ahead with the SRS sentence form', () => {
    const view = buildSpectatorView(snapshot(30)); // 90 m in, a climb starts at ~200 m
    expect(view.upcomingTerrain?.headline).toMatch(/^Dốc lên sắp tới, bắt đầu km 0,2, kết thúc km 0,8, dài 0,6 km, leo khoảng \d+ m\.$/);
    expect(view.upcomingTerrain?.distance).toMatch(/^Còn khoảng \d+ m \(ước tính\)$/);
  });

  it('shows nothing guessed before the first match', () => {
    const view = buildSpectatorView(snapshot(0, { samples: [], match: undefined, lastFix: undefined, checkpoints: [cp('a', 500)] }));
    expect(view.progress.status).toBe('NOT_MATCHED');
    expect(view.positions.matched).toBeUndefined();
    expect(view.upcomingTerrain).toBeUndefined();
    expect(view.pace).toEqual({});
    expect(view.checkpoints[0]!.status).toBe('UNKNOWN');
    expect(view.dataAgeSeconds).toBeUndefined();
  });

  it('marks a live session stale when data stopped, drops current pace, and passes GPS-lost through', () => {
    const base = snapshot(400);
    const view = buildSpectatorView({ ...base, asOf: base.asOf + 90_000, gpsLostSinceMs: base.asOf });
    expect(view.stale).toBe(true);
    expect(view.dataAgeSeconds).toBe(90);
    expect(view.pace.current).toBeUndefined();
    expect(view.pace.average).toBeDefined();
    if (view.progress.status !== 'MATCHED') throw new Error('not matched');
    expect(view.progress.gpsLostSinceMs).toBe(base.asOf);
    expect(view.progress.matchedMeters).toBe(1200); // last known progress is kept
  });

  it('an ended session is not stale and has no current pace', () => {
    const base = snapshot(400);
    const view = buildSpectatorView({ ...base, status: 'ENDED', endedAt: base.asOf, asOf: base.asOf + 3_600_000 });
    expect(view.stale).toBe(false);
    expect(view.pace.current).toBeUndefined();
    expect(view.status).toBe('ENDED');
  });

  it('says there is no elevation data when the route has none, and never makes terrain up', () => {
    const base = snapshot(400);
    const noEle = { ...base, route: { ...base.route, points: base.route.points.map(({ lat, lon }) => ({ lat, lon })), elevationSource: 'NONE' as const } };
    const view = buildSpectatorView(noEle);
    expect(view.stats.elevation.status).toBe('UNAVAILABLE');
    expect(view.terrain.status).toBe('UNAVAILABLE');
    expect(view.upcomingTerrain).toBeUndefined();
    expect(view.progress.status).toBe('MATCHED'); // progress does not need elevation
  });

  it('survives a JSON round trip, as it travels from the server', () => {
    const snap = snapshot(400);
    const viaJson = buildSpectatorView(JSON.parse(JSON.stringify(snap)) as SpectatorSnapshot);
    const direct = buildSpectatorView(snap);
    expect(viaJson.progress).toEqual(direct.progress);
    expect(viaJson.pace).toEqual(direct.pace);
  });

  it('FR-063 a race not started yet: route and scheduled time only, no start time, no progress, no pace', () => {
    const { startedAt: _s, lastFix: _f, match: _m, ...rest } = snapshot(0, { samples: [] });
    const view = buildSpectatorView({ ...rest, status: 'SCHEDULED', scheduledStartAt: 5_000_000, samples: [] });
    expect(view.status).toBe('SCHEDULED');
    expect(view.scheduledStartAt).toBe(5_000_000);
    expect(view.startedAt).toBeUndefined();
    expect(view.progress.status).toBe('NOT_MATCHED');
    expect(view.pace).toEqual({});
    expect(view.positions).toEqual({});
    expect(view.stats.totalDistanceMeters).toBeGreaterThan(0);
  });

  it('a free run (no route): the path so far, the GPS distance and moving time, no terrain or checkpoints', () => {
    const start = 1_000_000;
    const view = buildSpectatorView({
      runnerName: 'Hùng',
      status: 'LIVE',
      startedAt: start,
      asOf: start + 60_000,
      route: { points: [], elevationSource: 'NONE' },
      checkpoints: [],
      samples: [],
      free: {},
    });
    expect(view.free).toEqual({ distanceMeters: 0 });
    expect(view.splits).toEqual([]);

    const s = snapshot(600, { route: { points: real.points.slice(0, 40).map((p) => ({ lat: p.lat, lon: p.lon })), elevationSource: 'NONE' }, checkpoints: [], free: { moving: { seconds: 590, distanceMeters: 1800 } } });
    const v = buildSpectatorView(s);
    expect(v.free).toEqual({ distanceMeters: 1800, movingSeconds: 590 });
    expect(v.positions.matched).toBeUndefined();
    expect(v.positions.rawGps).toBeDefined();
    expect(v.upcomingTerrain).toBeUndefined();
    expect(v.splits.length).toBeGreaterThan(0);
  });
});
