import { describe, expect, it } from 'vitest';
import { cumulativeDistancesMeters } from '../route-metrics/cumulative-distance';
import { runMap } from './run-map';
import { runSummary } from './run-summary';

// A straight route north, about 5 km, a point every ~111 m.
const route = Array.from({ length: 46 }, (_, i) => ({ lat: 21 + i * 0.001, lon: 105 }));
const total = cumulativeDistancesMeters(route).at(-1)!;

describe('runMap', () => {
  it('draws the covered part and a mark at each km with its pace', () => {
    const t0 = 1_800_000_000_000;
    // km1 5:00, km2 4:30, km3 6:00, then 0.15 km; a sample every 5 s.
    const legs: Array<[number, number]> = [[1000, 300], [1000, 270], [1000, 360], [150, 45]];
    const samples = [];
    let t = t0;
    let m = 0;
    for (const [meters, secs] of legs) {
      for (let i = 1; i <= secs / 5; i++) samples.push({ time: t + i * 5000, progressMeters: m + (meters * i * 5) / secs });
      t += secs * 1000;
      m += meters;
    }
    const summary = runSummary(samples, t0);
    const map = runMap(route, summary);
    expect(map.marks.map((k) => k.label)).toEqual(['Km 1 · 5:00', 'Km 2 · 4:30', 'Km 3 · 6:00', 'Km 4 · 5:00']);
    expect(map.marks.map((k) => k.tone)).toEqual(['NORMAL', 'FAST', 'SLOW', 'NORMAL']);
    // Km 1 ends 1 km north of the start (~0.009 degrees).
    expect(map.marks[0]!.lat).toBeCloseTo(21 + 1000 / 111_195, 3);
    // The covered line stops at 3.15 km, well before the end of the route.
    const end = map.done.at(-1)!;
    expect(end.lat).toBeCloseTo(21 + 3150 / 111_195, 3);
    expect(map.done[0]).toEqual(route[0]);
    expect(total).toBeGreaterThan(4900);
  });

  it('marks a km without data, and draws nothing before any progress', () => {
    const map = runMap(route, { distanceMeters: 2000, splits: [
      { index: 1, fromMeters: 0, toMeters: 1000, partial: false, status: 'NO_DATA' },
      { index: 2, fromMeters: 1000, toMeters: 2000, partial: false, status: 'OK', seconds: 300, pace: { secondsPerKm: 300, source: 'ESTIMATED' } as never },
    ] });
    expect(map.marks.map((k) => [k.label, k.tone])).toEqual([['Km 1 · không đủ dữ liệu', 'NO_DATA'], ['Km 2 · 5:00', 'NORMAL']]);
    expect(runMap(route, { distanceMeters: 0, splits: [] })).toEqual({ done: [], marks: [], skipped: [] });
  });
});
