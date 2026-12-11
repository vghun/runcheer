import type { AnalyzedRoute } from '../route-metrics/analyze-route';

/** Adapter for an external elevation source (DEM). The implementation lives outside geo-core. */
export interface ElevationProvider {
  /** Shown to users as the source of the numbers, e.g. "Open-Meteo". */
  readonly name: string;
  /** One result per input point, in order; null where the source has no value. */
  getElevations(points: ReadonlyArray<{ lat: number; lon: number }>): Promise<Array<number | null>>;
}

export type ElevationSource = 'GPX' | 'DEM' | 'NONE';

export interface ElevationResolution {
  route: AnalyzedRoute;
  source: ElevationSource;
  /** Name of the DEM provider when source is DEM. */
  provider?: string;
  /** Vietnamese reason when source is NONE although a lookup was possible or attempted. */
  note?: string;
}

/**
 * FR-042: decide where the route's elevation comes from.
 * - Every point has elevation in the file: use it as is (source GPX).
 * - Missing or partial: ask the DEM provider for all points and use it only if it answers for every
 *   point, so one route never mixes sources (source DEM). GPX values are never invented or interpolated.
 * - No provider, provider error, or any point unanswered: source NONE and the route is returned unchanged.
 */
export async function resolveElevation(route: AnalyzedRoute, provider?: ElevationProvider): Promise<ElevationResolution> {
  if (route.elevation.status === 'FULL') return { route, source: 'GPX' };
  if (!provider) return { route, source: 'NONE', note: 'Chưa có nguồn độ cao DEM để bổ sung.' };

  let values: Array<number | null>;
  try {
    values = await provider.getElevations(route.points.map((p) => ({ lat: p.lat, lon: p.lon })));
  } catch {
    return { route, source: 'NONE', provider: provider.name, note: `Không lấy được độ cao từ ${provider.name}.` };
  }
  if (values.length !== route.points.length || values.some((v) => v === null || !Number.isFinite(v))) {
    return { route, source: 'NONE', provider: provider.name, note: `${provider.name} không trả đủ độ cao cho mọi điểm.` };
  }

  const points = route.points.map((p, i) => ({ ...p, ele: values[i] as number }));
  return {
    route: { ...route, points, elevation: { status: 'FULL', pointsWithElevation: points.length } },
    source: 'DEM',
    provider: provider.name,
  };
}
