import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { runMap } from '../pace/run-map';
import { activityOverview, kmMetrics, movingSamples, readActivityFile, thinActivity, type Activity } from '.';

/** Synthetic points along a straight line east from (10, 106): about 1.095 m per 0.00001° of longitude. Not a real place. */
const T0 = Date.UTC(2026, 11, 13, 10, 0, 0);
const LAT = 10;
const lonAt = (meters: number) => 106 + meters / 109_500;
const enc = new TextEncoder();
const file = (s: string) => enc.encode(s);

/** A run: 2.5 km, one point every 10 s at 4 m/s (pace 4:10), and a 60 s pause (no points, no distance) at 1200 m. */
function runPoints() {
  const pts: Array<{ t: number; d: number; hr: number; cad: number }> = [];
  let t = T0;
  for (let d = 0; d <= 2500; d += 40) {
    pts.push({ t, d, hr: 140 + Math.floor(d / 1000) * 10, cad: 85 });
    if (d === 1200) {
      // The watch paused at 1200 m: the next point comes 60 s later at the same distance (as in a real Garmin file).
      t += 60_000;
      pts.push({ t, d, hr: 150, cad: 85 });
    }
    t += 10_000;
  }
  return pts;
}

function tcxActivity(): string {
  const pts = runPoints();
  const tps = pts
    .map(
      (p) => `<Trackpoint><Time>${new Date(p.t).toISOString()}</Time><Position><LatitudeDegrees>${LAT}</LatitudeDegrees><LongitudeDegrees>${lonAt(p.d)}</LongitudeDegrees></Position>
<AltitudeMeters>12.0</AltitudeMeters><DistanceMeters>${p.d}</DistanceMeters><HeartRateBpm><Value>${p.hr}</Value></HeartRateBpm>
<Extensions><ns3:TPX><ns3:RunCadence>${p.cad}</ns3:RunCadence></ns3:TPX></Extensions></Trackpoint>`,
    )
    .join('\n');
  const timer = (pts[pts.length - 1]!.t - T0) / 1000 - 60;
  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
<Activities><Activity Sport="Running"><Id>${new Date(T0).toISOString()}</Id>
<Lap StartTime="${new Date(T0).toISOString()}"><TotalTimeSeconds>${timer}</TotalTimeSeconds><DistanceMeters>2500</DistanceMeters><Track>${tps}</Track></Lap>
<Creator><Name>Forerunner 55</Name></Creator></Activity></Activities></TrainingCenterDatabase>`;
}

/** Writes a FIT file: definitions and data for file_id, record and session. */
function fitFile(type: number, opts: { compressed?: boolean } = {}): Uint8Array {
  const body: number[] = [];
  const u8 = (v: number) => body.push(v & 0xff);
  const u16 = (v: number) => body.push(v & 0xff, (v >> 8) & 0xff);
  const u32 = (v: number) => body.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
  const def = (local: number, global: number, fields: Array<[number, number, number]>) => {
    u8(0x40 | local);
    u8(0);
    u8(0); // little endian
    u16(global);
    u8(fields.length);
    for (const [n, s, b] of fields) body.push(n, s, b);
  };
  const fitTs = (ms: number) => Math.round((ms - Date.UTC(1989, 11, 31)) / 1000);
  def(0, 0, [
    [0, 1, 0x00],
    [1, 2, 0x84],
  ]);
  u8(0);
  u8(type);
  u16(1); // Garmin
  def(1, 20, [
    [253, 4, 0x86],
    [0, 4, 0x85],
    [1, 4, 0x85],
    [5, 4, 0x86],
    [3, 1, 0x02],
    [4, 1, 0x02],
  ]);
  const pts = runPoints();
  pts.forEach((p, i) => {
    u8(1);
    // One record carries an invalid heart rate (0xFF): it must come out absent, not 255.
    u32(fitTs(p.t));
    u32(Math.round((LAT / 180) * 2 ** 31));
    u32(Math.round((lonAt(p.d) / 180) * 2 ** 31));
    u32(p.d * 100);
    u8(i === 3 ? 0xff : p.hr);
    u8(p.cad);
  });
  if (opts.compressed) {
    // A record with a compressed timestamp header (5 s after the last one), no lat/lon/hr.
    def(2, 20, [[5, 4, 0x86]]);
    const lastTs = fitTs(pts[pts.length - 1]!.t);
    u8(0x80 | (2 << 5) | ((lastTs + 5) & 0x1f));
    u32(2510 * 100);
  }
  def(3, 18, [
    [2, 4, 0x86],
    [8, 4, 0x86],
    [9, 4, 0x86],
  ]);
  u8(3);
  u32(fitTs(T0));
  u32(((pts[pts.length - 1]!.t - T0) / 1000 - 60) * 1000);
  u32(2500 * 100);
  const header = [14, 0x10, 0x00, 0x08, body.length & 0xff, (body.length >> 8) & 0xff, (body.length >> 16) & 0xff, 0, 0x2e, 0x46, 0x49, 0x54, 0, 0];
  return new Uint8Array([...header, ...body, 0, 0]);
}

function stravaGpx(): string {
  const pts = runPoints();
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx creator="StravaGPX" version="1.1" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
<metadata><time>${new Date(T0).toISOString()}</time></metadata>
<trk><name>Chạy sáng</name><trkseg>${pts
    .map((p) => `<trkpt lat="${LAT}" lon="${lonAt(p.d)}"><ele>5</ele><time>${new Date(p.t).toISOString()}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${p.hr}</gpxtpx:hr><gpxtpx:cad>${p.cad}</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions></trkpt>`)
    .join('')}</trkseg></trk></gpx>`;
}

