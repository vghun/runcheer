import { describe, expect, it } from 'vitest';
import type { ProgressSample } from '../pace/pace';
import { bestEffort, newRecordsOf, personalRecords, recordsByRun, recordTime, runEfforts, type RecordRun } from './records';

const T0 = Date.UTC(2026, 11, 1, 0, 0, 0);

/** Samples every 10 s at the given pace (s/km) for each km in turn. */
function run(pacesPerKm: number[], stepSeconds = 10): ProgressSample[] {
  const out: ProgressSample[] = [{ time: T0, progressMeters: 0 }];
  let t = T0;
  let d = 0;
  for (const pace of pacesPerKm) {
    const end = d + 1000;
    while (d < end - 1e-9) {
      const step = Math.min((stepSeconds / pace) * 1000, end - d);
      t += (step / 1000) * pace * 1000;
      d += step;
      out.push({ time: Math.round(t), progressMeters: d });
    }
  }
  return out;
}

const rec = (id: string, startedAt: number, samples: ProgressSample[], source: 'FILE' | 'ESTIMATED' = 'ESTIMATED'): RecordRun => {
  const shift = startedAt - T0;
  const s = samples.map((x) => ({ time: x.time + shift, progressMeters: x.progressMeters }));
  const last = s[s.length - 1]!;
  return { sessionId: id, startedAt, source, samples: s, distanceMeters: last.progressMeters, durationSeconds: (last.time - startedAt) / 1000 };
};

describe('records: best efforts and personal records (PR, 14/12/2026)', () => {
  it('finds the fastest 5 km inside a 10 km run, in its second half', () => {
    const s = run([360, 360, 360, 360, 360, 300, 300, 300, 300, 300]);
    const b = bestEffort(s, 5000)!;
    expect(b.seconds).toBeCloseTo(1500, 0);
    expect(b.fromMeters).toBeCloseTo(5000, 0);
  });

  it('a stretch that straddles km marks is found too', () => {
    const s = run([400, 300, 300, 400]);
    expect(bestEffort(s, 2000)!.seconds).toBeCloseTo(600, 0);
    expect(bestEffort(s, 1000)!.seconds).toBeCloseTo(300, 0);
  });

  it('never spans a gap in the data (FR rule: no filling in)', () => {
    const s = run([300, 300, 300]);
    // GPS lost for 3 minutes around km 1.5: no 2 km stretch without a break.
    const i = s.findIndex((x) => x.progressMeters >= 1500);
    const gapped = s.map((x, k) => (k >= i ? { time: x.time + 180_000, progressMeters: x.progressMeters } : x));
    expect(bestEffort(gapped, 2000)).toBeUndefined();
    expect(bestEffort(gapped, 1000)!.seconds).toBeCloseTo(300, 0);
  });

  it('a jump along the route (km 0.8 to 2.6) breaks the data as well', () => {
    const s = run([300, 300, 300]).filter((x) => x.progressMeters <= 800 || x.progressMeters >= 2600);
    expect(bestEffort(s, 1000)).toBeUndefined();
  });

  it('leaves out a stretch faster than 2:00 /km (unbelievable data)', () => {
    const s = run([100, 300]);
    expect(bestEffort(s, 1000)!.seconds).toBeGreaterThanOrEqual(120);
  });

  it('a run shorter than a distance has no effort for it; the longest run is its distance', () => {
    const r = rec('a', T0, run([300, 300, 300]));
    const e = runEfforts(r);
    expect(e.map((x) => x.key)).toEqual(['1K', 'LONGEST']);
    expect(e[1]!.meters).toBeCloseTo(3000, 0);
  });

  it('a watch pause does not count in a stretch (moving time, as the watch does)', () => {
    const s = run([300, 300]);
    const i = s.findIndex((x) => x.progressMeters >= 500);
    const paused = s.map((x, k) => (k >= i ? { time: x.time + 60_000, progressMeters: x.progressMeters } : x));
    const r: RecordRun = { sessionId: 'w', startedAt: T0, source: 'FILE', samples: paused, distanceMeters: 2000, timerSeconds: 600 };
    const oneK = runEfforts(r).find((e) => e.key === '1K')!;
    expect(oneK.seconds).toBeCloseTo(300, 0);
  });

  it('personal records keep the best of each, with its source; ties keep the earlier run', () => {
    const a = rec('a', T0, run([300, 300, 300, 300, 300]), 'FILE');
    const b = rec('b', T0 + 86_400_000, run([290, 320, 320, 320, 320]));
    const c = rec('c', T0 + 2 * 86_400_000, run([300, 300, 300, 300, 300]));
    const pr = personalRecords([c, b, a]);
    expect(pr['1K']!.sessionId).toBe('b');
    expect(pr['5K']!.sessionId).toBe('a');
    expect(pr['5K']!.source).toBe('FILE');
    expect(pr['10K']).toBeUndefined();
    expect(pr.LONGEST!.sessionId).toBe('a');
  });

  it('new records compare with earlier runs only; the first run reaching a distance is a record without a previous one', () => {
    const a = rec('a', T0, run([320, 320, 320]));
    const b = rec('b', T0 + 86_400_000, run([300, 330, 330, 330, 330]));
    const fresh = newRecordsOf(b, [a, b]);
    const keys = fresh.map((r) => r.effort.key);
    expect(keys).toContain('1K');
    expect(keys).toContain('5K');
    expect(keys).toContain('LONGEST');
    expect(fresh.find((r) => r.effort.key === '1K')!.previous!.sessionId).toBe('a');
    expect(fresh.find((r) => r.effort.key === '5K')!.previous).toBeUndefined();
    // a later, slower run sets nothing.
    const c = rec('c', T0 + 2 * 86_400_000, run([400]));
    expect(newRecordsOf(c, [a, b, c])).toEqual([]);
  });

  it('recordsByRun gives the same records as newRecordsOf for every run of a history', () => {
    const day = 86_400_000;
    const runs = [
      rec('a', T0, run([330, 330])),
      rec('b', T0 + day, run([300, 300, 300, 300, 300])),
      rec('c', T0 + 2 * day, run([400])),
      rec('d', T0 + 3 * day, run([290, 310, 320, 330, 340, 350])),
      // Same start as d: not compared with it.
      rec('e', T0 + 3 * day, run([280])),
    ];
    const all = recordsByRun([...runs].reverse());
    for (const r of runs) expect(all.get(r.sessionId)).toEqual(newRecordsOf(r, runs));
    expect(all.get('c')).toEqual([]);
    expect(all.get('a')!.every((x) => x.previous === undefined)).toBe(true);
  });

  it('formats record times', () => {
    expect(recordTime(1450.4)).toBe('24:10');
    expect(recordTime(6125)).toBe('1:42:05');
  });
});
