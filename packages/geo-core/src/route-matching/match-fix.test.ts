import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGpx } from '../gpx-import';
import { analyzeRoute, type AnalyzedRoute } from '../route-metrics/analyze-route';
import { pointAtDistance } from '../route-metrics/pick-point';
import { checkSignal, initialMatchState, matchFix, replayTrack, type GpsFix, type MatchResult } from './match-fix';

const M_PER_DEG = 111195;

function routeFromCoords(coords: Array<[number, number]>): AnalyzedRoute {
  const pts = coords.map(([lat, lon]) => `<trkpt lat="${lat}" lon="${lon}"/>`).join('');
  const parsed = parseGpx(`<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${pts}</trkseg></trk></gpx>`);
  if (!parsed.ok) throw new Error(parsed.errors.map((e) => e.message).join(' | '));
  return analyzeRoute(parsed.route);
}

/** Straight north-south line, a point about every 11 m. */
const line = (points: number): Array<[number, number]> => Array.from({ length: points }, (_, i) => [10 + i * 0.0001, 107]);

/** Deterministic noise (mulberry32 + Box-Muller). */
function rng(seed: number) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(next() || 1e-12)) * Math.cos(2 * Math.PI * next());
}

/** A runner at `speed` m/s sampled every second, with GPS noise of `noiseMeters` (sigma) in both directions. */
function runnerTrack(route: AnalyzedRoute, from: number, to: number, opts: { noiseMeters?: number; seed?: number; speed?: number; startTime?: number } = {}) {
  const { noiseMeters = 0, seed = 1, speed = 3, startTime = 0 } = opts;
  const gauss = rng(seed);
  const fixes: GpsFix[] = [];
  const truth: number[] = [];
  for (let d = from, i = 0; d <= to; d += speed, i++) {
    const p = pointAtDistance(route.points, d)!;
    const cos = Math.cos((p.lat * Math.PI) / 180);
    fixes.push({
      lat: p.lat + (gauss() * noiseMeters) / M_PER_DEG,
      lon: p.lon + (gauss() * noiseMeters) / (M_PER_DEG * cos),
      time: startTime + i * 1000,
    });
    truth.push(d);
  }
  return { fixes, truth };
}

const at = (route: AnalyzedRoute, d: number, time: number, offsetEastMeters = 0): GpsFix => {
  const p = pointAtDistance(route.points, d)!;
  return { lat: p.lat, lon: p.lon + offsetEastMeters / (M_PER_DEG * Math.cos((p.lat * Math.PI) / 180)), time };
};

function expectNeverDecreasing(results: MatchResult[]) {
  for (let i = 1; i < results.length; i++) expect(results[i]!.progressMeters).toBeGreaterThanOrEqual(results[i - 1]!.progressMeters);
}
function maxError(results: MatchResult[], truth: number[]) {
  return Math.max(...results.map((r, i) => Math.abs(r.progressMeters - truth[i]!)));
}

describe('FR-046 matching along a route', () => {
  const parsed = parseGpx(readFileSync(new URL('../../fixtures/hbs_suoi_da_nam_ho_la_ban.gpx', import.meta.url)));
  if (!parsed.ok) throw new Error('fixture rejected');
  const real = analyzeRoute(parsed.route);

  it('AC-010 follows a clean track on the real route', () => {
    const { fixes, truth } = runnerTrack(real, 0, real.totalDistanceMeters);
    const { results } = replayTrack(real.points, fixes);
    expect(maxError(results, truth)).toBeLessThan(2);
    expect(results.every((r) => r.status === 'ON_ROUTE' && r.dataSource === 'ESTIMATED')).toBe(true);
    expectNeverDecreasing(results);
  });

  it('AC-010 noise (10 m) does not make progress jump or go back', () => {
    const { fixes, truth } = runnerTrack(real, 0, real.totalDistanceMeters, { noiseMeters: 10 });
    const { results } = replayTrack(real.points, fixes);
    expectNeverDecreasing(results);
    expect(maxError(results, truth)).toBeLessThan(60);
    for (let i = 1; i < results.length; i++) expect(results[i]!.progressMeters - results[i - 1]!.progressMeters).toBeLessThan(60);
    expect(results.every((r) => r.status === 'ON_ROUTE')).toBe(true);
  });
});

