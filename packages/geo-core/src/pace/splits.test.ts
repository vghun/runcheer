import { describe, expect, it } from 'vitest';
import type { ProgressSample } from './pace';
import { kmSplits } from './splits';

/** One sample every `every` seconds at `mps` metres a second, from t = 0 (progress 0) for `seconds`. */
const run = (seconds: number, mps: number, every = 5, t0 = 0, m0 = 0): ProgressSample[] =>
  Array.from({ length: Math.floor(seconds / every) }, (_, i) => ({ time: t0 + (i + 1) * every * 1000, progressMeters: m0 + (i + 1) * every * mps }));

describe('FR-052 pace per km (kmSplits)', () => {
  it('a steady runner has the same pace every km, plus the unfinished km', () => {
    const splits = kmSplits(run(1500, 3.2), 0); // 4,8 km at 3,2 m/s (5:12 /km)
    expect(splits).toHaveLength(5);
    for (const s of splits.slice(0, 4)) {
      expect(s.status).toBe('OK');
      expect(s.partial).toBe(false);
      expect(s.pace!.secondsPerKm).toBeCloseTo(312.5, 5);
    }
    expect(splits[4]).toMatchObject({ index: 5, partial: true, fromMeters: 4000, toMeters: 4800 });
    expect(splits[4]!.pace!.secondsPerKm).toBeCloseTo(312.5, 5);
  });

  it('reads each km from the moment the mark was crossed (between two samples)', () => {
    // 1st km at 4 m/s (250 s), 2nd at 2.5 m/s (400 s); samples every 7 s so marks fall between samples.
    const fast = run(250, 4, 7);
    const lastFast = fast[fast.length - 1]!;
    const slow = run(420, 2.5, 7, lastFast.time, lastFast.progressMeters);
    const splits = kmSplits([...fast, ...slow], 0);
    // Fast samples reach 980 m at 245 s; the last 20 m are at 2.5 m/s: the mark is crossed at 253 s.
    expect(splits[0]!.seconds).toBeCloseTo(253, 5);
    expect(splits[1]!.seconds).toBeGreaterThan(380);
    expect(splits[1]!.seconds).toBeLessThan(420);
  });

  it('a GPS jump (km 6.8 to 9.5) leaves the marks inside it without data, never guessed', () => {
    const before = run(2125, 3.2); // to 6,8 km
    const t = before[before.length - 1]!.time + 600_000;
    const after = run(300, 3.2, 5, t, 9500);
    const splits = kmSplits([...before, { time: t, progressMeters: 9500 }, ...after], 0);
    expect(splits.slice(0, 6).every((s) => s.status === 'OK')).toBe(true);
    expect(splits[6]).toMatchObject({ index: 7, status: 'NO_DATA' }); // ends at the unknown 7 km mark
    expect(splits[7]).toMatchObject({ index: 8, status: 'NO_DATA' });
    expect(splits[8]).toMatchObject({ index: 9, status: 'NO_DATA' });
    expect(splits[9]).toMatchObject({ index: 10, status: 'NO_DATA' }); // starts at the unknown 9 km mark
    expect(splits[10]).toMatchObject({ index: 11, status: 'OK' });
    expect(splits[6]!.pace).toBeUndefined();
  });

  it('a run started away from the start line has no data for the kms before it', () => {
    const splits = kmSplits(run(400, 3, 5, 0, 2500), 0);
    expect(splits[0]!.status).toBe('NO_DATA');
    expect(splits[1]!.status).toBe('NO_DATA');
    expect(splits[2]!.status).toBe('NO_DATA'); // 2-3 km: the 2 km mark is unknown
    expect(splits[3]!.status).toBe('OK');
  });

  it('nothing before the first sample, nothing for a short unfinished km', () => {
    expect(kmSplits([], 0)).toEqual([]);
    expect(kmSplits(run(20, 3), 0)).toEqual([]); // 60 m
    expect(kmSplits(run(345, 3), 0)).toHaveLength(1); // 1035 m: the 35 m left is not shown
  });

  it('ignores samples from before the start', () => {
    const early = { time: -60_000, progressMeters: 0 };
    expect(kmSplits([early, ...run(400, 3.2)], 0)[0]!.pace!.secondsPerKm).toBeCloseTo(312.5, 5);
  });
});
