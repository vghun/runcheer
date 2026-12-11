import { clampNumber } from './clamp';

export const METERS_PER_DEGREE = 111195.08; // mean sphere, consistent with haversineMeters

/**
 * Closest point of segment A-B to a position, in a flat local frame centered on that position.
 * Meant for picking and matching over short distances (a few hundred meters), not for reported distances.
 * `t` is where on the segment (0 = A, 1 = B) the closest point lies. Undefined for a zero-length segment.
 */
export function projectOnSegment(
  fix: { lat: number; lon: number },
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
  cosLat: number,
): { deviation: number; t: number } | undefined {
  const ax = (a.lon - fix.lon) * cosLat * METERS_PER_DEGREE;
  const ay = (a.lat - fix.lat) * METERS_PER_DEGREE;
  const bx = (b.lon - fix.lon) * cosLat * METERS_PER_DEGREE;
  const by = (b.lat - fix.lat) * METERS_PER_DEGREE;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return undefined;
  const t = clampNumber(-(ax * dx + ay * dy) / len2, 0, 1);
  return { deviation: Math.hypot(ax + t * dx, ay + t * dy), t };
}