describe('FR-046 routes that come back or repeat', () => {
  it('AC-010 out-and-back: progress never decreases and does not jump to the other direction', () => {
    const out = line(181); // about 2 km
    const route = routeFromCoords([...out, ...out.slice(0, -1).reverse()]);
    expect(route.totalDistanceMeters).toBeGreaterThan(3900);
    const { fixes, truth } = runnerTrack(route, 0, route.totalDistanceMeters, { noiseMeters: 10, seed: 7 });
    const { results } = replayTrack(route.points, fixes);
    expectNeverDecreasing(results);
    expect(maxError(results, truth)).toBeLessThan(60);
    // On the way back the estimate stays on the return leg (never falls back to the outbound km).
    const turn = truth.findIndex((d) => d > route.totalDistanceMeters / 2 + 100);
    for (let i = turn; i < results.length; i++) expect(results[i]!.progressMeters).toBeGreaterThan(route.totalDistanceMeters / 2);
  });

  it('AC-010 several laps: progress keeps growing through each lap', () => {
    // A rectangle of about 160 m x 200 m, a point every ~11 m, run three times.
    const side = (n: number, dLat: number, dLon: number, from: [number, number]): Array<[number, number]> =>
      Array.from({ length: n }, (_, i) => [from[0] + dLat * (i + 1), from[1] + dLon * (i + 1)]);
    const start: [number, number] = [10, 107];
    const a = side(18, 0.0001, 0, start);
    const b = side(18, 0, 0.0001, a[a.length - 1]!);
    const c = side(18, -0.0001, 0, b[b.length - 1]!);
    const d = side(18, 0, -0.0001, c[c.length - 1]!);
    const lap = [...a, ...b, ...c, ...d];
    const route = routeFromCoords([start, ...lap, ...lap, ...lap]);
    const { fixes, truth } = runnerTrack(route, 0, route.totalDistanceMeters, { noiseMeters: 8, seed: 3 });
    const { results } = replayTrack(route.points, fixes);
    expectNeverDecreasing(results);
    expect(maxError(results, truth)).toBeLessThan(60);
    expect(results.at(-1)!.progressMeters).toBeGreaterThan(route.totalDistanceMeters - 60);
  });
});

