import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ranMetersOf } from './award.js';
import { routeLengthMeters, shareNearRoute, skippedMeters, SKIP } from './geo.js';
import type { SessionRecord } from '../sessions/types.js';

// geo-core is TypeScript source outside this package: loaded by Vitest only (the API build never imports it).
const GEO_CORE = new URL('../../../../packages/geo-core/src/index.ts', import.meta.url).href;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const geo: any = await import(/* @vite-ignore */ GEO_CORE);
const FIXTURE = new URL('../../../../packages/geo-core/fixtures/hbs_suoi_da_nam_ho_la_ban.gpx', import.meta.url);

describe('API distance checks give the same numbers as geo-core', () => {
  const parsed = geo.parseGpx(readFileSync(FIXTURE, 'utf8'));
  const points: { lat: number; lon: number }[] = parsed.route.points;

  it('route length on the sample GPX', () => {
    expect(points.length).toBeGreaterThan(100);
    const core: number[] = geo.cumulativeDistancesMeters(points);
    expect(routeLengthMeters(points)).toBeCloseTo(core[core.length - 1]!, 6);
  });

  it('share of a track near the route, on and beside the sample GPX', () => {
    const shifted = points.map((p) => ({ lat: p.lat + 0.0004, lon: p.lon }));
    const every7 = points.filter((_, i) => i % 7 === 0);
    for (const track of [every7, shifted, shifted.slice(0, 50)]) {
      for (const near of [20, 50]) expect(shareNearRoute(track, every7, near)).toBe(geo.shareNearRoute(track, every7, near));
    }
  });

  it('skipped metres and their proposed values, on runs that turn back, lose GPS or snap at a corner', () => {
    expect(SKIP).toEqual(geo.DEFAULT_SKIP_CONFIG);
    const T0 = 1_800_000_000_000;
    const build = (legs: Array<[number, number] | ['jump', number]>) => {
      const out: { time: number; progressMeters: number }[] = [];
      let t = T0;
      let m = 0;
      for (const leg of legs) {
        if (leg[0] === 'jump') {
          m = leg[1];
          t += 5000;
          out.push({ time: t, progressMeters: m });
          continue;
        }
        const [meters, secs] = leg;
        for (let i = 1; i <= secs / 5; i++) out.push({ time: t + i * 5000, progressMeters: m + (meters * i * 5) / secs });
        t += secs * 1000;
        m += meters;
      }
      return out;
    };
    const runs = [
      build([[6000, 1800], [0, 180], ['jump', 7500], [1500, 450]]),
      build([[5000, 1500], ['jump', 5300], [500, 150], [0, 60], ['jump', 6400], [3000, 900]]),
      build([[2000, 600], ['jump', 2150], [1000, 300]]),
      build([['jump', 600], [2000, 600]]),
      build([[3000, 900]]),
    ];
    for (const r of runs) expect(skippedMeters(r, T0)).toBeCloseTo(geo.skippedMeters(geo.skippedSections(r, T0)), 6);
    expect(skippedMeters(runs[0]!, T0)).toBeGreaterThan(800);
    // The award counts an app run without its skipped part: 9 km reached, about 0.9 km of it not run.
    const ran = ranMetersOf({ source: 'APP', startedAt: T0, samples: runs[0]! } as unknown as SessionRecord);
    expect(ran).toBeCloseTo(9000 - skippedMeters(runs[0]!, T0), 6);
    expect(ran).toBeLessThan(9000 * 0.95);
  });
});
