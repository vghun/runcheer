import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveElevation } from '../elevation';
import { parseGpx } from '../gpx-import';
import { analyzeRoute } from '../route-metrics/analyze-route';
import { computeRouteStats } from '../route-metrics/route-stats';
import { segmentTerrain, type TerrainAnalysis, type TerrainSegment, type TerrainType } from './segment-terrain';
import { describeUpcomingTerrain, upcomingTerrain } from './upcoming-terrain';

function seg(type: TerrainType, startMeters: number, endMeters: number, change: number): TerrainSegment {
  return {
    type,
    startMeters,
    endMeters,
    lengthMeters: endMeters - startMeters,
    startElevationMeters: 100,
    endElevationMeters: 100 + change,
    elevationChangeMeters: change,
    averageGradePercent: (change / (endMeters - startMeters)) * 100,
  };
}

const analysis: TerrainAnalysis = {
  status: 'AVAILABLE',
  dataSource: 'ROUTE',
  segments: [seg('FLAT', 0, 15000, 0), seg('UPHILL', 15000, 16200, 65), seg('DOWNHILL', 16200, 20000, -120)],
};

function available(progress: number) {
  const r = upcomingTerrain(analysis, progress);
  if (r.status !== 'AVAILABLE') throw new Error(r.message);
  return r;
}

describe('FR-045 upcomingTerrain', () => {
  it('returns the current segment and the next one with the distance to its start', () => {
    const r = available(14200);
    expect(r.current.type).toBe('FLAT');
    expect(r.next?.segment.type).toBe('UPHILL');
    expect(r.next?.distanceToStartMeters).toBe(800);
  });

  it('moves to the next segment once progress reaches a boundary', () => {
    expect(available(14999).current.type).toBe('FLAT');
    expect(available(15000).current.type).toBe('UPHILL');
    expect(available(15000).next?.segment.type).toBe('DOWNHILL');
  });

  it('has no next segment on the last one, or past the finish', () => {
    expect(available(18000).next).toBeUndefined();
    const past = available(25000);
    expect(past.current.type).toBe('DOWNHILL');
    expect(past.next).toBeUndefined();
  });

  it('clamps progress before the start', () => {
    const r = available(-50);
    expect(r.current.type).toBe('FLAT');
    expect(r.next?.distanceToStartMeters).toBe(15050);
  });

  it('passes through the reason when terrain is unavailable', () => {
    const result = upcomingTerrain({ status: 'UNAVAILABLE', reason: 'ELEVATION_UNAVAILABLE', message: 'Không có dữ liệu độ cao' }, 1000);
    expect(result).toEqual({ status: 'UNAVAILABLE', message: 'Không có dữ liệu độ cao' });
  });
});

describe('FR-045 describeUpcomingTerrain', () => {
  it('writes the SRS example sentence', () => {
    const text = describeUpcomingTerrain(available(14200).next!);
    expect(text.headline).toBe('Dốc lên sắp tới, bắt đầu km 15,0, kết thúc km 16,2, dài 1,2 km, leo khoảng 65 m.');
    expect(text.distance).toBe('Còn khoảng 800 m (ước tính)');
  });

  it('says how much it descends, and states distances over 1 km in km', () => {
    const text = describeUpcomingTerrain({ segment: analysis.status === 'AVAILABLE' ? analysis.segments[2]! : (undefined as never), distanceToStartMeters: 2500 });
    expect(text.headline).toBe('Dốc xuống sắp tới, bắt đầu km 16,2, kết thúc km 20,0, dài 3,8 km, xuống khoảng 120 m.');
    expect(text.distance).toBe('Còn khoảng 2,5 km (ước tính)');
  });

  it('describes a flat segment without calling it a climb', () => {
    const flat = { segment: seg('FLAT', 1000, 2000, 0.2), distanceToStartMeters: 0 };
    expect(describeUpcomingTerrain(flat).headline).toContain('độ cao gần như không đổi');
  });
});

describe('FR-045 real fixture: hbs_suoi_da_nam_ho_la_ban.gpx', () => {
  it('finds the climb that follows the first flat stretch', async () => {
    const parsed = parseGpx(readFileSync(new URL('../../fixtures/hbs_suoi_da_nam_ho_la_ban.gpx', import.meta.url)));
    if (!parsed.ok) throw new Error('fixture rejected');
    const terrain = segmentTerrain(computeRouteStats(await resolveElevation(analyzeRoute(parsed.route))));
    const r = upcomingTerrain(terrain, 100);
    if (r.status !== 'AVAILABLE') throw new Error(r.message);
    expect(r.current.type).toBe('FLAT');
    expect(r.next?.segment.type).toBe('UPHILL');
    expect(r.next?.distanceToStartMeters).toBeCloseTo(r.next!.segment.startMeters - 100, 6);
  });
});
