import { describe, expect, it } from 'vitest';
import { parseGpx } from '../gpx-import';
import { analyzeRoute, type AnalyzedRoute } from '../route-metrics/analyze-route';
import { pointAtDistance } from '../route-metrics/pick-point';
import type { GpsFix } from '../route-matching/match-fix';
import { canArm, createStartWatch, needsManualStartReminder, watchFix, type StartWatchResult, type StartWatchState } from './start-watch';

const M_PER_DEG = 111195;
const MIN = 60_000;
const GUN = Date.UTC(2026, 11, 20, 23, 0); // scheduled start time

function routeFromCoords(coords: Array<[number, number]>): AnalyzedRoute {
  const pts = coords.map(([lat, lon]) => `<trkpt lat="${lat}" lon="${lon}"/>`).join('');
  const parsed = parseGpx(`<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${pts}</trkseg></trk></gpx>`);
  if (!parsed.ok) throw new Error(parsed.errors.map((e) => e.message).join(' | '));
  return analyzeRoute(parsed.route);
}

/** Straight line due north from (10, 107), a point about every 11 m, about 2 km. */
const straight = routeFromCoords(Array.from({ length: 181 }, (_, i) => [10 + i * 0.0001, 107]));

/** A fix `d` meters along the route (negative = behind the line, to the south on the straight route), `east` meters aside. */
function at(route: AnalyzedRoute, d: number, time: number, opts: { east?: number; accuracy?: number } = {}): GpsFix {
  const p = pointAtDistance(route.points, Math.max(0, d))!;
  const lat = p.lat + Math.min(0, d) / M_PER_DEG;
  const lon = p.lon + (opts.east ?? 0) / (M_PER_DEG * Math.cos((p.lat * Math.PI) / 180));
  return { lat, lon, time, ...(opts.accuracy !== undefined ? { accuracyMeters: opts.accuracy } : {}) };
}

/** Standing still at distance `d` from `from` to `to`, one fix every 2 s, with a small deterministic wobble. */
function standing(route: AnalyzedRoute, d: number, from: number, to: number, accuracy?: number): GpsFix[] {
  const out: GpsFix[] = [];
  for (let t = from, i = 0; t <= to; t += 2000, i++) out.push(at(route, d + ((i % 5) - 2), t, { east: (i % 3) - 1, ...(accuracy !== undefined ? { accuracy } : {}) }));
  return out;
}

/** Running from `fromD` to `toD` at `speed` m/s, starting at `t0`, one fix every 2 s. */
function running(route: AnalyzedRoute, fromD: number, toD: number, t0: number, speed = 3): GpsFix[] {
  const out: GpsFix[] = [];
  const dir = toD >= fromD ? 1 : -1;
  for (let i = 0; ; i++) {
    const d = fromD + dir * speed * 2 * i;
    if ((dir > 0 && d > toD) || (dir < 0 && d < toD)) break;
    out.push(at(route, d, t0 + i * 2000));
  }
  return out;
}

function feed(route: AnalyzedRoute, fixes: GpsFix[], scheduledStartAt = GUN, initial: StartWatchState = createStartWatch()) {
  let state = initial;
  const results: StartWatchResult[] = [];
  for (const f of fixes) {
    const r = watchFix(route.points, state, f, { scheduledStartAt });
    state = r.state;
    results.push(r);
  }
  return { state, results, started: results.find((r) => r.started)?.started };
}

