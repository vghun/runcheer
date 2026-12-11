import { describe, expect, it } from 'vitest';
import { parseGpx } from './parse-gpx';
import type { GpxImportResult } from './types';

const gpx = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">${body}</gpx>`;
const trkpt = (lat: number | string, lon: number | string, inner = '') => `<trkpt lat="${lat}" lon="${lon}">${inner}</trkpt>`;
const track = (...segments: string[][]) =>
  `<trk><name>Test</name>${segments.map((s) => `<trkseg>${s.join('')}</trkseg>`).join('')}</trk>`;

function okRoute(result: GpxImportResult) {
  if (!result.ok) throw new Error(`expected ok, got: ${result.errors.map((e) => e.message).join(' | ')}`);
  return result;
}
function errors(result: GpxImportResult) {
  if (result.ok) throw new Error('expected failure');
  return result.errors;
}

describe('FR-040 parseGpx: accepted input', () => {
  it('reads track points (trkpt) in file order', () => {
    const { route } = okRoute(parseGpx(gpx(track([trkpt(10.5, 107.1), trkpt(10.501, 107.101)]))));
    expect(route.kind).toBe('TRACK');
    expect(route.points).toEqual([
      { lat: 10.5, lon: 107.1 },
      { lat: 10.501, lon: 107.101 },
    ]);
    expect(route.name).toBe('Test');
    expect(route.dataSource).toBe('ROUTE');
  });

  it('reads route points (rtept)', () => {
    const body = `<rte><name>R</name><rtept lat="10.5" lon="107.1"/><rtept lat="10.501" lon="107.101"/></rte>`;
    const { route } = okRoute(parseGpx(gpx(body)));
    expect(route.kind).toBe('ROUTE');
    expect(route.points).toHaveLength(2);
  });

  it('joins several segments and tracks in order', () => {
    const body =
      track([trkpt(10.5, 107.1), trkpt(10.501, 107.101)], [trkpt(10.502, 107.102)]) +
      track([trkpt(10.503, 107.103)]);
    const { route } = okRoute(parseGpx(gpx(body)));
    expect(route.segmentCount).toBe(3);
    expect(route.points.map((p) => p.lat)).toEqual([10.5, 10.501, 10.502, 10.503]);
  });

  it('accepts a Uint8Array with a UTF-8 BOM', () => {
    const text = gpx(track([trkpt(10.5, 107.1), trkpt(10.501, 107.101)]));
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(text)]);
    expect(okRoute(parseGpx(bytes)).route.points).toHaveLength(2);
  });

  it('uses the track and warns when a route is also present', () => {
    const body = track([trkpt(10.5, 107.1), trkpt(10.501, 107.101)]) + `<rte><rtept lat="1" lon="1"/><rtept lat="1.001" lon="1"/></rte>`;
    const result = okRoute(parseGpx(gpx(body)));
    expect(result.route.kind).toBe('TRACK');
    expect(result.warnings.map((w) => w.code)).toContain('ROUTE_IGNORED_BECAUSE_TRACK_PRESENT');
  });
});

describe('FR-040 parseGpx: rejected input', () => {
  it('AC-009 rejects latitude out of range, naming the point', () => {
    const points = Array.from({ length: 1203 }, (_, i) => trkpt(10 + i * 0.00001, 107));
    points.push(trkpt(91, 107));
    const [error] = errors(parseGpx(gpx(track(points))));
    expect(error?.code).toBe('INVALID_COORDINATE');
    expect(error?.pointIndex).toBe(1204);
    expect(error?.message).toContain('Điểm thứ 1.204 có vĩ độ không hợp lệ');
  });

  it('rejects longitude out of range', () => {
    const [error] = errors(parseGpx(gpx(track([trkpt(10, 107), trkpt(10, -181)]))));
    expect(error?.message).toContain('Điểm thứ 2 có kinh độ không hợp lệ');
  });

  it('rejects a missing or non-numeric coordinate', () => {
    const body = track([`<trkpt lon="107"></trkpt>`, trkpt('abc', 107)]);
    const result = errors(parseGpx(gpx(body)));
    expect(result).toHaveLength(2);
    expect(result.every((e) => e.code === 'INVALID_COORDINATE')).toBe(true);
  });

  it('caps the number of reported errors and says how many were omitted', () => {
    const points = Array.from({ length: 25 }, () => trkpt(95, 107));
    const result = errors(parseGpx(gpx(track(points)), { maxIssuesPerCode: 3 }));
    expect(result.filter((e) => e.code === 'INVALID_COORDINATE')).toHaveLength(3);
    expect(result.at(-1)?.code).toBe('MORE_ISSUES');
  });

  it('rejects malformed XML', () => {
    expect(errors(parseGpx('<gpx><trk></gpx>'))[0]?.code).toBe('INVALID_XML');
  });

  it('rejects XML that is not GPX', () => {
    expect(errors(parseGpx('<kml><Document/></kml>'))[0]?.code).toBe('NOT_GPX');
  });

  it('rejects a file with no points', () => {
    expect(errors(parseGpx(gpx('<metadata><name>x</name></metadata>')))[0]?.code).toBe('NO_POINTS');
  });

  it('rejects a single point', () => {
    expect(errors(parseGpx(gpx(track([trkpt(10, 107)]))))[0]?.code).toBe('TOO_FEW_POINTS');
  });

  it('rejects a file over maxFileBytes (default 20 MB, configurable)', () => {
    const text = gpx(track([trkpt(10, 107), trkpt(10.001, 107)]));
    expect(errors(parseGpx(text, { maxFileBytes: 50 }))[0]?.code).toBe('FILE_TOO_LARGE');
    expect(parseGpx(text).ok).toBe(true);
  });

  it('rejects a non-numeric elevation', () => {
    const body = track([trkpt(10, 107, '<ele>abc</ele>'), trkpt(10.001, 107)]);
    const [error] = errors(parseGpx(gpx(body)));
    expect(error?.code).toBe('INVALID_ELEVATION');
    expect(error?.pointIndex).toBe(1);
  });
});

