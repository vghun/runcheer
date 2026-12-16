import { describe, expect, it } from 'vitest';
import type { ProgressSample } from './pace';
import { runSummary } from './run-summary';

const T0 = 1_800_000_000_000;
/** Samples every 5 s at the given m/s, continuing from the last sample. */
function leg(from: ProgressSample, seconds: number, mps: number): ProgressSample[] {
  return Array.from({ length: Math.floor(seconds / 5) }, (_, i) => ({ time: from.time + (i + 1) * 5000, progressMeters: from.progressMeters + (i + 1) * 5 * mps }));
}

describe('race result (runSummary, ESTIMATED)', () => {
  it('distance, total time, average pace, each km, and the last 0.1 km at its real length', () => {
    // 3.1 km at 4 m/s (4:10 /km) = 775 s
    const samples = leg({ time: T0, progressMeters: 0 }, 775, 4);
    const r = runSummary(samples, T0);
    expect(r.distanceMeters).toBeCloseTo(3100, 6);
    expect(r.durationSeconds).toBeCloseTo(775, 6);
    expect(r.averagePace!.secondsPerKm).toBeCloseTo(250, 6);
    expect(r.splits).toHaveLength(4);
    expect(r.splits[3]).toMatchObject({ index: 4, partial: true, fromMeters: 3000 });
    expect(r.splits[3]!.toMeters).toBeCloseTo(3100, 6);
    expect(r.splits[3]!.seconds).toBeCloseTo(25, 6); // 100 m in 25 s…
    expect(r.splits[3]!.pace!.secondsPerKm).toBeCloseTo(250, 6); // …is 4:10 /km, not 0:25 /km
  });

  it('marks the fastest and the slowest whole km (the short last one does not count)', () => {
    const k1 = leg({ time: T0, progressMeters: 0 }, 250, 4); // 4:10
    const k2 = leg(k1.at(-1)!, 200, 5); // 3:20
    const k3 = leg(k2.at(-1)!, 400, 2.5); // 6:40
    const end = leg(k3.at(-1)!, 10, 10); // 100 m very fast, partial
    const r = runSummary([...k1, ...k2, ...k3, ...end], T0);
    expect(r.fastestIndex).toBe(2);
    expect(r.slowestIndex).toBe(3);
    expect(r.splits.at(-1)!.partial).toBe(true);
  });

  it('standing still before pressing "Kết thúc" does not stretch the time or the last km', () => {
    const run = leg({ time: T0, progressMeters: 0 }, 300, 4); // 1.2 km in 300 s
    const waiting = Array.from({ length: 24 }, (_, i) => ({ time: run.at(-1)!.time + (i + 1) * 5000, progressMeters: 1200 }));
    const r = runSummary([...run, ...waiting], T0);
    expect(r.durationSeconds).toBeCloseTo(300, 6);
    expect(r.splits[1]!.seconds).toBeCloseTo(50, 6);
  });

  it('kms lost in a GPS gap stay "no data"; no fastest/slowest is made up from them', () => {
    const a = leg({ time: T0, progressMeters: 0 }, 250, 4); // to 1 km
    const jump = { time: a.at(-1)!.time + 600_000, progressMeters: 3500 };
    const r = runSummary([...a, jump, ...leg(jump, 100, 4)], T0);
    expect(r.splits.filter((s) => s.status === 'NO_DATA').map((s) => s.index)).toEqual([2, 3, 4]);
    expect(r.fastestIndex).toBeUndefined(); // only one whole km with data
  });

  it('no progress yet: zero distance, no time, no pace, no kms', () => {
    expect(runSummary([], T0)).toEqual({ distanceMeters: 0, furthestMeters: 0, skipped: [], splits: [] });
    expect(runSummary([{ time: T0 + 5000, progressMeters: 0 }], T0)).toEqual({ distanceMeters: 0, furthestMeters: 0, skipped: [], splits: [] });
  });
});
