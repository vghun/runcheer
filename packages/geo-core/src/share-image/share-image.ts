import { cumulativeDistancesMeters } from '../route-metrics/cumulative-distance';
import type { LatLon } from '../shared/haversine';

/**
 * The share image of one run (owner's choice 14/12/2026): a transparent PNG with the route and the numbers, to lay
 * over a photo. RunCheer's own mark is "two lines side by side" (from "Always by your side"): the Runner's line, and
 * a thin line running right beside it with a tick at each km, meeting at the finish. This module only works out the
 * geometry and the text; the web draws it on a canvas (the app shows the same page).
 */

export type Pt = readonly [x: number, y: number];

export interface ShareImageConfig {
  width: number;
  height: number;
  /** Where the route is drawn (it keeps its shape and is centred in this box). */
  routeBox: { x: number; y: number; w: number; h: number };
  /** How far the companion line runs beside the Runner's line, in image pixels. */
  sideOffsetPx: number;
  /** Length of a km tick on the companion line. */
  tickPx: number;
  /** Cut off this much at both ends of the route, so the image does not show where the Runner lives. */
  trimMeters: number;
  /** Points kept for drawing. */
  maxPoints: number;
}

/** Proposed, not in the SRS. */
export const DEFAULT_SHARE_IMAGE_CONFIG: ShareImageConfig = {
  width: 1080,
  height: 1350,
  routeBox: { x: 110, y: 270, w: 860, h: 620 },
  sideOffsetPx: 17,
  tickPx: 15,
  trimMeters: 300,
  maxPoints: 800,
};

export interface ShareRouteLayout {
  /** The Runner's line, in image pixels. */
  path: Pt[];
  /**
   * The companion line beside it, in pieces: where the route turns too tightly to leave room beside it, the line
   * stops rather than run over the Runner's line.
   */
  side: Pt[][];
  /** One per whole km reached (outside the cut-off ends): where it sits on the companion line and which way it points. */
  ticks: Array<{ km: number; at: Pt; dir: Pt }>;
  start: Pt;
  finish: Pt;
  /** False when the route was too short to cut its ends. */
  trimmed: boolean;
}

/**
 * Cuts `meters` off both ends (by distance along the route). A route too short for that (≤ 2 × meters) is kept
 * whole and reported as not trimmed. `distances` is the distance at each point (a watch's own count, label FILE);
 * without it the distance is measured along the points.
 */
export function trimRouteEnds(points: readonly LatLon[], meters: number, distances?: readonly number[]): { points: LatLon[]; distances: number[]; trimmed: boolean } {
  const dist = validDistances(points, distances) ?? cumulativeDistancesMeters(points);
  const total = dist.length ? dist[dist.length - 1]! : 0;
  if (meters <= 0 || total <= 2 * meters) return { points: [...points], distances: dist, trimmed: false };
  const out: LatLon[] = [];
  const outD: number[] = [];
  const push = (p: LatLon, d: number) => {
    out.push(p);
    outD.push(d);
  };
  const from = meters;
  const to = total - meters;
  for (let i = 0; i < points.length; i++) {
    const d = dist[i]!;
    if (i > 0) {
      const d0 = dist[i - 1]!;
      // Where the cut lines fall between two points.
      for (const cut of [from, to]) if (d0 < cut && d > cut) push(lerpLatLon(points[i - 1]!, points[i]!, (cut - d0) / (d - d0)), cut);
    }
    if (d >= from && d <= to) push(points[i]!, d);
  }
  return { points: out, distances: outD, trimmed: true };
}

/**
 * The route in image pixels, with the companion line and the km ticks. Empty `path` when there is nothing to draw
 * (fewer than two distinct points).
 */