describe('FR-040 parseGpx: elevation is never invented', () => {
  it('AC-009 marks a file without <ele> as NONE and leaves ele undefined', () => {
    const result = okRoute(parseGpx(gpx(track([trkpt(10, 107), trkpt(10.001, 107)]))));
    expect(result.route.elevation).toEqual({ status: 'NONE', pointsWithElevation: 0 });
    expect(result.route.points.every((p) => p.ele === undefined)).toBe(true);
    expect(result.warnings.map((w) => w.code)).toContain('NO_ELEVATION');
  });

  it('marks FULL when every point has elevation', () => {
    const body = track([trkpt(10, 107, '<ele>5.5</ele>'), trkpt(10.001, 107, '<ele>6</ele>')]);
    const { route } = okRoute(parseGpx(gpx(body)));
    expect(route.elevation).toEqual({ status: 'FULL', pointsWithElevation: 2 });
    expect(route.points.map((p) => p.ele)).toEqual([5.5, 6]);
  });

  it('marks PARTIAL and leaves missing points empty (no interpolation, no zero)', () => {
    const body = track([trkpt(10, 107, '<ele>5</ele>'), trkpt(10.001, 107), trkpt(10.002, 107, '<ele>7</ele>')]);
    const result = okRoute(parseGpx(gpx(body)));
    expect(result.route.elevation).toEqual({ status: 'PARTIAL', pointsWithElevation: 2 });
    expect(result.route.points[1]).toEqual({ lat: 10.001, lon: 107 });
    expect(result.warnings.map((w) => w.code)).toContain('PARTIAL_ELEVATION');
  });

  it('keeps a real elevation of 0', () => {
    const body = track([trkpt(10, 107, '<ele>0</ele>'), trkpt(10.001, 107, '<ele>0</ele>')]);
    const { route } = okRoute(parseGpx(gpx(body)));
    expect(route.elevation.status).toBe('FULL');
    expect(route.points[0]?.ele).toBe(0);
  });
});

describe('FR-040 parseGpx: consistency warnings', () => {
  it('warns on a step above maxStepMeters and keeps the file', () => {
    // 0.02 degrees of latitude is about 2.2 km.
    const result = okRoute(parseGpx(gpx(track([trkpt(10, 107), trkpt(10.001, 107), trkpt(10.021, 107)]))));
    const warning = result.warnings.find((w) => w.code === 'LARGE_STEP');
    expect(warning?.pointIndex).toBe(3);
    expect(warning?.details?.['meters']).toBeGreaterThan(1900);
    expect(result.route.points).toHaveLength(3);
  });

  it('lets the step threshold be configured', () => {
    const text = gpx(track([trkpt(10, 107), trkpt(10.021, 107)]));
    expect(okRoute(parseGpx(text, { maxStepMeters: 5000 })).warnings.some((w) => w.code === 'LARGE_STEP')).toBe(false);
    expect(okRoute(parseGpx(text, { maxStepMeters: 500 })).warnings.some((w) => w.code === 'LARGE_STEP')).toBe(true);
  });

  it('flags a jump across two segments', () => {
    const result = okRoute(parseGpx(gpx(track([trkpt(10, 107), trkpt(10.001, 107)], [trkpt(10.05, 107), trkpt(10.051, 107)]))));
    const warning = result.warnings.find((w) => w.code === 'LARGE_STEP');
    expect(warning?.details?.['acrossSegments']).toBe(true);
  });

  it('warns when time goes backwards, and ignores unreadable time', () => {
    const body = track([
      trkpt(10, 107, '<time>2025-08-09T11:00:10Z</time>'),
      trkpt(10.0001, 107, '<time>2025-08-09T11:00:00Z</time>'),
      trkpt(10.0002, 107, '<time>not a date</time>'),
    ]);
    const result = okRoute(parseGpx(gpx(body)));
    const codes = result.warnings.map((w) => w.code);
    expect(codes).toContain('TIME_NOT_MONOTONIC');
    expect(codes).toContain('INVALID_TIME');
    expect(result.route.points[2]?.time).toBeUndefined();
  });
});
