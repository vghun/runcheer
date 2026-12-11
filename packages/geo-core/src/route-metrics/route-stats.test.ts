import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveElevation, type ElevationProvider } from '../elevation';
import { parseGpx } from '../gpx-import';
import { analyzeRoute, type AnalyzedRoute } from './analyze-route';
import { computeRouteStats } from './route-stats';

function routeFrom(points: Array<{ lat: number; ele?: number }>): AnalyzedRoute {
  const body = points.map((p) => `<trkpt lat="${p.lat}" lon="107">${p.ele === undefined ? '' : `<ele>${p.ele}</ele>`}</trkpt>`).join('');
  const parsed = parseGpx(`<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${body}</trkseg></trk></gpx>`);
  if (!parsed.ok) throw new Error(parsed.errors.map((e) => e.message).join(' | '));
  return analyzeRoute(parsed.route);
}

// 0.0001 degree of latitude is about 11 m, so these points are spaced about 11 m apart.
const lat = (i: number) => 10 + i * 0.0001;
const noSmoothing = { smoothingWindowMeters: 0 };

describe('FR-042 computeRouteStats', () => {
  it('AC-009 reports D+, D-, highest and lowest from a GPX with elevation', async () => {
    const eles = [100, 105, 110, 115, 120, 115, 110, 105, 100, 95];
    const route = routeFrom(eles.map((ele, i) => ({ lat: lat(i), ele })));
    const stats = computeRouteStats(await resolveElevation(route), noSmoothing);
    expect(stats.dataSource).toBe('ROUTE');
    expect(stats.totalDistanceMeters).toBeCloseTo(route.totalDistanceMeters, 6);
    if (stats.elevation.status !== 'AVAILABLE') throw new Error(stats.elevation.status);
    expect(stats.elevation.source).toBe('GPX');
    expect(stats.elevation.gainMeters).toBe(20);
    expect(stats.elevation.lossMeters).toBe(25);
    expect(stats.elevation.highestMeters).toBe(120);
    expect(stats.elevation.lowestMeters).toBe(95);
    expect(stats.elevation.profile).toHaveLength(10);
  });

  it('smooths a noisy series before summing, so noise does not inflate D+', async () => {
    const eles = Array.from({ length: 60 }, (_, i) => 100 + (i % 2 === 0 ? 2 : -2));
    const route = routeFrom(eles.map((ele, i) => ({ lat: lat(i), ele })));
    const raw = computeRouteStats(await resolveElevation(route), { smoothingWindowMeters: 0, minElevationChangeMeters: 0.5 });
    const smoothed = computeRouteStats(await resolveElevation(route));
    if (raw.elevation.status !== 'AVAILABLE' || smoothed.elevation.status !== 'AVAILABLE') throw new Error('unexpected status');
    expect(raw.elevation.gainMeters).toBeGreaterThan(100);
    expect(smoothed.elevation.gainMeters).toBe(0);
  });

  it('AC-009 gives UNAVAILABLE and no D+/D- when the GPX has no elevation and there is no DEM', async () => {
    const route = routeFrom([0, 1, 2, 3].map((i) => ({ lat: lat(i) })));
    const stats = computeRouteStats(await resolveElevation(route));
    expect(stats.elevation).toMatchObject({ status: 'UNAVAILABLE', message: 'Không có dữ liệu độ cao' });
    expect(stats.elevation).not.toHaveProperty('gainMeters');
  });

  it('flags many zero values as unreliable with a reason and no D+/D-', async () => {
    const eles = [0, 0, 0, 0, 0, 0, 0, 0, 5, 6];
    const route = routeFrom(eles.map((ele, i) => ({ lat: lat(i), ele })));
    const stats = computeRouteStats(await resolveElevation(route), noSmoothing);
    if (stats.elevation.status !== 'UNRELIABLE') throw new Error(stats.elevation.status);
    expect(stats.elevation.reasons.map((r) => r.code)).toContain('MANY_ZERO_VALUES');
    expect(stats.elevation).not.toHaveProperty('gainMeters');
  });

  it('flags a large jump between consecutive points as unreliable', async () => {
    const eles = [100, 101, 102, 180, 103, 104];
    const route = routeFrom(eles.map((ele, i) => ({ lat: lat(i), ele })));
    const stats = computeRouteStats(await resolveElevation(route), noSmoothing);
    if (stats.elevation.status !== 'UNRELIABLE') throw new Error(stats.elevation.status);
    expect(stats.elevation.reasons.map((r) => r.code)).toContain('LARGE_ELEVATION_JUMP');
  });

  it('does not flag a steady steep climb as a jump', async () => {
    // ~11 m per step, +8 m per step = ~73% grade, under the 100% limit and under 30 m per step.
    const route = routeFrom(Array.from({ length: 10 }, (_, i) => ({ lat: lat(i), ele: 100 + i * 8 })));
    const stats = computeRouteStats(await resolveElevation(route), noSmoothing);
    expect(stats.elevation.status).toBe('AVAILABLE');
  });
});

