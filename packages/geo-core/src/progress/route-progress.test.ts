import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveElevation } from '../elevation';
import { parseGpx } from '../gpx-import';
import { analyzeRoute } from '../route-metrics/analyze-route';
import { computeRouteStats } from '../route-metrics/route-stats';
import { initialMatchState, matchFix } from '../route-matching/match-fix';
import { pointAtDistance } from '../route-metrics/pick-point';
import { segmentTerrain } from '../terrain/segment-terrain';
import { describeRouteProgress, routeProgress, type ProgressCheckpoint } from './route-progress';

const matched = (progressMeters: number) => ({ progressMeters, hasMatched: true });
const cp = (id: string, distanceMeters: number, confirmed?: boolean): ProgressCheckpoint => ({ id, name: id.toUpperCase(), distanceMeters, ...(confirmed ? { confirmed } : {}) });

function matched_(p: ReturnType<typeof routeProgress>) {
  if (p.status !== 'MATCHED') throw new Error('not matched');
  return p;
}

describe('FR-047 routeProgress', () => {
  it('computes matched km, percent and remaining km along the route, labelled ESTIMATED', () => {
    const p = matched_(routeProgress({ totalDistanceMeters: 10000, match: matched(2500) }));
    expect(p).toMatchObject({ dataSource: 'ESTIMATED', matchedMeters: 2500, percentComplete: 25, remainingMeters: 7500, reachedFinish: false, totalMeters: 10000 });
  });

  it('shows nothing guessed before the first match', () => {
    const p = routeProgress({ totalDistanceMeters: 10000, match: { progressMeters: 0, hasMatched: false } });
    expect(p).toEqual({ status: 'NOT_MATCHED', dataSource: 'ESTIMATED', totalMeters: 10000 });
    expect(describeRouteProgress(p).headline).toBe('Chưa xác định được vị trí trên tuyến.');
  });

  it('reaches the finish at the full distance and never goes over 100%', () => {
    const p = matched_(routeProgress({ totalDistanceMeters: 10000, match: matched(10400) }));
    expect(p).toMatchObject({ matchedMeters: 10000, percentComplete: 100, remainingMeters: 0, reachedFinish: true });
    expect(describeRouteProgress(p).headline).toBe('Đã về đích, 10,0 km (ước tính).');
  });

  it('passes confidence and the GPS-lost time through, and keeps the last progress', () => {
    const p = matched_(
      routeProgress({
        totalDistanceMeters: 10000,
        match: { ...matched(4000), confidence: { value: 0.8, level: 'HIGH' } },
        signal: { gpsLost: true, lostSinceMs: 123 },
      }),
    );
    expect(p.confidence?.level).toBe('HIGH');
    expect(p.gpsLostSinceMs).toBe(123);
    expect(p.matchedMeters).toBe(4000);
    expect(describeRouteProgress(p).gpsLost).toBe('Mất GPS, đang giữ vị trí cuối cùng.');
  });

  it('finds the next unconfirmed checkpoint ahead, with the distance along the route', () => {
    const checkpoints = [cp('c3', 9000), cp('c1', 3000), cp('c2', 6000)];
    const p = matched_(routeProgress({ totalDistanceMeters: 10000, match: matched(4200), checkpoints }));
    expect(p.nextCheckpoint?.checkpoint.id).toBe('c2');
    expect(p.nextCheckpoint?.distanceMeters).toBe(1800);
    expect(describeRouteProgress(p).nextCheckpoint).toBe('Checkpoint kế tiếp: C2, còn 1,8 km (ước tính).');
  });

  it('skips checkpoints the Runner already confirmed, even if progress is behind them', () => {
    const p = matched_(routeProgress({ totalDistanceMeters: 10000, match: matched(4200), checkpoints: [cp('c2', 6000, true), cp('c3', 9000)] }));
    expect(p.nextCheckpoint?.checkpoint.id).toBe('c3');
  });

  it('has no next checkpoint when there are none ahead', () => {
    const p = matched_(routeProgress({ totalDistanceMeters: 10000, match: matched(9500), checkpoints: [cp('c1', 3000)] }));
    expect(p.nextCheckpoint).toBeUndefined();
  });

  it('takes the current terrain segment when terrain is available, and omits it when not', () => {
    const terrain = {
      status: 'AVAILABLE' as const,
      dataSource: 'ROUTE' as const,
      segments: [
        { type: 'FLAT' as const, startMeters: 0, endMeters: 5000, lengthMeters: 5000, startElevationMeters: 0, endElevationMeters: 0, elevationChangeMeters: 0, averageGradePercent: 0 },
        { type: 'UPHILL' as const, startMeters: 5000, endMeters: 10000, lengthMeters: 5000, startElevationMeters: 0, endElevationMeters: 250, elevationChangeMeters: 250, averageGradePercent: 5 },
      ],
    };
    expect(matched_(routeProgress({ totalDistanceMeters: 10000, match: matched(6000), terrain })).currentSegment?.type).toBe('UPHILL');
    const none = routeProgress({ totalDistanceMeters: 10000, match: matched(6000), terrain: { status: 'UNAVAILABLE', reason: 'ELEVATION_UNAVAILABLE', message: 'x' } });
    expect(matched_(none).currentSegment).toBeUndefined();
  });
});

describe('FR-047 with real matching on the real route', () => {
  it('turns a matched position into progress that never goes back', async () => {
    const parsed = parseGpx(readFileSync(new URL('../../fixtures/hbs_suoi_da_nam_ho_la_ban.gpx', import.meta.url)));
    if (!parsed.ok) throw new Error('fixture rejected');
    const route = analyzeRoute(parsed.route);
    const terrain = segmentTerrain(computeRouteStats(await resolveElevation(route)));

    let state = initialMatchState();
    let last = -1;
    for (let d = 0, t = 0; d <= route.totalDistanceMeters; d += 3, t += 1000) {
      const pt = pointAtDistance(route.points, d)!;
      const out = matchFix(route.points, state, { ...pt, time: t });
      state = out.state;
      const p = matched_(routeProgress({ totalDistanceMeters: route.totalDistanceMeters, match: out.result, terrain }));
      expect(p.matchedMeters).toBeGreaterThanOrEqual(last);
      expect(p.matchedMeters + p.remainingMeters).toBeCloseTo(route.totalDistanceMeters, 6);
      last = p.matchedMeters;
    }
    expect(last).toBeGreaterThan(route.totalDistanceMeters - 5);
  });
});
