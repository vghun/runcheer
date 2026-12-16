import { describe, expect, it } from 'vitest';
import { runMap } from './run-map';
import { runSummary } from './run-summary';
import { skippedNotice, skippedSections, skippedText } from './skipped';
import type { ProgressSample } from './pace';

const T0 = 1_800_000_000_000;
const SPEED = 1000 / 300; // 5:00 /km

/** Samples every 5 s: legs of [metres to add, seconds]; 0 metres = standing (or running back on a shared stretch). */
function run(legs: Array<[number, number]>, opts: { jumpTo?: Map<number, number>; silent?: Set<number> } = {}): ProgressSample[] {
  const out: ProgressSample[] = [];
  let t = T0;
  let m = 0;
  legs.forEach(([meters, secs], leg) => {
    if (opts.jumpTo?.has(leg)) {
      m = opts.jumpTo.get(leg)!;
      t += 5000;
      out.push({ time: t, progressMeters: m });
      return;
    }
    for (let i = 1; i <= secs / 5; i++) {
      if (!opts.silent?.has(leg)) out.push({ time: t + i * 5000, progressMeters: m + (meters * i * 5) / secs });
    }
    t += secs * 1000;
    m += meters;
  });
  if (opts.silent?.size) out.push({ time: t + 5000, progressMeters: m });
  return out;
}

describe('skipped parts of the route (long run 13/12: turned back before the turn-around)', () => {
  // 6 km at 5:00, three minutes going nowhere along the route, a jump to km 7.5, then on to km 9 at 5:00.
  const turnedBack = run([[6000, 1800], [0, 180], [0, 0], [1500, 450]], { jumpTo: new Map([[2, 7500]]) });

  it('finds the jump that is faster than the Runner can run, and how much of it was not run', () => {
    const s = skippedSections(turnedBack, T0);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ fromMeters: 6000, toMeters: 7500 });
    // 1.5 km less what 3 min 5 s at 5:00 /km covers (~617 m).
    expect(s[0]!.notRunMeters).toBeCloseTo(1500 - SPEED * 185, 0);
    expect(skippedText(s)).toBe('Bỏ qua km 6–7,5');
    expect(skippedNotice(s)).toBe('Bỏ qua km 6–7,5: khoảng 0,9 km tuyến không chạy qua (quay đầu sớm hoặc đi đường khác, GPS vẫn có). Cự ly và pace không tính phần này.');
    expect(skippedNotice([])).toBeUndefined();
  });

  it('lost GPS is not a skip: the Runner kept their own speed through the gap', () => {
    const lost = run([[3000, 900], [1000, 300], [1000, 300]], { silent: new Set([1]) });
    expect(skippedSections(lost, T0)).toEqual([]);
    const summary = runSummary(lost, T0);
    expect(summary.skipped).toEqual([]);
    expect(summary.splits[3]!.status).toBe('NO_DATA');
  });

  it('a short snap (a corner, GPS noise) is not a skip; neither is running fast', () => {
    const corner = run([[2000, 600], [0, 0], [1000, 300]], { jumpTo: new Map([[1, 2150]]) });
    expect(skippedSections(corner, T0)).toEqual([]);
    expect(skippedSections(run([[3000, 540]]), T0)).toEqual([]); // 3:00 /km all along
  });

  it('a jump before there is a recent speed is judged against 2:00 /km', () => {
    const early = run([[0, 0], [2000, 600]], { jumpTo: new Map([[0, 600]]) });
    expect(skippedSections(early, T0)).toMatchObject([{ fromMeters: 0, toMeters: 600 }]);
  });

  it('the run leaves the skipped part out of its distance and pace; the kms around it show as skipped', () => {
    const summary = runSummary(turnedBack, T0);
    expect(summary.furthestMeters).toBe(9000);
    expect(summary.distanceMeters).toBeCloseTo(9000 - (1500 - SPEED * 185), 0);
    expect(summary.averagePace!.secondsPerKm).toBeCloseTo((summary.durationSeconds! / summary.distanceMeters) * 1000, 6);
    expect(summary.splits.map((s) => s.status)).toEqual(['OK', 'OK', 'OK', 'OK', 'OK', 'OK', 'SKIPPED', 'SKIPPED', 'OK']);
    // A watch's own distance never skips.
    expect(runSummary(turnedBack, T0, { skips: false }).skipped).toEqual([]);
  });

  it('the map draws the skipped part along the route with its length, and marks its kms', () => {
    const route = Array.from({ length: 101 }, (_, i) => ({ lat: 21 + i * 0.001, lon: 105 })); // ~11 km north
    const map = runMap(route, runSummary(turnedBack, T0));
    expect(map.skipped).toHaveLength(1);
    expect(map.skipped[0]!.label).toBe('Bỏ qua 0,9 km');
    expect(map.skipped[0]!.line[0]!.lat).toBeCloseTo(21 + 6000 / 111_195, 3);
    expect(map.skipped[0]!.line.at(-1)!.lat).toBeCloseTo(21 + 7500 / 111_195, 3);
    expect(map.marks.filter((k) => k.tone === 'SKIPPED').map((k) => k.label)).toEqual(['Km 7 · có đoạn bỏ qua', 'Km 8 · có đoạn bỏ qua']);
  });
});
