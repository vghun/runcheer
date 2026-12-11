import { describe, expect, it } from 'vitest';
import { averagePace, currentPace, formatPace, type ProgressSample } from './pace';

/** A runner at a steady 3 m/s (5:33 /km), one sample a second, from t = 0. */
const steady = (seconds: number): ProgressSample[] => Array.from({ length: seconds + 1 }, (_, i) => ({ time: i * 1000, progressMeters: i * 3 }));

describe('FR-052 pace', () => {
  it('current pace comes from the last minute only', () => {
    const slow = steady(300).map((s) => s); // 3 m/s all along
    const samples = [...slow, ...Array.from({ length: 60 }, (_, i) => ({ time: 301_000 + i * 1000, progressMeters: 900 + 3 + (i + 1) * 5 }))];
    const now = samples.at(-1)!.time;
    expect(currentPace(samples, now)!.secondsPerKm).toBeCloseTo(200, -1); // about 5 m/s = 3:20 /km
    expect(averagePace(samples, 0)!.secondsPerKm).toBeGreaterThan(200);
    expect(averagePace(samples, 0)!.secondsPerKm).toBeLessThan(333);
  });

  it('a steady runner has the same current and average pace', () => {
    const s = steady(120);
    expect(currentPace(s, 120_000)!.secondsPerKm).toBeCloseTo(333.33, 1);
    expect(averagePace(s, 0)!.secondsPerKm).toBeCloseTo(333.33, 1);
    expect(formatPace(currentPace(s, 120_000)!)).toBe('5:33 /km');
  });

  it('gives no current pace when stopped, when data is old, or when there is too little', () => {
    const stopped: ProgressSample[] = Array.from({ length: 90 }, (_, i) => ({ time: i * 1000, progressMeters: 500 + (i % 2) }));
    expect(currentPace(stopped, 89_000)).toBeUndefined();
    expect(currentPace(steady(120), 120_000 + 31_000)).toBeUndefined(); // 31 s old
    expect(currentPace(steady(120), 120_000 + 30_000)).toBeDefined();
    expect(currentPace([], 0)).toBeUndefined();
    expect(currentPace([{ time: 0, progressMeters: 0 }], 0)).toBeUndefined();
  });

  it('average pace needs enough distance and counts the time before the first movement', () => {
    expect(averagePace(steady(10), 0)).toBeUndefined(); // 30 m
    const delayed = steady(120).map((s) => ({ time: s.time + 60_000, progressMeters: s.progressMeters }));
    expect(averagePace(delayed, 0)!.secondsPerKm).toBeGreaterThan(333.33);
    expect(averagePace(steady(120), 200_000)).toBeUndefined(); // started after the last sample
  });

  it('formats minutes and padded seconds', () => {
    expect(formatPace({ secondsPerKm: 300 })).toBe('5:00 /km');
    expect(formatPace({ secondsPerKm: 359.6 })).toBe('6:00 /km');
    expect(formatPace({ secondsPerKm: 65 })).toBe('1:05 /km');
  });
});
