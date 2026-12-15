import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { routeLengthMeters, shareNearRoute } from './geo.js';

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
});
