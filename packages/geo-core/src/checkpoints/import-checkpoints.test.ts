import { describe, expect, it } from 'vitest';
import { parseGpxWaypoints } from '../gpx-import';
import { parseGpx } from '../gpx-import';
import { analyzeRoute } from '../route-metrics/analyze-route';
import { importCheckpoints, withStartAndFinish } from './import-checkpoints';
import { detectDelimiter, normalizeHeader, parseCsvRecords } from './parse-csv';

const M_PER_DEG = 111195;

/** North-south line along lon 107, about 2 km, a point every 11 m. */
function lineRoute(n = 181, back = false) {
  const up = Array.from({ length: n }, (_, i) => [10 + i * 0.0001, 107] as const);
  const coords = back ? [...up, ...up.slice(0, -1).reverse()] : up;
  const pts = coords.map(([lat, lon]) => `<trkpt lat="${lat}" lon="${lon}"/>`).join('');
  const parsed = parseGpx(`<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${pts}</trkseg></trk></gpx>`);
  if (!parsed.ok) throw new Error('route rejected');
  return analyzeRoute(parsed.route);
}
const makeId = (n: number) => `id-${n}`;
const eastLon = (lat: number, meters: number) => 107 + meters / (M_PER_DEG * Math.cos((lat * Math.PI) / 180));

const gpxWith = (wpts: string) => `<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">${wpts}</gpx>`;

function done(r: ReturnType<typeof importCheckpoints>) {
  if (r.status !== 'DONE') throw new Error(`expected DONE, got ${r.status}: ${JSON.stringify(r)}`);
  return r;
}

describe('FR-049 parseGpxWaypoints', () => {
  it('reads name, position, description, comment and type of each <wpt>', () => {
    const r = parseGpxWaypoints(
      gpxWith(`<wpt lat="10.005" lon="107"><name>Trạm 1</name><desc>Có nước</desc><cmt>Mở 6h</cmt><type>WATER_STATION</type><ele>12</ele></wpt><wpt lat="10.01" lon="107"/>`),
    );
    if (!r.ok) throw new Error('rejected');
    expect(r.waypoints).toEqual([
      { index: 1, name: 'Trạm 1', lat: 10.005, lon: 107, description: 'Có nước', comment: 'Mở 6h', type: 'WATER_STATION' },
      { index: 2, lat: 10.01, lon: 107 },
    ]);
  });

  it('gives an empty list for a GPX without waypoints, and reports bad coordinates', () => {
    const none = parseGpxWaypoints(gpxWith('<trk><trkseg/></trk>'));
    expect(none).toEqual({ ok: true, waypoints: [], rejected: [] });
    const bad = parseGpxWaypoints(gpxWith('<wpt lat="95" lon="107"><name>x</name></wpt><wpt lat="10" lon="200"/>'));
    if (!bad.ok) throw new Error('rejected');
    expect(bad.waypoints).toHaveLength(0);
    expect(bad.rejected.map((r) => r.message)).toEqual(['Điểm mốc thứ 1 có vĩ độ không hợp lệ.', 'Điểm mốc thứ 2 có kinh độ không hợp lệ.']);
  });

  it('rejects files that are not GPX', () => {
    expect(parseGpxWaypoints('<kml/>').ok).toBe(false);
  });
});

describe('FR-049 CSV reading helpers', () => {
  it('handles quotes, escaped quotes, CRLF, a BOM and newlines inside quotes', () => {
    const csv = '﻿a,b,c\r\n"x, y","say ""hi""",z\r\n"two\nlines",,end\r\n';
    expect(parseCsvRecords(csv, ',')).toEqual([
      ['a', 'b', 'c'],
      ['x, y', 'say "hi"', 'z'],
      ['two\nlines', '', 'end'],
    ]);
  });

  it('detects the delimiter from the header and normalizes Vietnamese headers', () => {
    expect(detectDelimiter('ten;vido;kinhdo\n')).toBe(';');
    expect(detectDelimiter('a\tb\tc')).toBe('\t');
    expect(detectDelimiter('a,b,c')).toBe(',');
    expect(detectDelimiter('"a;b",c,d')).toBe(',');
    expect(normalizeHeader(' Vĩ độ ')).toBe('vido');
    expect(normalizeHeader('Kinh độ')).toBe('kinhdo');
    expect(normalizeHeader('Mô tả')).toBe('mota');
  });
});

