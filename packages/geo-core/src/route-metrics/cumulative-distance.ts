import { haversineMeters, type LatLon } from '../shared/haversine';

/**
 * FR-041: distance along the route, in meters, from the first point to each point.
 * The result has one entry per input point; the first is 0 and values never decrease.
 * Horizontal (2D) distance on the WGS84 mean sphere; elevation is not included.
 * Consecutive points are always connected, including across GPX segment boundaries.
 * The single place where route distance is computed: app, web and backend all call this.
 */
export function cumulativeDistancesMeters(points: readonly LatLon[]): number[] {
  const out: number[] = [];
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    if (i > 0) total += haversineMeters(points[i - 1]!, points[i]!);
    out.push(total);
  }
  return out;
}
