import { describe, expect, it } from 'vitest';
import { cumulativeDistancesMeters } from '../route-metrics/cumulative-distance';
import type { LatLon } from '../shared/haversine';
import { DEFAULT_SHARE_IMAGE_CONFIG, publicRouteRange, shareImageNumbers, shareRouteLayout, trimRouteEnds, type Pt } from './share-image';

// Synthetic routes only (not anyone's real track).
const M_PER_DEG_LAT = 111_195;
/** A straight line north of `meters`, one point every 10 m. */
const north = (meters: number, lat0 = 21): LatLon[] => Array.from({ length: meters / 10 + 1 }, (_, i) => ({ lat: lat0 + (i * 10) / M_PER_DEG_LAT, lon: 105.8 }));
/** Out 2 km north, then back 2 km south-east at a sharp angle: a "V" turn. */
const vTurn = (): LatLon[] => {
  const out = north(2000);
  const top = out[out.length - 1]!;
  const back = Array.from({ length: 200 }, (_, i) => ({ lat: top.lat - ((i + 1) * 9.6) / M_PER_DEG_LAT, lon: top.lon + ((i + 1) * 2.8) / (M_PER_DEG_LAT * Math.cos((21 * Math.PI) / 180)) }));
  return [...out, ...back];
};
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const nearest = (p: Pt, line: readonly Pt[]) => Math.min(...line.map((q) => dist(p, q)));

describe('share image: cutting the ends of the route (privacy)', () => {
  it('cuts 300 m at both ends by distance along the route', () => {
    const r = trimRouteEnds(north(2000), 300);
    expect(r.trimmed).toBe(true);
    expect(r.distances[0]).toBeCloseTo(300, 1);
    expect(r.distances[r.distances.length - 1]).toBeCloseTo(1700, 1);
    const along = cumulativeDistancesMeters(r.points);
    expect(along[along.length - 1]).toBeCloseTo(1400, 0);
  });

  it('keeps a short route whole and says so', () => {
    const r = trimRouteEnds(north(500), 300);
    expect(r.trimmed).toBe(false);
    expect(r.points).toHaveLength(51);
  });

  it('uses the watch distances when they are given (label FILE)', () => {
    const pts = north(1000);
    const watch = pts.map((_, i) => i * 12); // the watch counted 1200 m
    const r = trimRouteEnds(pts, 300, watch);
    expect(r.distances[0]).toBe(300);
    expect(r.distances[r.distances.length - 1]).toBe(900);
  });
});