describe('FR-049 importCheckpoints from GPX waypoints', () => {
  it('turns waypoints into checkpoints with the km computed along the route', () => {
    const route = lineRoute();
    const gpx = gpxWith(
      `<wpt lat="10.015" lon="${eastLon(10.015, 10)}"><name>Trạm 2</name><type>aid station</type></wpt>` +
        `<wpt lat="10.005" lon="107"><name>Trạm 1</name><desc>Có nước</desc><cmt>Mở 6h</cmt></wpt>`,
    );
    const r = done(importCheckpoints({ format: 'GPX', content: gpx }, route, undefined, { makeId }));
    expect(r.created.map((c) => c.name)).toEqual(['Trạm 1', 'Trạm 2']); // sorted along the route
    expect(r.created[0]).toMatchObject({ type: 'CHECKPOINT', description: 'Có nước', notes: 'Mở 6h', dataSource: 'ROUTE' });
    expect(r.created[0]!.distanceMeters).toBeCloseTo(0.005 * M_PER_DEG, 0);
    expect(r.created[1]!.type).toBe('AID_STATION');
    expect(r.rejected).toEqual([]);
  });

  it('says NONE_FOUND (not an error) when the GPX has no waypoints, and creates nothing', () => {
    const r = importCheckpoints({ format: 'GPX', content: gpxWith('<trk><trkseg/></trk>') }, lineRoute(), undefined, { makeId });
    expect(r.status).toBe('NONE_FOUND');
  });

  it('rejects waypoints without a name or too far from the route, and imports the rest', () => {
    const route = lineRoute();
    const gpx = gpxWith(
      `<wpt lat="10.005" lon="107"/><wpt lat="10.01" lon="${eastLon(10.01, 300)}"><name>Xa tuyến</name></wpt><wpt lat="10.012" lon="107"><name>Ổn</name></wpt>`,
    );
    const r = done(importCheckpoints({ format: 'GPX', content: gpx }, route, undefined, { makeId }));
    expect(r.created.map((c) => c.name)).toEqual(['Ổn']);
    expect(r.rejected.map((x) => x.code)).toEqual(['NAME_REQUIRED', 'TOO_FAR']);
    expect(r.rejected[0]!.message).toContain('Điểm mốc thứ 1');
  });

  it('returns NEEDS_CHOICE for a waypoint on an out-and-back route, ready for createCheckpointAtKm', () => {
    const route = lineRoute(181, true);
    const gpx = gpxWith('<wpt lat="10.009" lon="107"><name>Trạm giữa</name></wpt>');
    const r = done(importCheckpoints({ format: 'GPX', content: gpx }, route, undefined, { makeId }));
    expect(r.created).toHaveLength(0);
    expect(r.needsChoice).toHaveLength(1);
    expect(r.needsChoice[0]!.candidates).toHaveLength(2);
    expect(r.needsChoice[0]!.draft).toMatchObject({ id: 'id-1', name: 'Trạm giữa', type: 'CHECKPOINT' });
  });

  it('fails on a file that is not GPX', () => {
    const r = importCheckpoints({ format: 'GPX', content: '<kml/>' }, lineRoute(), undefined, { makeId });
    expect(r.status).toBe('FAILED');
  });
});

