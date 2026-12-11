import type { ImportedPoint, ImportedRoute } from '../gpx-import';
import { cumulativeDistancesMeters } from './cumulative-distance';

export interface AnalyzedPoint extends ImportedPoint {
  /** Meters along the route from the first point. Source: ROUTE (computed from the GPX file). */
  distanceMeters: number;
}

export interface AnalyzedRoute extends Omit<ImportedRoute, 'points'> {
  /** Full-resolution points, the version to use for calculations (FR-041). */
  points: AnalyzedPoint[];
  totalDistanceMeters: number;
}

/** FR-041: attach cumulative distance to every point of an imported route. */
export function analyzeRoute(route: ImportedRoute): AnalyzedRoute {
  const distances = cumulativeDistancesMeters(route.points);
  const points = route.points.map((p, i) => ({ ...p, distanceMeters: distances[i]! }));
  return { ...route, points, totalDistanceMeters: distances.at(-1) ?? 0 };
}
