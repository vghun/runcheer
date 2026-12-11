import { describe, expect, it } from 'vitest';
import { resolveElevation } from '../elevation';
import { parseGpx } from '../gpx-import';
import { routeProgress } from '../progress/route-progress';
import { analyzeRoute, type AnalyzedRoute } from '../route-metrics/analyze-route';
import { computeRouteStats, type RouteStats } from '../route-metrics/route-stats';
import { createCheckpointAtCoordinates, createCheckpointAtKm, sortCheckpoints, type CheckpointDraft } from './create-checkpoint';

const M_PER_DEG = 111195;

function build(coords: Array<[number, number, number?]>) {
  const pts = coords.map(([lat, lon, ele]) => `<trkpt lat="${lat}" lon="${lon}">${ele === undefined ? '' : `<ele>${ele}</ele>`}</trkpt>`).join('');
  const parsed = parseGpx(`<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${pts}</trkseg></trk></gpx>`);
  if (!parsed.ok) throw new Error(parsed.errors.map((e) => e.message).join(' | '));
  return analyzeRoute(parsed.route);
}
const stats = async (route: AnalyzedRoute): Promise<RouteStats> => computeRouteStats(await resolveElevation(route), { smoothingWindowMeters: 0 });

/** North-south line, a point about every 11 m (0.0001 degree), about 2 km, rising 0.1 m per point. */
const line = (n = 181): Array<[number, number, number]> => Array.from({ length: n }, (_, i) => [10 + i * 0.0001, 107, 100 + i * 0.1]);
const draft = (over: Partial<CheckpointDraft> = {}): CheckpointDraft => ({ id: 'cp-1', name: 'Trạm nước 1', type: 'WATER_STATION', ...over });
const eastOf = (lat: number, meters: number) => 107 + meters / (M_PER_DEG * Math.cos((lat * Math.PI) / 180));

describe('FR-048 createCheckpointAtKm', () => {
  it('creates a checkpoint on the route with its position, labelled ROUTE', async () => {
    const route = build(line());
    const out = createCheckpointAtKm(route, await stats(route), draft({ description: ' Có nước và chuối ', notes: 'Mở 6h', services: ['nước', 'chuối', ' nước ', ''] }), 1000);
    if (out.status !== 'CREATED') throw new Error(out.errors.map((e) => e.message).join());
    const cp = out.checkpoint;
    expect(cp).toMatchObject({ id: 'cp-1', name: 'Trạm nước 1', type: 'WATER_STATION', distanceMeters: 1000, dataSource: 'ROUTE', description: 'Có nước và chuối', notes: 'Mở 6h', services: ['nước', 'chuối'] });
    expect(cp.lat).toBeGreaterThan(10.008);
    expect(cp.lat).toBeLessThan(10.0092);
    expect(cp.lon).toBe(107);
  });

  it('takes the elevation from the route and says where it came from', async () => {
    const route = build(line());
    const out = createCheckpointAtKm(route, await stats(route), draft(), 1000);
    if (out.status !== 'CREATED') throw new Error('invalid');
    expect(out.checkpoint.elevationSource).toBe('GPX');
    expect(out.checkpoint.elevationMeters).toBeCloseTo(100 + (1000 / route.totalDistanceMeters) * 18, 1);
  });

  it('leaves the elevation out when the route has none (it is never invented)', async () => {
    const route = build(line().map(([lat, lon]) => [lat, lon]));
    const out = createCheckpointAtKm(route, await stats(route), draft(), 1000);
    if (out.status !== 'CREATED') throw new Error('invalid');
    expect(out.checkpoint).not.toHaveProperty('elevationMeters');
    expect(out.checkpoint).not.toHaveProperty('elevationSource');
    const noStats = createCheckpointAtKm(route, undefined, draft(), 1000);
    expect(noStats.status).toBe('CREATED');
  });

  it('rejects a missing name, an unknown type, an empty id and a km off the route', () => {
    const route = build(line());
    const bad = createCheckpointAtKm(route, undefined, { id: ' ', name: '  ', type: 'BOGUS' as never }, 99_999);
    if (bad.status !== 'INVALID') throw new Error('expected invalid');
    expect(bad.errors.map((e) => e.code).sort()).toEqual(['ID_REQUIRED', 'KM_OUT_OF_RANGE', 'NAME_REQUIRED', 'TYPE_INVALID']);
    expect(createCheckpointAtKm(route, undefined, draft(), -1).status).toBe('INVALID');
    expect(createCheckpointAtKm(route, undefined, draft(), Number.NaN).status).toBe('INVALID');
  });

  it('accepts the start and the end of the route', () => {
    const route = build(line());
    expect(createCheckpointAtKm(route, undefined, draft({ type: 'START' }), 0).status).toBe('CREATED');
    expect(createCheckpointAtKm(route, undefined, draft({ type: 'FINISH' }), route.totalDistanceMeters).status).toBe('CREATED');
  });
});

