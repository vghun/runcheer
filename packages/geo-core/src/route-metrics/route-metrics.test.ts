import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGpx } from '../gpx-import';
import { haversineMeters } from '../shared/haversine';
import { analyzeRoute } from './analyze-route';
import { cumulativeDistancesMeters } from './cumulative-distance';

describe('FR-041 cumulativeDistancesMeters', () => {
  it('returns an empty array for no points and [0] for one point', () => {
    expect(cumulativeDistancesMeters([])).toEqual([]);
    expect(cumulativeDistancesMeters([{ lat: 10, lon: 107 }])).toEqual([0]);
  });

  it('starts at 0 and adds each step along the route', () => {
    const pts = [
      { lat: 0, lon: 0 },
      { lat: 0.001, lon: 0 },
      { lat: 0.002, lon: 0 },
    ];
    const d = cumulativeDistancesMeters(pts);
    const step = haversineMeters(pts[0]!, pts[1]!);
    expect(d[0]).toBe(0);
    expect(d[1]).toBeCloseTo(step, 6);
    expect(d[2]).toBeCloseTo(2 * step, 6);
  });

  it('counts the way there and back (it is distance travelled, not displacement)', () => {
    const d = cumulativeDistancesMeters([
      { lat: 0, lon: 0 },
      { lat: 0.01, lon: 0 },
      { lat: 0, lon: 0 },
    ]);
    expect(d[2]).toBeCloseTo(2 * d[1]!, 6);
  });

  it('never decreases', () => {
    const d = cumulativeDistancesMeters([
      { lat: 10, lon: 107 },
      { lat: 10, lon: 107 },
      { lat: 10.001, lon: 107.001 },
    ]);
    for (let i = 1; i < d.length; i++) expect(d[i]!).toBeGreaterThanOrEqual(d[i - 1]!);
    expect(d[1]).toBe(0);
  });
});

describe('FR-041 analyzeRoute', () => {
  const gpx = `<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>
    <trkpt lat="10" lon="107"><ele>5</ele></trkpt>
    <trkpt lat="10.001" lon="107"/>
    <trkpt lat="10.002" lon="107"><ele>9</ele></trkpt></trkseg></trk></gpx>`;

  it('adds distanceMeters to each point and keeps the imported data untouched', () => {
    const parsed = parseGpx(gpx);
    if (!parsed.ok) throw new Error('rejected');
    const route = analyzeRoute(parsed.route);
    expect(route.points.map((p) => p.distanceMeters)).toEqual(cumulativeDistancesMeters(parsed.route.points));
    expect(route.totalDistanceMeters).toBe(route.points[2]!.distanceMeters);
    expect(route.points[1]!.ele).toBeUndefined();
    expect(route.elevation).toEqual(parsed.route.elevation);
    expect(route.dataSource).toBe('ROUTE');
    expect(parsed.route.points[0]).not.toHaveProperty('distanceMeters');
  });
});

describe('FR-041 real fixture: hbs_suoi_da_nam_ho_la_ban.gpx', () => {
  it('has 177 cumulative distances that match an independent sum of steps', () => {
    const parsed = parseGpx(readFileSync(new URL('../../fixtures/hbs_suoi_da_nam_ho_la_ban.gpx', import.meta.url)));
    if (!parsed.ok) throw new Error('fixture rejected');
    const route = analyzeRoute(parsed.route);
    expect(route.points).toHaveLength(177);
    expect(route.points[0]!.distanceMeters).toBe(0);
    let sum = 0;
    for (let i = 1; i < route.points.length; i++) {
      sum += haversineMeters(route.points[i - 1]!, route.points[i]!);
      expect(route.points[i]!.distanceMeters).toBeGreaterThanOrEqual(route.points[i - 1]!.distanceMeters);
    }
    expect(route.totalDistanceMeters).toBeCloseTo(sum, 6);  });
});
