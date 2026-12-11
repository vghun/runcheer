import type { LatLon } from '../shared/haversine';

/**
 * FR-043 (map and chart sync): index of the point whose distance along the route is closest to `distanceMeters`.
 * `points` must be ordered by distance. Returns -1 for an empty route.
 */
export function indexAtDistance(points: ReadonlyArray<{ distanceMeters: number }>, distanceMeters: number): number {
  if (points.length === 0) return -1;
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid]!.distanceMeters < distanceMeters) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && distanceMeters - points[lo - 1]!.distanceMeters <= points[lo]!.distanceMeters - distanceMeters) return lo - 1;
  return lo;
}

/**
 * FR-043 (map and chart sync): index of the route point nearest to `target`.
 * For picking a point under the cursor only, not for reported distances: it uses a flat-earth
 * approximation that is accurate to well under a meter over the few hundred meters involved.
 * Returns -1 for an empty route.
 */
export function nearestPointIndex(points: readonly LatLon[], target: LatLon): number {
  const cosLat = Math.cos((target.lat * Math.PI) / 180);
  let best = -1;
  let bestSq = Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const dx = (p.lon - target.lon) * cosLat;
    const dy = p.lat - target.lat;
    const sq = dx * dx + dy * dy;
    if (sq < bestSq) {
      bestSq = sq;
      best = i;
    }
  }
  return best;
}

/**
 * Position on the route at a distance along it (linear between the two surrounding points).
 * `points` must be ordered by distance. The distance is clamped to the route. Returns undefined for an empty route.
 */
export function pointAtDistance(
  points: ReadonlyArray<LatLon & { distanceMeters: number }>,
  distanceMeters: number,
): LatLon | undefined {
  const i = indexAtDistance(points, distanceMeters);
  if (i < 0) return undefined;
  const p = points[i]!;
  // Pick the segment that contains the distance (the neighbour on the side we are on).
  const other = distanceMeters >= p.distanceMeters ? points[i + 1] : points[i - 1];
  if (!other || other.distanceMeters === p.distanceMeters) return { lat: p.lat, lon: p.lon };
  const t = (distanceMeters - p.distanceMeters) / (other.distanceMeters - p.distanceMeters);
  const tc = Math.min(1, Math.max(0, t));
  return { lat: p.lat + tc * (other.lat - p.lat), lon: p.lon + tc * (other.lon - p.lon) };
}