describe('FR-046 GPS quality, signal loss and leaving the route', () => {
  const route = routeFromCoords(line(1100)); // about 12 km

  it('drops fixes whose accuracy is worse than 50 m and keeps the state', () => {
    const s0 = matchFix(route.points, initialMatchState(), at(route, 1000, 0)).state;
    const bad = { ...at(route, 1003, 1000), accuracyMeters: 80 };
    const out = matchFix(route.points, s0, bad);
    expect(out.result.status).toBe('IGNORED_LOW_ACCURACY');
    expect(out.result.confidence).toBeUndefined();
    expect(out.state).toEqual(s0);
    const ok = matchFix(route.points, s0, { ...at(route, 1003, 1000), accuracyMeters: 30 });
    expect(ok.result.status).toBe('ON_ROUTE');
  });

  it('ignores a fix that is not newer than the last one', () => {
    const s0 = matchFix(route.points, initialMatchState(), at(route, 1000, 5000)).state;
    expect(matchFix(route.points, s0, at(route, 1003, 5000)).result.status).toBe('IGNORED_STALE');
    expect(matchFix(route.points, s0, at(route, 1003, 4000)).result.status).toBe('IGNORED_STALE');
  });

  it('AC-010 recovers after a signal gap: km 6.8 to km 9.5 after 15 minutes is followed', () => {
    const s0 = matchFix(route.points, initialMatchState(), at(route, 6800, 0)).state;
    const out = matchFix(route.points, s0, at(route, 9500, 15 * 60 * 1000));
    expect(out.result.status).toBe('ON_ROUTE');
    expect(out.result.progressMeters).toBeCloseTo(9500, 0);
    expect(out.result.signalRecoveredAfterSeconds).toBe(900);
  });

  it('does not accept the same jump when only 10 seconds have passed', () => {
    const s0 = matchFix(route.points, initialMatchState(), at(route, 6800, 0)).state;
    const out = matchFix(route.points, s0, at(route, 9500, 10_000));
    expect(out.result.status).toBe('DEVIATING');
    expect(out.result.progressMeters).toBeCloseTo(6800, 3);
  });

  it('reports GPS lost after 15 s without a usable fix, keeping the last progress', () => {
    const s0 = matchFix(route.points, initialMatchState(), at(route, 2000, 100_000)).state;
    expect(checkSignal(s0, 110_000).gpsLost).toBe(false);
    const lost = checkSignal(s0, 160_000);
    expect(lost).toMatchObject({ gpsLost: true, lostSinceMs: 100_000, lostSeconds: 60 });
    expect(lost.progressMeters).toBeCloseTo(2000, 3);
    expect(checkSignal(initialMatchState(), 160_000).gpsLost).toBe(false);
  });

  it('says "off route" only after 75 m for 30 s in a row, and keeps progress meanwhile', () => {
    let state = matchFix(route.points, initialMatchState(), at(route, 1000, 0)).state;
    const statuses: string[] = [];
    for (let s = 1; s <= 40; s++) {
      const out = matchFix(route.points, state, at(route, 1000 + s * 3, s * 1000, 120));
      state = out.state;
      statuses.push(out.result.status);
      expect(out.result.progressMeters).toBeCloseTo(1000, 3);
    }
    expect(statuses[0]).toBe('DEVIATING');
    expect(statuses[29]).toBe('DEVIATING'); // 29 s since the first off-route fix
    expect(statuses[30]).toBe('OFF_ROUTE'); // 30 s
    expect(statuses[39]).toBe('OFF_ROUTE');
    // Back on the route: progress catches up (the window grew with the time away) and the alarm clears.
    const back = matchFix(route.points, state, at(route, 1000 + 41 * 3, 41_000));
    expect(back.result.status).toBe('ON_ROUTE');
    expect(back.result.offRouteSeconds).toBeUndefined();
    expect(back.result.progressMeters).toBeCloseTo(1123, 0);
  });

  it('AC-010 a single GPS spike does not move progress or raise the off-route alarm', () => {
    let state = matchFix(route.points, initialMatchState(), at(route, 1000, 0)).state;
    state = matchFix(route.points, state, at(route, 1003, 1000)).state;
    const spike = matchFix(route.points, state, at(route, 1006, 2000, 300));
    expect(spike.result.status).toBe('DEVIATING');
    expect(spike.result.progressMeters).toBeCloseTo(1003, 3);
    const next = matchFix(route.points, spike.state, at(route, 1009, 3000));
    expect(next.result.status).toBe('ON_ROUTE');
    expect(next.result.progressMeters).toBeCloseTo(1009, 0);
  });

  it('does not match a first fix that is far from the route', () => {
    const out = matchFix(route.points, initialMatchState(), at(route, 1000, 0, 500));
    expect(out.result.hasMatched).toBe(false);
    expect(out.result.progressMeters).toBe(0);
    expect(out.result.status).toBe('DEVIATING');
  });
});

describe('FR-046 confidence', () => {
  const route = routeFromCoords(line(181));

  it('falls as the fix moves away from the route', () => {
    const conf = (offset: number) => {
      const s0 = matchFix(route.points, initialMatchState(), at(route, 500, 0)).state;
      return matchFix(route.points, s0, at(route, 503, 1000, offset)).result.confidence!.value;
    };
    expect(conf(0)).toBeGreaterThan(conf(20));
    expect(conf(20)).toBeGreaterThan(conf(60));
  });

  it('is lower where the route doubles back on itself than on a plain stretch', () => {
    const doubled = routeFromCoords([...line(181), ...line(180).reverse()]);
    const confAt = (d: number, last: number) => {
      const s0 = matchFix(doubled.points, initialMatchState(), at(doubled, last, 0)).state;
      return matchFix(doubled.points, s0, at(doubled, d, 1000)).result.confidence!.value;
    };
    const plain = confAt(503, 500);
    const turning = confAt(1950, 1990); // 50 m before the turn: the return leg passes the same spot 100 m further on
    expect(turning).toBeLessThan(plain);
  });
});
