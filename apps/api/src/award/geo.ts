/**
 * The only distance math in the API (owner approved 15/12/2026, deviation from "every distance through geo-core"):
 * the API runs as built JS on Vercel and does not import geo-core, yet it must itself check that a run earns the
 * award (route run in full) and that a watch file is on the run's route. Same formulas as geo-core
 * (`haversineMeters`, `cumulativeDistancesMeters`, `projectOnSegment`, `shareNearRoute`, `skippedSections`), checked against it in
 * geo.test.ts. Used only to allow or refuse: nothing computed here is ever shown.
 */
export interface LatLon {
  lat: number;
  lon: number;
}

const EARTH_RADIUS_M = 6371008.8;
const METERS_PER_DEGREE = 111195.08;

export function haversineMeters(a: LatLon, b: LatLon): number {
  const toRad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toRad;
  const dLon = (b.lon - a.lon) * toRad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function routeLengthMeters(points: readonly LatLon[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += haversineMeters(points[i - 1]!, points[i]!);
  return total;
}

function deviation(p: LatLon, a: LatLon, b: LatLon, cosLat: number): number {
  const ax = (a.lon - p.lon) * cosLat * METERS_PER_DEGREE;
  const ay = (a.lat - p.lat) * METERS_PER_DEGREE;
  const bx = (b.lon - p.lon) * cosLat * METERS_PER_DEGREE;
  const by = (b.lat - p.lat) * METERS_PER_DEGREE;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return haversineMeters(p, a);
  const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/** Share (0..1) of `track` points within `nearMeters` of the `route` polyline (grid over the route's segments). */
export function shareNearRoute(track: readonly LatLon[], route: readonly LatLon[], nearMeters: number): number {
  if (track.length === 0 || route.length === 0) return 0;
  const cosLat = Math.cos((route[0]!.lat * Math.PI) / 180);
  const cellLat = Math.max(nearMeters, 25) / METERS_PER_DEGREE;
  const cellLon = cellLat / Math.max(cosLat, 0.01);
  const pad = nearMeters / METERS_PER_DEGREE;
  const padLon = pad / Math.max(cosLat, 0.01);
  const grid = new Map<string, number[]>();
  const segs = Math.max(route.length - 1, 1);
  for (let i = 0; i < segs; i++) {
    const a = route[i]!;
    const b = route[Math.min(i + 1, route.length - 1)]!;
    const x0 = Math.floor((Math.min(a.lon, b.lon) - padLon) / cellLon);
    const x1 = Math.floor((Math.max(a.lon, b.lon) + padLon) / cellLon);
    const y0 = Math.floor((Math.min(a.lat, b.lat) - pad) / cellLat);
    const y1 = Math.floor((Math.max(a.lat, b.lat) + pad) / cellLat);
    for (let cx = x0; cx <= x1; cx++)
      for (let cy = y0; cy <= y1; cy++) {
        const k = `${cx}:${cy}`;
        const list = grid.get(k);
        if (list) list.push(i);
        else grid.set(k, [i]);
      }
  }
  let near = 0;
  for (const p of track) {
    const list = grid.get(`${Math.floor(p.lon / cellLon)}:${Math.floor(p.lat / cellLat)}`);
    if (!list) continue;
    const c = Math.cos((p.lat * Math.PI) / 180);
    if (list.some((i) => deviation(p, route[i]!, route[Math.min(i + 1, route.length - 1)]!, c) <= nearMeters)) near++;
  }
  return near / track.length;
}

/**
 * Metres of the route skipped in an app run (turned back early, left the route): the same rule and the same
 * proposed values as geo-core `skippedSections` / `DEFAULT_SKIP_CONFIG`. The award counts the run without them.
 */
export const SKIP = { minSkipMeters: 250, speedFactor: 1.6, maxRunMetersPerSecond: 1000 / 120, referenceSeconds: 600, minReferenceSeconds: 120 } as const;

export function skippedMeters(samples: ReadonlyArray<{ time: number; progressMeters: number }>, startedAtMs: number): number {
  const pts = [{ time: startedAtMs, progressMeters: 0 }];
  for (const s of samples) {
    const prev = pts[pts.length - 1]!;
    if (s.time <= prev.time || s.progressMeters < prev.progressMeters) continue;
    pts.push({ time: s.time, progressMeters: s.progressMeters });
  }
  const found: Array<{ atMs: number; span: number; notRun: number }> = [];
  const recentSpeed = (at: { time: number; progressMeters: number }): number | undefined => {
    const since = at.time - SKIP.referenceSeconds * 1000;
    let from = pts[0]!;
    for (const p of pts) {
      if (p.time > at.time) break;
      if (p.time <= since) from = p;
    }
    const seconds = (at.time - from.time) / 1000;
    const notRun = found.filter((x) => x.atMs > from.time && x.atMs <= at.time).reduce((sum, x) => sum + x.notRun, 0);
    return seconds >= SKIP.minReferenceSeconds ? Math.max(0, at.progressMeters - from.progressMeters - notRun) / seconds : undefined;
  };
  let held = pts[0]!;
  let open: { atMs: number; span: number; notRun: number } | undefined;
  let openLimit = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const dp = b.progressMeters - a.progressMeters;
    if (dp <= 0) continue;
    const seconds = Math.max((b.time - held.time) / 1000, 0.001);
    const speed = dp / seconds;
    if (open && speed > openLimit) {
      open.span += dp;
      open.notRun += dp;
    } else {
      open = undefined;
      const ref = recentSpeed(held);
      const limit = Math.min(ref !== undefined ? ref * SKIP.speedFactor : SKIP.maxRunMetersPerSecond, SKIP.maxRunMetersPerSecond);
      if (dp >= SKIP.minSkipMeters && speed > limit) {
        open = { atMs: b.time, span: dp, notRun: Math.max(0, dp - (ref ?? 0) * seconds) };
        openLimit = limit;
        found.push(open);
      }
    }
    held = b;
  }
  return found.reduce((sum, x) => sum + Math.min(x.notRun, x.span), 0);
}
