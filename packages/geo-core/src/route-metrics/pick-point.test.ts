import { describe, expect, it } from 'vitest';
import { indexAtDistance, nearestPointIndex, pointAtDistance } from './pick-point';

describe('FR-043 indexAtDistance', () => {
  const pts = [0, 10, 25, 25, 60].map((distanceMeters) => ({ distanceMeters }));

  it('picks the closest point by distance, clamped to the ends', () => {
    expect(indexAtDistance(pts, -5)).toBe(0);
    expect(indexAtDistance(pts, 4)).toBe(0);
    expect(indexAtDistance(pts, 6)).toBe(1);
    expect(indexAtDistance(pts, 24)).toBe(2);
    expect(indexAtDistance(pts, 59)).toBe(4);
    expect(indexAtDistance(pts, 1000)).toBe(4);
  });

  it('returns -1 for an empty route', () => {
    expect(indexAtDistance([], 5)).toBe(-1);
  });
});

describe('FR-043 nearestPointIndex', () => {
  const pts = [
    { lat: 10, lon: 107 },
    { lat: 10.001, lon: 107 },
    { lat: 10.002, lon: 107.001 },
  ];

  it('finds the nearest point', () => {
    expect(nearestPointIndex(pts, { lat: 10.0011, lon: 107.0001 })).toBe(1);
    expect(nearestPointIndex(pts, { lat: 9, lon: 107 })).toBe(0);
    expect(nearestPointIndex(pts, { lat: 10.002, lon: 107.001 })).toBe(2);
  });

  it('returns -1 for an empty route', () => {
    expect(nearestPointIndex([], { lat: 10, lon: 107 })).toBe(-1);
  });
});

describe('pointAtDistance', () => {
  const pts = [
    { lat: 10, lon: 107, distanceMeters: 0 },
    { lat: 10.001, lon: 107, distanceMeters: 100 },
    { lat: 10.001, lon: 107.002, distanceMeters: 300 },
  ];

  it('interpolates between the surrounding points', () => {
    const mid = pointAtDistance(pts, 50)!;
    expect(mid.lat).toBeCloseTo(10.0005, 9);
    expect(mid.lon).toBe(107);
    const p = pointAtDistance(pts, 200)!;
    expect(p.lat).toBeCloseTo(10.001, 9);
    expect(p.lon).toBeCloseTo(107.001, 9);
  });

  it('returns the exact point at a vertex and clamps outside the route', () => {
    expect(pointAtDistance(pts, 100)).toEqual({ lat: 10.001, lon: 107 });
    expect(pointAtDistance(pts, -10)).toEqual({ lat: 10, lon: 107 });
    expect(pointAtDistance(pts, 999)).toEqual({ lat: 10.001, lon: 107.002 });
  });

  it('returns undefined for an empty route', () => {
    expect(pointAtDistance([], 5)).toBeUndefined();
  });
});
