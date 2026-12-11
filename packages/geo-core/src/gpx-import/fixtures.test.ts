import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGpx } from './parse-gpx';

const read = (name: string) => readFileSync(new URL(`../../fixtures/${name}`, import.meta.url));

describe('FR-040 real fixture: hbs_suoi_da_nam_ho_la_ban.gpx', () => {
  const result = parseGpx(read('hbs_suoi_da_nam_ho_la_ban.gpx'));

  it('AC-009 is accepted as a single track', () => {
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.route.kind).toBe('TRACK');
    expect(result.route.segmentCount).toBe(1);
  });

  it('keeps every point and the elevation that is in the file', () => {
    if (!result.ok) throw new Error('fixture rejected');
    expect(result.route.points).toHaveLength(177);
    expect(result.route.elevation).toEqual({ status: 'FULL', pointsWithElevation: 177 });
    expect(result.route.points[0]).toMatchObject({ lat: 10.514876, lon: 107.118466, ele: 24.25 });
  });
});