describe('FR-049 importCheckpoints from CSV', () => {
  const route = lineRoute();

  it('reads km and coordinates, quotes, services and notes', () => {
    const csv = [
      'name,type,km,description,services,notes',
      '"Trạm nước, số 1",water_station,0.5,Có nước,nước|chuối,Mở 6h',
      'Y tế,MEDICAL,1.5,,,',
    ].join('\n');
    const r = done(importCheckpoints({ format: 'CSV', content: csv }, route, undefined, { makeId }));
    expect(r.created).toHaveLength(2);
    expect(r.created[0]).toMatchObject({ name: 'Trạm nước, số 1', type: 'WATER_STATION', distanceMeters: 500, services: ['nước', 'chuối'], notes: 'Mở 6h', description: 'Có nước' });
    expect(r.created[1]).toMatchObject({ name: 'Y tế', type: 'MEDICAL', distanceMeters: 1500 });
  });

  it('accepts Vietnamese headers, semicolons and decimal commas (Excel style)', () => {
    const csv = '﻿Tên;Loại;Vĩ độ;Kinh độ;Mô tả\r\nTrạm A;AID_STATION;10,01;107,0;Có chuối\r\n';
    const r = done(importCheckpoints({ format: 'CSV', content: csv }, route, undefined, { makeId }));
    expect(r.created).toHaveLength(1);
    expect(r.created[0]).toMatchObject({ name: 'Trạm A', type: 'AID_STATION', description: 'Có chuối' });
    expect(r.created[0]!.distanceMeters).toBeCloseTo(0.01 * M_PER_DEG, 0);
  });

  it('uses the km when both km and coordinates are given, and warns if they disagree', () => {
    const csv = ['name,km,lat,lon', 'Khớp,1.0,10.009,107', 'Lệch,1.0,10.015,107'].join('\n');
    const r = done(importCheckpoints({ format: 'CSV', content: csv }, route, undefined, { makeId }));
    expect(r.created.map((c) => c.distanceMeters)).toEqual([1000, 1000]);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toMatchObject({ code: 'KM_COORDINATE_MISMATCH', row: 3 });
  });

  it('rejects bad rows with the row number and imports the good ones', () => {
    const csv = ['name,type,km', ',CHECKPOINT,1', 'Sai loại,BOGUS,1', 'Ngoài tuyến,CHECKPOINT,99', 'Không phải số,CHECKPOINT,abc', 'Tốt,CHECKPOINT,1'].join('\n');
    const r = done(importCheckpoints({ format: 'CSV', content: csv }, route, undefined, { makeId }));
    expect(r.created.map((c) => c.name)).toEqual(['Tốt']);
    expect(r.rejected.map((x) => [x.row, x.code])).toEqual([
      [2, 'NAME_REQUIRED'],
      [3, 'TYPE_INVALID'],
      [4, 'KM_OUT_OF_RANGE'],
      [5, 'NUMBER_INVALID'],
    ]);
    expect(r.rejected[1]!.message).toContain('Dòng 3');
  });

  it('rejects a row with neither km nor a full coordinate', () => {
    const r = done(importCheckpoints({ format: 'CSV', content: 'name,km,lat,lon\nA,,10.01,\n' }, route, undefined, { makeId }));
    expect(r.rejected[0]!.code).toBe('NO_POSITION');
  });

  it('fails when the file lacks the name column or any position column', () => {
    expect(importCheckpoints({ format: 'CSV', content: 'km,type\n1,CHECKPOINT' }, route, undefined, { makeId }).status).toBe('FAILED');
    expect(importCheckpoints({ format: 'CSV', content: 'name,type\nA,CHECKPOINT' }, route, undefined, { makeId }).status).toBe('FAILED');
    expect(importCheckpoints({ format: 'CSV', content: '' }, route, undefined, { makeId }).status).toBe('FAILED');
  });

  it('says NONE_FOUND for a header-only file', () => {
    expect(importCheckpoints({ format: 'CSV', content: 'name,km\n' }, route, undefined, { makeId }).status).toBe('NONE_FOUND');
  });
});

describe('FR-049 START and FINISH are the only checkpoints the system adds', () => {
  const route = lineRoute();

  it('adds START at km 0 and FINISH at the end when missing', () => {
    const out = withStartAndFinish([], route, undefined, (k) => `auto-${k}`);
    expect(out.map((c) => [c.type, c.distanceMeters])).toEqual([
      ['START', 0],
      ['FINISH', route.totalDistanceMeters],
    ]);
  });

  it('keeps imported START/FINISH and does not duplicate them', () => {
    const imported = done(importCheckpoints({ format: 'CSV', content: 'name,type,km\nXuất phát,START,0\nGiữa,CHECKPOINT,1' }, route, undefined, { makeId }));
    const out = withStartAndFinish(imported.created, route, undefined, (k) => `auto-${k}`);
    expect(out.map((c) => c.type)).toEqual(['START', 'CHECKPOINT', 'FINISH']);
    expect(out[0]!.id).toBe('id-1');
  });

  it('does not invent any other checkpoint from an empty import', () => {
    const none = importCheckpoints({ format: 'GPX', content: gpxWith('') }, route, undefined, { makeId });
    expect(none.status).toBe('NONE_FOUND');
  });
});
