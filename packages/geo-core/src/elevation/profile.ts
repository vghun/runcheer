import { indexAtDistance } from '../route-metrics/pick-point';
import type { ElevationProfilePoint } from '../route-metrics/route-stats';

/** Smoothed elevation at a distance along the route (linear between the two surrounding profile points). */
export function smoothedElevationAt(profile: readonly ElevationProfilePoint[], distanceMeters: number): number | undefined {
  const i = indexAtDistance(profile, distanceMeters);
  if (i < 0) return undefined;
  const p = profile[i]!;
  const other = distanceMeters >= p.distanceMeters ? profile[i + 1] : profile[i - 1];
  if (!other || other.distanceMeters === p.distanceMeters) return p.smoothedMeters;
  const t = Math.min(1, Math.max(0, (distanceMeters - p.distanceMeters) / (other.distanceMeters - p.distanceMeters)));
  return p.smoothedMeters + t * (other.smoothedMeters - p.smoothedMeters);
}