describe('FR-048 createCheckpointAtCoordinates', () => {
  it('computes the km along the route from a tapped coordinate', () => {
    const route = build(line());
    const out = createCheckpointAtCoordinates(route, undefined, draft(), { lat: 10.009, lon: eastOf(10.009, 15) });
    if (out.status !== 'CREATED') throw new Error(out.status);
    expect(out.checkpoint.distanceMeters).toBeCloseTo(0.009 * M_PER_DEG, 0);
    expect(out.deviationMeters).toBeCloseTo(15, 0);
  });

  it('does not snap a point that is too far from the route', () => {
    const route = build(line());
    const out = createCheckpointAtCoordinates(route, undefined, draft(), { lat: 10.009, lon: eastOf(10.009, 200) });
    if (out.status !== 'TOO_FAR') throw new Error(out.status);
    expect(out.nearestDeviationMeters).toBeCloseTo(200, 0);
    expect(out.message).toContain('quá xa');
  });

  it('asks the Runner to choose when the route comes back along itself', () => {
    const out = line(181).map(([lat, lon]) => [lat, lon] as [number, number]);
    const route = build([...out, ...out.slice(0, -1).reverse()]);
    const tap = { lat: 10.009, lon: eastOf(10.009, 5) };
    const result = createCheckpointAtCoordinates(route, undefined, draft(), tap);
    if (result.status !== 'NEEDS_CHOICE') throw new Error(result.status);
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates[0]!.distanceMeters).toBeCloseTo(0.009 * M_PER_DEG, 0);
    expect(result.candidates[1]!.distanceMeters).toBeCloseTo(route.totalDistanceMeters - 0.009 * M_PER_DEG, 0);
    expect(result.message).toContain('Hãy chọn km đúng');

    // The Runner picks the second one.
    const chosen = createCheckpointAtKm(route, undefined, draft(), result.candidates[1]!.distanceMeters);
    if (chosen.status !== 'CREATED') throw new Error('invalid');
    expect(chosen.checkpoint.distanceMeters).toBeGreaterThan(route.totalDistanceMeters / 2);
  });

  it('offers one candidate per lap on a multi-lap route', () => {
    const side = (n: number, dLat: number, dLon: number, from: [number, number]): Array<[number, number]> =>
      Array.from({ length: n }, (_, i) => [from[0] + dLat * (i + 1), from[1] + dLon * (i + 1)]);
    const start: [number, number] = [10, 107];
    const a = side(18, 0.0001, 0, start);
    const b = side(18, 0, 0.0001, a.at(-1)!);
    const c = side(18, -0.0001, 0, b.at(-1)!);
    const d = side(18, 0, -0.0001, c.at(-1)!);
    const lap = [...a, ...b, ...c, ...d];
    const route = build([start, ...lap, ...lap, ...lap]);
    const result = createCheckpointAtCoordinates(route, undefined, draft(), { lat: 10.0009, lon: 107 });
    if (result.status !== 'NEEDS_CHOICE') throw new Error(result.status);
    expect(result.candidates).toHaveLength(3);
  });

  it('rejects an invalid coordinate and passes draft errors through', () => {
    const route = build(line());
    expect(createCheckpointAtCoordinates(route, undefined, draft(), { lat: 95, lon: 107 }).status).toBe('INVALID');
    const noName = createCheckpointAtCoordinates(route, undefined, draft({ name: '' }), { lat: 10.009, lon: 107 });
    if (noName.status !== 'INVALID') throw new Error(noName.status);
    expect(noName.errors[0]!.code).toBe('NAME_REQUIRED');
  });
});

describe('FR-048 checkpoints and progress', () => {
  it('sorts in route order, and a created checkpoint is found as the next one by FR-047', () => {
    const route = build(line());
    const make = (id: string, km: number) => {
      const out = createCheckpointAtKm(route, undefined, draft({ id, name: id }), km);
      if (out.status !== 'CREATED') throw new Error('invalid');
      return out.checkpoint;
    };
    const sorted = sortCheckpoints([make('c', 1500), make('a', 300), make('b', 900)]);
    expect(sorted.map((c) => c.id)).toEqual(['a', 'b', 'c']);
    const p = routeProgress({ totalDistanceMeters: route.totalDistanceMeters, match: { progressMeters: 500, hasMatched: true }, checkpoints: sorted });
    if (p.status !== 'MATCHED') throw new Error('not matched');
    expect(p.nextCheckpoint?.checkpoint.id).toBe('b');
    expect(p.nextCheckpoint?.distanceMeters).toBe(400);
  });
});