describe('FR-063 auto start from GPS ("Sẵn sàng")', () => {
  it('starts when the Runner leaves the line after the scheduled time; the start time is the last fix at the line', () => {
    const fixes = [...standing(straight, 0, GUN - 10 * MIN, GUN + 30_000), ...running(straight, 0, 300, GUN + 32_000)];
    const { started, results } = feed(straight, fixes);
    expect(started).toBeDefined();
    expect(started!.dataSource).toBe('GPS');
    // Last fix at the line: still standing at GUN+30s, or the first steps (<= 15 m) after it.
    expect(started!.startedAt).toBeGreaterThanOrEqual(GUN + 30_000);
    expect(started!.startedAt).toBeLessThanOrEqual(GUN + 40_000);
    expect(started!.fixes[0]!.time).toBe(started!.startedAt);
    // Fires once, on the first fix at least 50 m along.
    expect(results.filter((r) => r.started)).toHaveLength(1);
  });

  it('never fires twice', () => {
    const { state } = feed(straight, [...standing(straight, 0, GUN - MIN, GUN), ...running(straight, 0, 200, GUN + 2000)]);
    expect(state.startedAt).toBeDefined();
    const again = watchFix(straight.points, state, at(straight, 0, GUN + 10 * MIN), { scheduledStartAt: GUN });
    expect(again.status).toBe('STARTED');
    expect(again.started).toBeUndefined();
  });

  it('a warm-up along the course before the gun does not start the race, even past the gun', () => {
    // At the line, jog 400 m up the course 20 min before the gun, and hang around there past the gun.
    const fixes = [
      ...standing(straight, 0, GUN - 30 * MIN, GUN - 20 * MIN),
      ...running(straight, 0, 400, GUN - 20 * MIN + 2000),
      ...standing(straight, 400, GUN - 17 * MIN, GUN + 2 * MIN),
    ];
    const { started, state } = feed(straight, fixes);
    expect(started).toBeUndefined();
    // Back to the line and off: now it starts, from the line.
    const back = [...running(straight, 400, 0, GUN + 2 * MIN + 2000), ...running(straight, 0, 200, GUN + 5 * MIN)];
    const after = feed(straight, back, GUN, state);
    expect(after.started).toBeDefined();
    expect(after.started!.startedAt).toBeGreaterThanOrEqual(GUN + 2 * MIN);
    expect(after.started!.startedAt).toBeLessThanOrEqual(GUN + 5 * MIN + 6000);
  });

  it('leaving the line more than 10 minutes before the scheduled time does not start it; 5 minutes before does', () => {
    const tooEarly = feed(straight, [...standing(straight, 0, GUN - 20 * MIN, GUN - 15 * MIN), ...running(straight, 0, 300, GUN - 15 * MIN + 2000)]);
    expect(tooEarly.started).toBeUndefined();
    const early = feed(straight, [...standing(straight, 0, GUN - 20 * MIN, GUN - 5 * MIN), ...running(straight, 0, 300, GUN - 5 * MIN + 2000)]);
    expect(early.started).toBeDefined();
  });

  it('wave start 8 minutes late, waiting behind the line: starts when the Runner crosses it', () => {
    const fixes = [...standing(straight, -30, GUN - 5 * MIN, GUN + 8 * MIN), ...running(straight, -30, 300, GUN + 8 * MIN + 2000)];
    const { started, results } = feed(straight, fixes);
    expect(results.slice(0, 10).every((r) => r.status === 'AT_START_LINE')).toBe(true);
    expect(started).toBeDefined();
    expect(started!.startedAt).toBeGreaterThanOrEqual(GUN + 8 * MIN);
    expect(started!.startedAt).toBeLessThanOrEqual(GUN + 8 * MIN + 20_000);
  });

  it('GPS lost at the line long before the gun, back 1 km along: no auto start (nothing is guessed)', () => {
    const fixes = [...standing(straight, 0, GUN - 30 * MIN, GUN - 20 * MIN), ...running(straight, 1000, 1300, GUN + 5 * MIN)];
    expect(feed(straight, fixes).started).toBeUndefined();
  });

  it('GPS lost right after the gun, back 300 m along: starts at the last fix at the line', () => {
    const fixes = [...standing(straight, 0, GUN - 5 * MIN, GUN), ...running(straight, 300, 400, GUN + 100_000)];
    const { started } = feed(straight, fixes);
    expect(started).toBeDefined();
    expect(started!.startedAt).toBe(GUN);
  });

  it('fixes with poor accuracy never count as being at the line', () => {
    const fixes = [...standing(straight, 0, GUN - 5 * MIN, GUN, 80), ...running(straight, 0, 300, GUN + 2000)];
    const { started, results } = feed(straight, fixes);
    expect(results.slice(0, 5).every((r) => r.status === 'IGNORED_LOW_ACCURACY')).toBe(true);
    // Only the good fixes count: the line is where they begin (within the first 15 m).
    expect(started?.startedAt).toBeGreaterThanOrEqual(GUN + 2000);
    expect(started?.startedAt).toBeLessThanOrEqual(GUN + 6000);
  });

  it('never seen at the start: never starts on its own', () => {
    const { started, results } = feed(straight, running(straight, 500, 1500, GUN));
    expect(started).toBeUndefined();
    expect(results.every((r) => r.status === 'WAITING_FOR_START_ZONE')).toBe(true);
  });

  it('loop route (finish at the start): standing at the line is not taken for the finish', () => {
    const side = (n: number, dLat: number, dLon: number, from: [number, number]): Array<[number, number]> =>
      Array.from({ length: n }, (_, i) => [from[0] + dLat * (i + 1), from[1] + dLon * (i + 1)]);
    const s: [number, number] = [10, 107];
    const a = side(18, 0.0001, 0, s);
    const b = side(18, 0, 0.0001, a[a.length - 1]!);
    const c = side(18, -0.0001, 0, b[b.length - 1]!);
    const d = side(18, 0, -0.0001, c[c.length - 1]!);
    const loop = routeFromCoords([s, ...a, ...b, ...c, ...d]);
    const fixes = [...standing(loop, 0, GUN - 2 * MIN, GUN), ...running(loop, 0, 200, GUN + 2000)];
    const { started, state, results } = feed(loop, fixes);
    expect(results[0]!.status).toBe('AT_START_LINE');
    expect(started).toBeDefined();
    expect(state.match!.progressMeters).toBeLessThan(100);
  });

  it('loop route: walking the wrong way from the line (back along the last leg) does not start', () => {
    const side = (n: number, dLat: number, dLon: number, from: [number, number]): Array<[number, number]> =>
      Array.from({ length: n }, (_, i) => [from[0] + dLat * (i + 1), from[1] + dLon * (i + 1)]);
    const s: [number, number] = [10, 107];
    const a = side(18, 0.0001, 0, s);
    const b = side(18, 0, 0.0001, a[a.length - 1]!);
    const c = side(18, -0.0001, 0, b[b.length - 1]!);
    const d = side(18, 0, -0.0001, c[c.length - 1]!);
    const loop = routeFromCoords([s, ...a, ...b, ...c, ...d]);
    const total = loop.points[loop.points.length - 1]!.distanceMeters;
    const fixes = [...standing(loop, 0, GUN - 2 * MIN, GUN), ...running(loop, total - 1, total - 200, GUN + 2000)];
    const { started } = feed(loop, fixes);
    expect(started).toBeUndefined();
  });

  it('reports why it has not started: distance to the start, accuracy, progress, too early', () => {
    const far = watchFix(straight.points, createStartWatch(), at(straight, 0, GUN, { east: 200 }), { scheduledStartAt: GUN });
    expect(far.status).toBe('WAITING_FOR_START_ZONE');
    expect(far.detail!.distanceToStartMeters).toBeGreaterThan(190);
    const blurry = watchFix(straight.points, createStartWatch(), at(straight, 0, GUN, { accuracy: 80 }), { scheduledStartAt: GUN });
    expect(blurry).toMatchObject({ status: 'IGNORED_LOW_ACCURACY', detail: { accuracyMeters: 80 } });
    const early = watchFix(straight.points, createStartWatch(), at(straight, 0, GUN - 30 * MIN), { scheduledStartAt: GUN });
    expect(early).toMatchObject({ status: 'AT_START_LINE', detail: { tooEarly: true } });
    const { results } = feed(straight, [...standing(straight, 0, GUN - MIN, GUN), ...running(straight, 0, 30, GUN + 2000)]);
    const left = results[results.length - 1]!;
    expect(left.status).toBe('LEFT_START_LINE');
    expect(left.detail!.progressMeters).toBeGreaterThan(15);
    expect(left.detail!.tooEarly).toBeUndefined();
  });

  it('gives up three hours after the scheduled time', () => {
    const r = watchFix(straight.points, createStartWatch(), at(straight, 0, GUN + 3 * 60 * MIN + 1), { scheduledStartAt: GUN });
    expect(r.status).toBe('GAVE_UP');
  });

  it('"Sẵn sàng" opens 2 hours before; a manual start reminder comes 15 minutes after the scheduled time', () => {
    expect(canArm(GUN - 121 * MIN, GUN)).toBe(false);
    expect(canArm(GUN - 119 * MIN, GUN)).toBe(true);
    expect(needsManualStartReminder(GUN + 14 * MIN, GUN, createStartWatch())).toBe(false);
    expect(needsManualStartReminder(GUN + 16 * MIN, GUN, createStartWatch())).toBe(true);
    expect(needsManualStartReminder(GUN + 16 * MIN, GUN, { ...createStartWatch(), startedAt: GUN })).toBe(false);
  });
});