const courseGpx = `<?xml version="1.0"?><gpx creator="Garmin Connect" version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
<metadata><name>Tuyến thử</name><time>2026-12-11T09:43:36.000Z</time></metadata>
<trk><name>Tuyến thử</name><trkseg><trkpt lat="10" lon="106"><ele>3</ele></trkpt><trkpt lat="10" lon="106.01"><ele>4</ele></trkpt></trkseg></trk></gpx>`;

function activityOf(result: ReturnType<typeof readActivityFile>): Activity {
  if (result.kind !== 'ACTIVITY') throw new Error(`expected an activity, got ${JSON.stringify(result)}`);
  return result.activity;
}

describe('readActivityFile: telling runs from routes', () => {
  it('reads a Garmin TCX run: device, distance, timer, heart rate, cadence in steps', () => {
    const a = activityOf(readActivityFile('activity_1.tcx', file(tcxActivity())));
    expect(a).toMatchObject({ format: 'TCX', source: 'GARMIN', device: 'Forerunner 55', distanceMeters: 2500, distanceFromPositions: false, startedAt: T0 });
    expect(a.timerSeconds).toBe((runPoints().at(-1)!.t - T0) / 1000 - 60);
    expect(a.points[0]).toMatchObject({ heartRate: 140, cadence: 170, ele: 12, distanceMeters: 0, lat: LAT });
  });

  it('calls a TCX course a COURSE', () => {
    const tcx = `<?xml version="1.0"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Courses><Course><Name>X</Name></Course></Courses></TrainingCenterDatabase>`;
    expect(readActivityFile('c.tcx', file(tcx))).toEqual({ kind: 'COURSE', format: 'TCX' });
  });

  it('decodes a FIT activity, skipping FIT invalid markers and reading compressed timestamps', () => {
    const a = activityOf(readActivityFile('run.fit', fitFile(4, { compressed: true })));
    expect(a).toMatchObject({ format: 'FIT', source: 'GARMIN', distanceMeters: 2500 });
    expect(a.points[3]!.heartRate).toBeUndefined();
    expect(a.points[1]!.lat).toBeCloseTo(LAT, 6);
    expect(a.points[1]!.lon).toBeCloseTo(lonAt(40), 6);
    expect(a.points[0]!.cadence).toBe(170);
    const last = a.points.at(-1)!;
    expect(last.distanceMeters).toBe(2510);
    expect(last.time).toBe(runPoints().at(-1)!.t + 5000);
  });

  it('calls a FIT course (file type 6) and a Garmin COURSE_ file a COURSE', () => {
    expect(readActivityFile('x.fit', fitFile(6))).toEqual({ kind: 'COURSE', format: 'FIT' });
    expect(readActivityFile('COURSE_1.gpx', file(stravaGpx()))).toEqual({ kind: 'COURSE', format: 'GPX' });
  });

  it('reads a Strava GPX run: distance summed from positions, heart rate from the extension', () => {
    const a = activityOf(readActivityFile('Morning_Run.gpx', file(stravaGpx())));
    expect(a).toMatchObject({ format: 'GPX', source: 'STRAVA', name: 'Chạy sáng', distanceFromPositions: true });
    expect(a.distanceMeters).toBeGreaterThan(2450);
    expect(a.distanceMeters).toBeLessThan(2550);
    expect(a.points[0]).toMatchObject({ heartRate: 140, cadence: 170 });
  });

  it('calls a GPX without times a COURSE (Garmin course export)', () => {
    expect(readActivityFile('Tuyen.gpx', file(courseGpx))).toEqual({ kind: 'COURSE', format: 'GPX' });
  });

  it('opens a Garmin "Export Original" zip', () => {
    const zip = zipSync({ '123_ACTIVITY.fit': fitFile(4) });
    expect(activityOf(readActivityFile('123.zip', zip)).format).toBe('FIT');
    expect(readActivityFile('x.zip', zipSync({ 'readme.txt': file('hi') }))).toMatchObject({ kind: 'UNREADABLE' });
  });

  it('refuses broken files with a reason instead of throwing', () => {
    expect(readActivityFile('a.gpx', file('<gpx><trk>'))).toMatchObject({ kind: 'UNREADABLE' });
    expect(readActivityFile('a.fit', fitFile(4).slice(0, 60))).toMatchObject({ kind: 'UNREADABLE' });
    expect(readActivityFile('a.txt', file(''))).toMatchObject({ kind: 'UNREADABLE' });
  });
});

