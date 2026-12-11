import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveElevation } from '../elevation';
import { parseGpx } from '../gpx-import';
import { analyzeRoute } from '../route-metrics/analyze-route';
import { computeRouteStats, type ElevationStats, type RouteStats } from '../route-metrics/route-stats';
import { DEFAULT_TERRAIN_CONFIG } from './config';
import { segmentTerrain } from './segment-terrain';

/** Build an AVAILABLE RouteStats from [lengthMeters, gradePercent] pieces, a point every 10 m. */
function statsFromGrades(pieces: Array<[number, number]>, start = 100): RouteStats {
  const profile = [{ distanceMeters: 0, rawMeters: start, smoothedMeters: start }];
  let d = 0;
  let e = start;
  for (const [length, grade] of pieces) {
    for (let k = 0; k < length / 10; k++) {
      d += 10;
      e += (10 * grade) / 100;
      profile.push({ distanceMeters: d, rawMeters: e, smoothedMeters: e });
    }
  }
  const elevation: ElevationStats = {
    status: 'AVAILABLE',
    source: 'GPX',
    gainMeters: 0,
    lossMeters: 0,
    highestMeters: 0,
    lowestMeters: 0,
    profile,
  };
  return { dataSource: 'ROUTE', totalDistanceMeters: d, elevation };
}

function segments(stats: RouteStats, config = {}) {
  const result = segmentTerrain(stats, config);
  if (result.status !== 'AVAILABLE') throw new Error(result.message);
  return result.segments;
}

