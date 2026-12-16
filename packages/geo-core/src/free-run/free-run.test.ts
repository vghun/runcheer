import { describe, expect, it } from 'vitest';
import { buildUpdate } from '../live-tracking/tracker';
import type { GpsFix } from '../route-matching';
import { createFreeTracker, freeCurrentPace, freeMovingSeconds, freePause, freeRunOverview, movingSamplesFree, setFreePaused, trackFreeFix } from './free-run';

const T0 = Date.UTC(2026, 11, 16, 0, 0, 0);
// About 1 m of latitude.
const M = 1 / 111_195;

/** A straight run north at `speed` m/s, one fix every 2 s. */
function run(seconds: number, speed: number, from = 0, startMs = T0): GpsFix[] {
  const out: GpsFix[] = [];
  for (let t = 0; t <= seconds; t += 2) out.push({ lat: 10 + (from + speed * t) * M, lon: 106, time: startMs + t * 1000, accuracyMeters: 5 });
  return out;
}

const feed = (fixes: GpsFix[], state = createFreeTracker()) => fixes.reduce((s, f) => trackFreeFix(s, f), state);

describe('free run (no route, "Chạy ngay")', () => {
  it('sums the GPS distance and the moving time, and queues samples with their position', () => {
    const s = feed(run(600, 3));
    expect(s.free!.distanceMeters).toBeGreaterThan(1790);
    expect(s.free!.distanceMeters).toBeLessThan(1810);
    expect(s.free!.movingMs).toBeGreaterThan(595_000);
    expect(s.pending.length).toBeGreaterThan(100);
    expect(s.pending[0]).toMatchObject({ progressMeters: 0 });
    expect(s.pending.at(-1)!.lat).toBeDefined();
    // 3 m/s is 5:33 /km.
    expect(freeCurrentPace(s.free!, T0 + 601_000)).toBeCloseTo(333, -1);
    expect(freeCurrentPace(s.free!, T0 + 700_000)).toBeUndefined();
    const up = buildUpdate(s, T0 + 601_000)!;
    expect(up.moving!.distanceMeters).toBeCloseTo(s.free!.distanceMeters, 0);
    expect(up.moving!.seconds).toBeGreaterThanOrEqual(600);
  });

  it('standing still adds nothing (jitter of a few metres) and pauses on its own', () => {
    const still: GpsFix[] = [];
    for (let t = 0; t <= 120; t += 2) still.push({ lat: 10 + ((t % 4) * 1.5) * M, lon: 106, time: T0 + t * 1000, accuracyMeters: 6 });
    const s = feed(still);
    expect(s.free!.distanceMeters).toBe(0);
    expect(freePause(s.free!, T0 + 121_000)).toBe('AUTO');
    expect(freeMovingSeconds(s.free!, T0 + 121_000)).toBe(0);
  });

  it('a stop in the middle leaves its time out, then counting goes on', () => {
    const a = feed(run(300, 3));
    const stopAt = 300 * 3;
    const stand: GpsFix[] = [];
    for (let t = 302; t <= 400; t += 2) stand.push({ lat: 10 + stopAt * M, lon: 106, time: T0 + t * 1000, accuracyMeters: 5 });
    const b = feed(run(300, 3, stopAt, T0 + 402_000), feed(stand, a));
    expect(b.free!.distanceMeters).toBeGreaterThan(1780);
    expect(b.free!.distanceMeters).toBeLessThan(1810);
    // About 600 s of running, not 700 s.
    expect(b.free!.movingMs / 1000).toBeGreaterThan(585);
    expect(b.free!.movingMs / 1000).toBeLessThan(610);
    const o = freeRunOverview({ startedAt: T0, samples: [...b.pending], movingSeconds: b.free!.movingMs / 1000 });
    expect(o.durationSeconds).toBeCloseTo(b.free!.movingMs / 1000, 3);
    // km 1 runs at 3 m/s: 333 s, not 333 s + the stop.
    expect(o.summary.splits[0]!.pace!.secondsPerKm).toBeGreaterThan(325);
    expect(o.summary.splits[0]!.pace!.secondsPerKm).toBeLessThan(345);
  });

  it('drops a GPS jump and bad accuracy', () => {
    const fixes = run(60, 3);
    fixes.splice(10, 0, { lat: 10.01, lon: 106, time: fixes[9]!.time + 500, accuracyMeters: 5 });
    fixes.splice(12, 0, { lat: 10.02, lon: 106, time: fixes[11]!.time + 500, accuracyMeters: 80 });
    const s = feed(fixes);
    expect(s.free!.distanceMeters).toBeLessThan(200);
    expect(s.free!.droppedJumps).toBe(1);
  });

  it('a manual pause keeps no point and the way back is not counted', () => {
    const a = feed(run(100, 3));
    const paused = setFreePaused(a, true, T0 + 101_000);
    expect(freePause(paused.free!, T0 + 101_000)).toBe('MANUAL');
    const during = feed(run(60, 3, 2000, T0 + 102_000), paused);
    expect(during.free!.distanceMeters).toBe(a.free!.distanceMeters);
    expect(during.lastFix).toBeDefined();
    const resumed = setFreePaused(during, false, T0 + 170_000);
    const after = feed(run(100, 3, 2000, T0 + 172_000), resumed);
    // 300 m + 300 m, not the 1.7 km between the pause and the resume.
    expect(after.free!.distanceMeters).toBeGreaterThan(580);
    expect(after.free!.distanceMeters).toBeLessThan(610);
  });

  it('moving samples take out the stretches that added no distance', () => {
    const out = movingSamplesFree(
      [
        { time: T0 + 5_000, distanceMeters: 0 },
        { time: T0 + 10_000, distanceMeters: 15 },
        { time: T0 + 70_000, distanceMeters: 15 },
        { time: T0 + 75_000, distanceMeters: 30 },
      ],
      T0,
    );
    expect(out.map((s) => s.time - T0)).toEqual([0, 5_000, 5_000, 10_000]);
  });
});