describe('activityOverview: what the history shows', () => {
  it('km times leave the watch pause out, like the watch does (FILE)', () => {
    const a = activityOf(readActivityFile('a.tcx', file(tcxActivity())));
    const o = activityOverview(thinActivity(a));
    expect(o.distanceMeters).toBe(2500);
    expect(o.timerFromDevice).toBe(true);
    // 4 m/s everywhere: 250 s for each whole km (the pause in km 2 taken out), 120 s for the last 480 m.
    expect(o.summary.splits.map((s) => Math.round(s.seconds!))).toEqual([250, 250, 120]);
    // Average = watch timer over the watch distance (2500 m in the lap): 620 s / 2.5 km.
    expect(o.averagePaceSecondsPerKm).toBeCloseTo(248, 0);
    expect(o.metrics.map((m) => m.avgHeartRate)).toEqual([140, 150, 160]);
    expect(o.metrics[0]!.avgCadence).toBe(170);
    expect(o.path.length).toBe(a.points.length);
  });

  it('keeps recorded times when the file shows no pause', () => {
    const pts = runPoints().map((p) => ({ time: p.t, distanceMeters: p.d }));
    expect(movingSamples(pts, T0)).toEqual(pts.map((p) => ({ time: p.time, progressMeters: p.distanceMeters })));
  });

  it('kmMetrics leaves kms without a sensor value empty', () => {
    const samples = [
      { time: 1, progressMeters: 0 },
      { time: 2, progressMeters: 1500 },
    ];
    const splits = [
      { index: 1, fromMeters: 0, toMeters: 1000, partial: false, status: 'OK' as const },
      { index: 2, fromMeters: 1000, toMeters: 1500, partial: true, status: 'OK' as const },
    ];
    expect(kmMetrics(samples, [{ time: 1, heartRate: 150 }, { time: 2 }], splits)).toEqual([{ index: 1, avgHeartRate: 150, maxHeartRate: 150 }, { index: 2 }]);
  });
});

describe('thinActivity', () => {
  it('keeps the first and last points and both ends of a pause', () => {
    const a = activityOf(readActivityFile('a.tcx', file(tcxActivity())));
    const thin = thinActivity(a, 10);
    expect(thin.points[0]!.time).toBe(a.points[0]!.time);
    expect(thin.points.at(-1)!.time).toBe(a.points.at(-1)!.time);
    expect(thin.points.length).toBeLessThanOrEqual(12);
    expect(thin.points.some((p, i) => i > 0 && p.time - thin.points[i - 1]!.time >= 60_000 && p.distanceMeters - thin.points[i - 1]!.distanceMeters < 5)).toBe(true);
  });
});

describe('runMap with the watch distance', () => {
  it('puts the km mark where the watch counted 1 km, not where the line measures 1 km', () => {
    const route = [0, 500, 1000, 1500].map((m) => ({ lat: LAT, lon: lonAt(m) }));
    // The watch counted 10% less than the line: its 1 km is at 1100 m along the line.
    const watch = [0, 450, 900, 1350];
    const summary = { distanceMeters: 1350, splits: [{ index: 1, fromMeters: 0, toMeters: 1000, partial: false, status: 'OK' as const, seconds: 300, pace: { secondsPerKm: 300 } }] };
    const own = runMap(route, summary, watch).marks[0]!;
    const line = runMap(route, summary).marks[0]!;
    expect(own.lon).toBeCloseTo(lonAt(1000 + (100 / 450) * 500), 5);
    expect(line.lon).toBeCloseTo(lonAt(1000), 5);
  });
});

describe('storedImportOverview', () => {
  it('gives the same numbers from the stored run as from the file before it was sent', async () => {
    const { storedImportOverview } = await import('.');
    const a = activityOf(readActivityFile('a.tcx', file(tcxActivity())));
    const sent = thinActivity(a);
    const before = activityOverview(sent);
    const after = storedImportOverview({
      startedAt: sent.startedAt,
      samples: sent.points.map((p) => ({ time: p.time, progressMeters: p.distanceMeters })),
      metrics: sent.points.map((p) => ({ time: p.time, heartRate: p.heartRate!, cadence: p.cadence! })),
      timerSeconds: sent.timerSeconds!,
      distanceMeters: sent.distanceMeters,
    });
    expect(after.summary).toEqual(before.summary);
    expect(after.metrics).toEqual(before.metrics);
    expect(after.durationSeconds).toBe(before.durationSeconds);
  });
});
