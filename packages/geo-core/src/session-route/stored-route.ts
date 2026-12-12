import type { ElevationSource } from '../elevation/provider';
import type { ImportedRoute } from '../gpx-import/types';
import { analyzeRoute, type AnalyzedRoute } from '../route-metrics/analyze-route';
import { computeRouteStats, type RouteStats } from '../route-metrics/route-stats';

/** A route as the server stores it (and sends it back): points only, no distances. */
export interface StoredRoute {
  name?: string;
  points: ReadonlyArray<{ lat: number; lon: number; ele?: number }>;
  elevationSource: ElevationSource;
  elevationProvider?: string;
}

/**
 * Distances along a stored route and its figures (label ROUTE). The spectator page, the race pages on the web
 * and the phone all read a stored route through this one function, so they show the same numbers.
 */
export function analyzeStoredRoute(stored: StoredRoute): { route: AnalyzedRoute; stats: RouteStats } {
  const withEle = stored.points.reduce((n, p) => (p.ele !== undefined ? n + 1 : n), 0);
  const imported: ImportedRoute = {
    kind: 'TRACK',
    points: stored.points.map((p) => ({ lat: p.lat, lon: p.lon, ...(p.ele !== undefined ? { ele: p.ele } : {}) })),
    elevation: { status: withEle === 0 ? 'NONE' : withEle === stored.points.length ? 'FULL' : 'PARTIAL', pointsWithElevation: withEle },
    segmentCount: 1,
    dataSource: 'ROUTE',
    ...(stored.name ? { name: stored.name } : {}),
  };
  const route = analyzeRoute(imported);
  const stats = computeRouteStats({ route, source: stored.elevationSource, ...(stored.elevationProvider ? { provider: stored.elevationProvider } : {}) });
  return { route, stats };
}