describe('FR-044 segmentTerrain', () => {
  it('splits a route into the five types with the default thresholds', () => {
    const segs = segments(
      statsFromGrades([
        [1000, 0],
        [1000, 5],
        [1000, 10],
        [1000, -5],
        [1000, -10],
      ]),
    );
    expect(segs.map((s) => s.type)).toEqual(['FLAT', 'UPHILL', 'STEEP_UPHILL', 'DOWNHILL', 'STEEP_DOWNHILL']);
    expect(segs.map((s) => s.startMeters)).toEqual([0, 1000, 2000, 3000, 4000]);
    expect(segs.map((s) => s.endMeters)).toEqual([1000, 2000, 3000, 4000, 5000]);
  });

  it('gives each segment its start/end elevation, change and average grade', () => {
    const [flat, up] = segments(statsFromGrades([[1000, 0], [1000, 5]]));
    expect(flat).toMatchObject({ startElevationMeters: 100, endElevationMeters: 100, elevationChangeMeters: 0, lengthMeters: 1000 });
    expect(up!.startElevationMeters).toBeCloseTo(100, 6);
    expect(up!.endElevationMeters).toBeCloseTo(150, 6);
    expect(up!.elevationChangeMeters).toBeCloseTo(50, 6);
    expect(up!.averageGradePercent).toBeCloseTo(5, 6);
  });

  it('uses 2% and 8% as the class boundaries (just below is the lower class, just above the higher)', () => {
    expect(segments(statsFromGrades([[1000, 1.99]]))[0]!.type).toBe('FLAT');
    expect(segments(statsFromGrades([[1000, 2.01]]))[0]!.type).toBe('UPHILL');
    expect(segments(statsFromGrades([[1000, 7.99]]))[0]!.type).toBe('UPHILL');
    expect(segments(statsFromGrades([[1000, 8.01]]))[0]!.type).toBe('STEEP_UPHILL');
    expect(segments(statsFromGrades([[1000, -8.01]]))[0]!.type).toBe('STEEP_DOWNHILL');
    expect(segments(statsFromGrades([[1000, -2.01]]))[0]!.type).toBe('DOWNHILL');
  });

  it('merges a segment shorter than 200 m into its neighbour and re-classifies it', () => {
    // 1 km flat, a 100 m steep bump (+10 m), 1 km flat: the bump is absorbed.
    const segs = segments(statsFromGrades([[1000, 0], [100, 10], [1000, 0]]));
    expect(segs).toHaveLength(1);
    expect(segs[0]).toMatchObject({ type: 'FLAT', startMeters: 0, endMeters: 2100 });
  });

  it('keeps a real climb that is longer than the minimum', () => {
    const segs = segments(statsFromGrades([[1000, 0], [300, 10], [1000, 0]]));
    expect(segs.map((s) => s.type)).toEqual(['FLAT', 'STEEP_UPHILL', 'FLAT']);
  });

  it('lets the thresholds be configured', () => {
    const stats = statsFromGrades([[1000, 5]]);
    expect(segments(stats, { steepMinGradePercent: 4 })[0]!.type).toBe('STEEP_UPHILL');
    expect(segments(stats, { flatMaxGradePercent: 6 })[0]!.type).toBe('FLAT');
  });

  it('covers the whole route without gaps or overlaps', () => {
    const stats = statsFromGrades([[730, 3], [410, -9], [95, 1], [1200, 6], [333, 0]]);
    const segs = segments(stats);
    expect(segs[0]!.startMeters).toBe(0);
    for (let i = 1; i < segs.length; i++) expect(segs[i]!.startMeters).toBe(segs[i - 1]!.endMeters);
    expect(segs.at(-1)!.endMeters).toBeCloseTo(stats.elevation.status === 'AVAILABLE' ? stats.elevation.profile.at(-1)!.distanceMeters : 0, 6);
    for (const s of segs.slice(0, -1)) expect(s.lengthMeters).toBeGreaterThanOrEqual(DEFAULT_TERRAIN_CONFIG.minSegmentMeters);
  });

  it('does not segment when elevation is unavailable', () => {
    const stats: RouteStats = { dataSource: 'ROUTE', totalDistanceMeters: 1000, elevation: { status: 'UNAVAILABLE', message: 'Không có dữ liệu độ cao' } };
    expect(segmentTerrain(stats)).toMatchObject({ status: 'UNAVAILABLE', reason: 'ELEVATION_UNAVAILABLE', message: 'Không có dữ liệu độ cao' });
  });

  it('does not segment when elevation is unreliable, and says why', () => {
    const stats: RouteStats = {
      dataSource: 'ROUTE',
      totalDistanceMeters: 1000,
      elevation: {
        status: 'UNRELIABLE',
        source: 'GPX',
        reasons: [{ code: 'MANY_ZERO_VALUES', message: 'Nhiều điểm bằng 0 m.' }],
        profile: [],
      },
    };
    const result = segmentTerrain(stats);
    expect(result).toMatchObject({ status: 'UNAVAILABLE', reason: 'ELEVATION_UNRELIABLE' });
    expect(result.status === 'UNAVAILABLE' && result.message).toContain('Nhiều điểm bằng 0 m.');
  });
});

describe('FR-044 real fixture: hbs_suoi_da_nam_ho_la_ban.gpx', () => {
  it('covers the whole route and every segment matches its own grade', async () => {
    const parsed = parseGpx(readFileSync(new URL('../../fixtures/hbs_suoi_da_nam_ho_la_ban.gpx', import.meta.url)));
    if (!parsed.ok) throw new Error('fixture rejected');
    const route = analyzeRoute(parsed.route);
    const stats = computeRouteStats(await resolveElevation(route));
    const segs = segments(stats);
    expect(segs[0]!.startMeters).toBe(0);
    expect(segs.at(-1)!.endMeters).toBeCloseTo(route.totalDistanceMeters, 6);
    for (let i = 1; i < segs.length; i++) expect(segs[i]!.startMeters).toBe(segs[i - 1]!.endMeters);
    for (const s of segs) {
      const abs = Math.abs(s.averageGradePercent);
      if (s.type === 'FLAT') expect(abs).toBeLessThan(2);
      else if (s.type.startsWith('STEEP')) expect(abs).toBeGreaterThanOrEqual(8);
      else {
        expect(abs).toBeGreaterThanOrEqual(2);
        expect(abs).toBeLessThan(8);
      }
    }
  });
});