describe('FR-042 resolveElevation with a DEM provider', () => {
  const missing = () => routeFrom([0, 1, 2, 3].map((i) => ({ lat: lat(i) })));
  const provider = (fn: ElevationProvider['getElevations']): ElevationProvider => ({ name: 'Fake DEM', getElevations: fn });

  it('fills a GPX without elevation from the DEM and labels the source', async () => {
    const resolved = await resolveElevation(missing(), provider(async (pts) => pts.map((_, i) => 50 + i * 10)));
    expect(resolved.source).toBe('DEM');
    const stats = computeRouteStats(resolved, noSmoothing);
    if (stats.elevation.status !== 'AVAILABLE') throw new Error(stats.elevation.status);
    expect(stats.elevation.source).toBe('DEM');
    expect(stats.elevation.provider).toBe('Fake DEM');
    expect(stats.elevation.gainMeters).toBe(30);
  });

  it('does not call the DEM when the GPX already has full elevation', async () => {
    const route = routeFrom([0, 1].map((i) => ({ lat: lat(i), ele: 10 + i })));
    let called = false;
    const resolved = await resolveElevation(route, provider(async () => ((called = true), [])));
    expect(called).toBe(false);
    expect(resolved.source).toBe('GPX');
  });

  it('replaces partial GPX elevation with DEM for the whole route (one source per route)', async () => {
    const route = routeFrom([{ lat: lat(0), ele: 1 }, { lat: lat(1) }, { lat: lat(2), ele: 3 }]);
    expect(route.elevation.status).toBe('PARTIAL');
    const resolved = await resolveElevation(route, provider(async (pts) => pts.map(() => 70)));
    expect(resolved.source).toBe('DEM');
    expect(resolved.route.points.map((p) => p.ele)).toEqual([70, 70, 70]);
  });

  it('falls back to UNAVAILABLE when the DEM fails, returns null, or is missing', async () => {
    for (const p of [
      provider(async () => {
        throw new Error('network');
      }),
      provider(async (pts) => pts.map((_, i) => (i === 1 ? null : 5))),
      undefined,
    ]) {
      const resolved = await resolveElevation(missing(), p);
      expect(resolved.source).toBe('NONE');
      expect(resolved.route.points.every((pt) => pt.ele === undefined)).toBe(true);
      const stats = computeRouteStats(resolved);
      expect(stats.elevation.status).toBe('UNAVAILABLE');
    }
  });
});

describe('FR-042 real fixture: hbs_suoi_da_nam_ho_la_ban.gpx', () => {
  it('produces stats consistent with its own profile', async () => {
    const parsed = parseGpx(readFileSync(new URL('../../fixtures/hbs_suoi_da_nam_ho_la_ban.gpx', import.meta.url)));
    if (!parsed.ok) throw new Error('fixture rejected');
    const stats = computeRouteStats(await resolveElevation(analyzeRoute(parsed.route)));
    expect(stats.elevation.status).not.toBe('UNAVAILABLE');
    if (stats.elevation.status === 'UNAVAILABLE') return;
    expect(stats.elevation.profile).toHaveLength(177);
    if (stats.elevation.status === 'AVAILABLE') {
      expect(stats.elevation.highestMeters).toBeGreaterThanOrEqual(stats.elevation.lowestMeters);
      expect(stats.elevation.gainMeters).toBeGreaterThanOrEqual(0);
      expect(stats.elevation.lossMeters).toBeGreaterThanOrEqual(0);
    }
  });
});
