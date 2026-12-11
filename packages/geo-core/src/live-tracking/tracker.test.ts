import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGpx } from '../gpx-import';
import { analyzeRoute } from '../route-metrics/analyze-route';
import { pointAtDistance } from '../route-metrics/pick-point';
import type { GpsFix } from '../route-matching';
import { buildUpdate, createTracker, hasMoreToSend, markSent, trackFix, type TrackerState } from './tracker';

const parsed = parseGpx(readFileSync(new URL('../../fixtures/hbs_suoi_da_nam_ho_la_ban.gpx', import.meta.url)));
if (!parsed.ok) throw new Error('fixture rejected');
const route = analyzeRoute(parsed.route);
const T0 = 1_800_000_000_000;

/** A runner at `speed` m/s exactly on the real route, one fix per second. */
function fixesAt(from: number, to: number, speed = 3, accuracy = 8): GpsFix[] {
  const out: GpsFix[] = [];
  for (let s = from; s <= to; s++) {
    const p = pointAtDistance(route.points, Math.min(route.totalDistanceMeters, s * speed))!;
    out.push({ lat: p.lat, lon: p.lon, time: T0 + s * 1000, accuracyMeters: accuracy });
  }
  return out;
}

function run(fixes: GpsFix[], start: TrackerState = createTracker()) {
  let state = start;
  for (const f of fixes) state = trackFix(route.points, state, f).state;
  return state;
}

describe('live tracking (on the Runner\'s phone)', () => {
  it('matches fixes on the phone and queues one sample every 5 seconds', () => {
    const state = run(fixesAt(0, 100));
    expect(state.match.hasMatched).toBe(true);
    expect(state.pending).toHaveLength(21); // t = 0, 5, 10 ... 100
    expect(state.pending[0]!.time).toBe(T0);
    expect(state.pending[1]!.time - state.pending[0]!.time).toBe(5000);
    expect(state.pending.at(-1)!.progressMeters).toBeCloseTo(300, 0);
  });

  it('samples only go forward in time and never back in progress (rule 3)', () => {
    const noisy = fixesAt(0, 300).map((f, i) => ({ ...f, lat: f.lat + (i % 2 ? 0.00003 : -0.00003) }));
    const { pending } = run(noisy);
    for (let i = 1; i < pending.length; i++) {
      expect(pending[i]!.time).toBeGreaterThan(pending[i - 1]!.time);
      expect(pending[i]!.progressMeters).toBeGreaterThanOrEqual(pending[i - 1]!.progressMeters);
    }
  });

  it('drops fixes with poor accuracy: no sample, and they do not become the last known position', () => {
    const good = run(fixesAt(0, 10));
    const bad: GpsFix = { lat: 10.6, lon: 107.3, time: T0 + 11_000, accuracyMeters: 200 };
    const after = trackFix(route.points, good, bad);
    expect(after.result.status).toBe('IGNORED_LOW_ACCURACY');
    expect(after.state).toBe(good);
  });

  it('reports off-route as a status and queues no sample while off route (progress is held, not invented)', () => {
    const on = run(fixesAt(0, 60));
    const before = on.pending.length;
    const far = Array.from({ length: 40 }, (_, i) => ({ lat: 10.6, lon: 107.3, time: T0 + (61 + i) * 1000, accuracyMeters: 5 }));
    const off = run(far, on);
    expect(off.lastMatch?.status).toBe('OFF_ROUTE');
    expect(off.pending).toHaveLength(before);
    expect(off.match.progressMeters).toBe(on.match.progressMeters);
  });

  it('builds an update with the labelled parts and keeps the queue until the server confirms', () => {
    const state = run(fixesAt(0, 50));
    const update = buildUpdate(state, T0 + 51_000)!;
    expect(update.samples).toHaveLength(state.pending.length);
    expect(update.match?.status).toBe('ON_ROUTE');
    expect(update.lastFix?.time).toBe(T0 + 50_000);
    expect(update.gpsLostSinceMs).toBeUndefined();
    // Upload failed (no network): the same samples are offered again.
    expect(buildUpdate(state, T0 + 55_000)!.samples).toEqual(update.samples);
    // Upload succeeded: they are removed.
    expect(markSent(state, update.samples.length).pending).toEqual([]);
  });

  it('offline for a long time: samples pile up, then go out in batches of at most 500, in order', () => {
    let state = run(fixesAt(0, 1400)); // runs the whole route? 1400 s x 3 m/s > route: progress stops at the end
    state = { ...state, pending: Array.from({ length: 1200 }, (_, i) => ({ time: T0 + i * 5000, progressMeters: i })) };
    const sent: number[] = [];
    while (state.pending.length > 0) {
      const u = buildUpdate(state, T0 + 10_000_000)!;
      expect(u.samples.length).toBeLessThanOrEqual(500);
      sent.push(...u.samples.map((s) => s.time));
      expect(hasMoreToSend(state)).toBe(state.pending.length > 500);
      state = markSent(state, u.samples.length);
    }
    expect(sent).toHaveLength(1200);
    expect(sent).toEqual([...sent].sort((a, b) => a - b));
  });

  it('a full queue drops the oldest samples and counts them', () => {
    const state = run(fixesAt(0, 100), createTracker());
    const small = run(fixesAt(0, 100).slice(0, 101), { ...createTracker() });
    expect(small.droppedSamples).toBe(0);
    let s = createTracker();
    for (const f of fixesAt(0, 100)) s = trackFix(route.points, s, f, { maxPendingSamples: 5 }).state;
    expect(s.pending).toHaveLength(5);
    expect(s.droppedSamples).toBe(state.pending.length - 5);
    expect(s.pending.at(-1)).toEqual(state.pending.at(-1));
  });

  it('says "GPS lost since" when no fix arrived for a while (kept progress, not invented)', () => {
    const state = run(fixesAt(0, 100));
    const update = buildUpdate(state, T0 + 100_000 + 60_000)!;
    expect(update.gpsLostSinceMs).toBe(T0 + 100_000);
    expect(update.samples.at(-1)!.progressMeters).toBeCloseTo(300, 0);
  });

  it('has nothing to send before the first usable fix', () => {
    expect(buildUpdate(createTracker(), T0)).toBeUndefined();
  });

  it('state is plain data: survives being saved and restored (app or background task restart)', () => {
    const state = run(fixesAt(0, 120));
    const restored = JSON.parse(JSON.stringify(state)) as TrackerState;
    const next = fixesAt(121, 200);
    expect(run(next, restored)).toEqual(run(next, state));
  });

  it('is deterministic when replaying a recorded track in pieces (any batching of fixes gives the same result)', () => {
    const all = fixesAt(0, 400);
    const oneGo = run(all);
    const pieces = run(all.slice(250), run(all.slice(100, 250), run(all.slice(0, 100))));
    expect(pieces).toEqual(oneGo);
  });
});