export function shareRouteLayout(
  route: readonly LatLon[],
  options: { distances?: readonly number[]; trim?: boolean } = {},
  config: Partial<ShareImageConfig> = {},
): ShareRouteLayout {
  const cfg = { ...DEFAULT_SHARE_IMAGE_CONFIG, ...config };
  const empty: ShareRouteLayout = { path: [], side: [], ticks: [], start: [0, 0], finish: [0, 0], trimmed: false };
  if (route.length < 2) return empty;
  const cut = trimRouteEnds(route, options.trim === false ? 0 : cfg.trimMeters, options.distances);
  const pts = cut.points;

  // Flat projection, north up, true proportions (one degree of longitude is shorter away from the equator).
  const lat0 = pts.reduce((s, p) => s + p.lat, 0) / pts.length;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const flat = pts.map((p) => [p.lon * k, -p.lat] as const);
  const xs = flat.map((p) => p[0]);
  const ys = flat.map((p) => p[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(...xs) - minX;
  const spanY = Math.max(...ys) - minY;
  if (spanX === 0 && spanY === 0) return empty;
  const box = cfg.routeBox;
  // Leave room for the companion line and the ticks around the route.
  const pad = cfg.sideOffsetPx + cfg.tickPx;
  const scale = Math.min(spanX ? (box.w - 2 * pad) / spanX : Infinity, spanY ? (box.h - 2 * pad) / spanY : Infinity);
  const ox = box.x + (box.w - spanX * scale) / 2;
  const oy = box.y + (box.h - spanY * scale) / 2;
  const raw: Pt[] = flat.map(([x, y]) => [ox + (x - minX) * scale, oy + (y - minY) * scale]);

  // Even spacing along the line: smooth to draw, and the same point count whatever the file had.
  const { points: path, along } = resample(raw, cut.distances, cfg.maxPoints);

  // The companion line follows a smoothed copy of the route, so it rounds sharp turns instead of folding back
  // over the Runner's line.
  const smooth = smoothPath(path, Math.max(2, Math.round((2 * cfg.sideOffsetPx) / spacing(path))));
  const normals = smooth.map((_, i) => normalAt(smooth, i));
  const off = cfg.sideOffsetPx;
  const beside: Pt[] = smooth.map(([x, y], i) => keepAway([x + normals[i]![0] * off, y + normals[i]![1] * off], path, off));
  const side = splitWhereTooClose(beside, path, off * 0.6);

  const ticks: ShareRouteLayout['ticks'] = [];
  const first = along[0]!;
  const last = along[along.length - 1]!;
  for (let km = Math.ceil(first / 1000) || 1; km * 1000 <= last; km++) {
    const i = along.findIndex((d) => d >= km * 1000);
    if (i < 0) break;
    if (km * 1000 <= first) continue;
    ticks.push({ km, at: beside[i]!, dir: normals[i]! });
  }
  return { path, side, ticks, start: path[0]!, finish: path[path.length - 1]!, trimmed: cut.trimmed };
}

/** The three numbers on the image, as shown on the result page ("—" when there is not enough data, never made up). */
export function shareImageNumbers(view: { distanceMeters: number; durationSeconds?: number; averagePaceSecondsPerKm?: number }): { km: string; time: string; pace: string } {
  const km = view.distanceMeters > 0 ? (view.distanceMeters / 1000).toFixed(2).replace('.', ',') : '—';
  const time = view.durationSeconds !== undefined && view.durationSeconds > 0 ? clock(view.durationSeconds) : '—';
  const p = view.averagePaceSecondsPerKm;
  const pace = p !== undefined && Number.isFinite(p) && p > 0 ? `${Math.floor(Math.round(p) / 60)}:${String(Math.round(p) % 60).padStart(2, '0')}` : '—';
  return { km, time, pace };
}

function clock(seconds: number): string {
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

function validDistances(points: readonly LatLon[], d?: readonly number[]): number[] | undefined {
  if (!d || d.length !== points.length) return undefined;
  for (let i = 1; i < d.length; i++) if (!(d[i]! >= d[i - 1]!)) return undefined;
  return [...d];
}

function lerpLatLon(a: LatLon, b: LatLon, t: number): LatLon {
  return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
}

/** Points at an even pixel spacing, with the route distance at each (linear between the original points). */
function resample(pts: readonly Pt[], dist: readonly number[], maxPoints: number): { points: Pt[]; along: number[] } {
  const px = [0];
  for (let i = 1; i < pts.length; i++) px.push(px[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  const total = px[px.length - 1]!;
  if (total === 0) return { points: [pts[0]!], along: [dist[0]!] };
  const n = Math.max(2, Math.min(maxPoints, Math.ceil(total / 3) + 1));
  const out: Pt[] = [];
  const along: number[] = [];
  let j = 1;
  for (let s = 0; s < n; s++) {
    const target = (total * s) / (n - 1);
    while (j < px.length - 1 && px[j]! < target) j++;
    const seg = px[j]! - px[j - 1]!;
    const t = seg > 0 ? Math.min(1, Math.max(0, (target - px[j - 1]!) / seg)) : 0;
    const a = pts[j - 1]!;
    const b = pts[j]!;
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    along.push(dist[j - 1]! + (dist[j]! - dist[j - 1]!) * t);
  }
  return { points: out, along };
}

/** Moves a point straight away from the nearest point of the route until it is `min` from it. */
function keepAway(p: Pt, path: readonly Pt[], min: number): Pt {
  let best = Infinity;
  let q: Pt = p;
  for (const r of path) {
    const d = Math.hypot(p[0] - r[0], p[1] - r[1]);
    if (d < best) {
      best = d;
      q = r;
    }
  }
  if (best >= min || best === 0) return p;
  return [q[0] + ((p[0] - q[0]) / best) * min, q[1] + ((p[1] - q[1]) / best) * min];
}

/** Drops the points still closer than `min` to the route (no room there) and cuts the line at each gap. */
function splitWhereTooClose(line: readonly Pt[], path: readonly Pt[], min: number): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  for (const p of line) {
    let near = Infinity;
    for (const r of path) near = Math.min(near, Math.hypot(p[0] - r[0], p[1] - r[1]));
    if (near >= min) cur.push(p);
    else if (cur.length) {
      if (cur.length >= 2) out.push(cur);
      cur = [];
    }
  }
  if (cur.length >= 2) out.push(cur);
  return out;
}

function spacing(path: readonly Pt[]): number {
  if (path.length < 2) return 1;
  let total = 0;
  for (let i = 1; i < path.length; i++) total += Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]);
  return Math.max(1e-6, total / (path.length - 1));
}

/** Moving average over ±`r` points; the two ends stay where they are so the lines still meet at the finish. */
function smoothPath(path: readonly Pt[], r: number): Pt[] {
  return path.map((p, i) => {
    if (i === 0 || i === path.length - 1) return p;
    const w = Math.min(r, i, path.length - 1 - i);
    let sx = 0;
    let sy = 0;
    for (let k = i - w; k <= i + w; k++) {
      sx += path[k]![0];
      sy += path[k]![1];
    }
    return [sx / (2 * w + 1), sy / (2 * w + 1)];
  });
}

/** Unit normal (to the left of the direction of travel, on screen) at point i. */
function normalAt(path: readonly Pt[], i: number): Pt {
  const a = path[Math.max(0, i - 2)]!;
  const b = path[Math.min(path.length - 1, i + 2)]!;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = Math.hypot(dx, dy);
  return l > 0 ? [dy / l, -dx / l] : [0, 0];
}

/**
 * Which stored route points a public page may show (a certificate link, which does not expire): the part run, less
 * `meters` at each end so the start and finish (often home) stay private. Indices into `points`, both included;
 * undefined when the part run is too short to show anything after cutting. Unlike the share image (kept on the
 * phone), a short run is never shown whole.
 */
export function publicRouteRange(
  points: readonly LatLon[],
  options: { meters: number; distances?: readonly number[]; coveredMeters?: number },
): { from: number; to: number } | undefined {
  if (points.length < 2) return undefined;
  const dist = validDistances(points, options.distances) ?? cumulativeDistancesMeters(points);
  const end = Math.min(dist[dist.length - 1]!, options.coveredMeters ?? Infinity) - options.meters;
  const start = dist[0]! + options.meters;
  let from = -1;
  let to = -1;
  for (let i = 0; i < dist.length; i++) {
    if (dist[i]! >= start && dist[i]! <= end) {
      if (from < 0) from = i;
      to = i;
    }
  }
  return from >= 0 && to > from ? { from, to } : undefined;
}