describe('share image: the route in image pixels', () => {
  const box = DEFAULT_SHARE_IMAGE_CONFIG.routeBox;

  it('fits the route in its box and keeps its proportions', () => {
    // 2 km north and 1 km east: twice as tall as wide on the image.
    const pts: LatLon[] = [
      { lat: 21, lon: 105.8 },
      { lat: 21 + 2000 / M_PER_DEG_LAT, lon: 105.8 },
      { lat: 21 + 2000 / M_PER_DEG_LAT, lon: 105.8 + 1000 / (M_PER_DEG_LAT * Math.cos((21.009 * Math.PI) / 180)) },
    ];
    const l = shareRouteLayout(pts, { trim: false });
    const xs = l.path.map((p) => p[0]);
    const ys = l.path.map((p) => p[1]);
    for (const [x, y] of l.path) {
      expect(x).toBeGreaterThanOrEqual(box.x - 1e-6);
      expect(x).toBeLessThanOrEqual(box.x + box.w + 1e-6);
      expect(y).toBeGreaterThanOrEqual(box.y - 1e-6);
      expect(y).toBeLessThanOrEqual(box.y + box.h + 1e-6);
    }
    const w = Math.max(...xs) - Math.min(...xs);
    const h = Math.max(...ys) - Math.min(...ys);
    expect(h / w).toBeCloseTo(2, 1);
    // North is up: the start (south) is below the turn.
    expect(l.start[1]).toBeGreaterThan(Math.min(...ys));
    expect(l.path.length).toBeLessThanOrEqual(DEFAULT_SHARE_IMAGE_CONFIG.maxPoints);
  });

  it('runs the companion line at an even distance beside a straight route', () => {
    const l = shareRouteLayout(north(3000), { trim: false });
    expect(l.side).toHaveLength(1);
    const mid = l.side[0]!.slice(20, -20);
    for (const p of mid) expect(nearest(p, l.path)).toBeCloseTo(DEFAULT_SHARE_IMAGE_CONFIG.sideOffsetPx, 0);
  });

  it('does not fold the companion line back over the route at a sharp turn', () => {
    const l = shareRouteLayout(vTurn(), { trim: false });
    const off = DEFAULT_SHARE_IMAGE_CONFIG.sideOffsetPx;
    expect(l.side.length).toBeGreaterThan(0);
    for (const piece of l.side) for (const p of piece) expect(nearest(p, l.path)).toBeGreaterThan(off * 0.5);
  });

  it('puts one tick per whole km reached, none inside the cut-off ends', () => {
    const whole = shareRouteLayout(north(4500), { trim: false });
    expect(whole.ticks.map((t) => t.km)).toEqual([1, 2, 3, 4]);
    const cut = shareRouteLayout(north(4500)); // 300 m cut: 300 m .. 4200 m
    expect(cut.trimmed).toBe(true);
    expect(cut.ticks.map((t) => t.km)).toEqual([1, 2, 3, 4]);
    const shortEnd = shareRouteLayout(north(4100)); // 300 .. 3800: km 4 falls in the cut end
    expect(shortEnd.ticks.map((t) => t.km)).toEqual([1, 2, 3]);
  });

  it('draws nothing for a single point or a run that never moved, without dividing by zero', () => {
    expect(shareRouteLayout([{ lat: 21, lon: 105 }]).path).toEqual([]);
    const still = shareRouteLayout([{ lat: 21, lon: 105 }, { lat: 21, lon: 105 }], { trim: false });
    expect(still.path).toEqual([]);
    const straight = shareRouteLayout(north(1000), { trim: false });
    for (const [x, y] of [...straight.path, ...straight.side.flat()]) {
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
    }
  });
});

describe('share image: the numbers', () => {
  it('formats like the result page', () => {
    expect(shareImageNumbers({ distanceMeters: 11_930, durationSeconds: 5572, averagePaceSecondsPerKm: 466 })).toEqual({ km: '11,93', time: '1:32:52', pace: '7:46' });
    expect(shareImageNumbers({ distanceMeters: 5000, durationSeconds: 1450, averagePaceSecondsPerKm: 290 })).toEqual({ km: '5,00', time: '24:10', pace: '4:50' });
  });

  it('shows "—" when a number is missing, never a made-up value', () => {
    expect(shareImageNumbers({ distanceMeters: 0 })).toEqual({ km: '—', time: '—', pace: '—' });
    expect(shareImageNumbers({ distanceMeters: 80, durationSeconds: 30 })).toEqual({ km: '0,08', time: '0:30', pace: '—' });
  });
});

describe('publicRouteRange: what a public certificate may show', () => {
  const line = Array.from({ length: 101 }, (_, i) => ({ lat: 10, lon: 106 + i * 0.0001 })); // ~10.9 m apart, ~1.09 km
  it('cuts the given meters at both ends of the part run', () => {
    const d = line.map((_, i) => i * 10);
    expect(publicRouteRange(line, { meters: 300, distances: d })).toEqual({ from: 30, to: 70 });
    expect(publicRouteRange(line, { meters: 300, distances: d, coveredMeters: 800 })).toEqual({ from: 30, to: 50 });
  });
  it('shows nothing when the run is too short once cut', () => {
    const d = line.map((_, i) => i * 10);
    expect(publicRouteRange(line, { meters: 300, distances: d, coveredMeters: 600 })).toBeUndefined();
    expect(publicRouteRange(line.slice(0, 1), { meters: 0 })).toBeUndefined();
  });
  it('measures along the points when no distances are given', () => {
    const r = publicRouteRange(line, { meters: 300 })!;
    expect(r.from).toBeGreaterThan(25);
    expect(r.to).toBeLessThan(75);
  });
});
