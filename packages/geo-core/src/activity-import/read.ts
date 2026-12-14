import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { unzipSync } from 'fflate';
import { haversineMeters } from '../shared/haversine';
import { decodeFit, FIT_FILE_ACTIVITY, FIT_FILE_COURSE, isFit } from './fit';
import {
  DEFAULT_ACTIVITY_IMPORT_CONFIG,
  type Activity,
  type ActivityFileResult,
  type ActivityFormat,
  type ActivityImportConfig,
  type ActivityPoint,
  type ActivitySource,
} from './types';

type Node = Record<string, unknown>;

const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  isArray: (name) => ['Activity', 'Lap', 'Track', 'Trackpoint', 'Course', 'trk', 'trkseg', 'trkpt', 'rte', 'rtept'].includes(name),
});

const obj = (v: unknown): Node | undefined => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Node) : undefined);
const arr = (v: unknown): Node[] => (Array.isArray(v) ? v.filter((x): x is Node => typeof x === 'object' && x !== null) : []);
const num = (v: unknown): number | undefined => {
  const raw = typeof v === 'string' ? v : typeof v === 'number' ? String(v) : obj(v)?.['#text'];
  if (typeof raw !== 'string' || raw.trim() === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
};
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const time = (v: unknown): number | undefined => {
  const s = str(v);
  if (!s) return undefined;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : undefined;
};

const UNREADABLE = (reason: string): ActivityFileResult => ({ kind: 'UNREADABLE', reason });

/**
 * Reads a run exported from a watch or a running app: TCX, FIT, GPX, or a .zip holding one of them
 * (Garmin "Export Original"). Tells a recorded run (ACTIVITY) from a planned route (COURSE).
 * Everything happens on the device; nothing is sent anywhere.
 */
export function readActivityFile(name: string, bytes: Uint8Array, config: Partial<ActivityImportConfig> = {}): ActivityFileResult {
  const cfg = { ...DEFAULT_ACTIVITY_IMPORT_CONFIG, ...config };
  if (bytes.byteLength > cfg.maxFileBytes) return UNREADABLE(`File lớn quá ${Math.round(cfg.maxFileBytes / 1024 / 1024)} MB.`);
  if (bytes.byteLength === 0) return UNREADABLE('File rỗng.');

  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return readZip(bytes, cfg);
  if (isFit(bytes)) return readFit(name, bytes, cfg);

  let text = new TextDecoder('utf-8').decode(bytes);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (XMLValidator.validate(text) !== true) return UNREADABLE('Không đọc được file. Hãy chọn file .tcx, .fit, .gpx hoặc .zip tải từ Garmin/Strava.');
  const doc = xml.parse(text) as Node;
  if (obj(doc['TrainingCenterDatabase'])) return readTcx(obj(doc['TrainingCenterDatabase'])!, cfg);
  if (obj(doc['gpx'])) return readGpx(name, obj(doc['gpx'])!, cfg);
  return UNREADABLE('File không phải TCX, FIT hay GPX.');
}

function readZip(bytes: Uint8Array, cfg: ActivityImportConfig): ActivityFileResult {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => /\.(fit|tcx|gpx)$/i.test(f.name) && !f.name.startsWith('__MACOSX') });
  } catch {
    return UNREADABLE('Không giải nén được file .zip.');
  }
  const names = Object.keys(files).sort();
  if (names.length === 0) return UNREADABLE('Trong file .zip không có file .fit, .tcx hay .gpx.');
  let course: ActivityFileResult | undefined;
  let last: ActivityFileResult | undefined;
  for (const n of names) {
    const r = readActivityFile(n, files[n]!, cfg);
    if (r.kind === 'ACTIVITY') return r;
    if (r.kind === 'COURSE') course ??= r;
    last = r;
  }
  return course ?? last!;
}

function readFit(name: string, bytes: Uint8Array, cfg: ActivityImportConfig): ActivityFileResult {
  let fit;
  try {
    fit = decodeFit(bytes);
  } catch (e) {
    return UNREADABLE(e instanceof Error ? e.message : 'File FIT hỏng.');
  }
  if (fit.fileType === FIT_FILE_COURSE || /^COURSE_/i.test(name)) return { kind: 'COURSE', format: 'FIT' };
  if (fit.fileType !== undefined && fit.fileType !== FIT_FILE_ACTIVITY) return UNREADABLE('File FIT này không phải buổi chạy.');
  const source: ActivitySource = fit.manufacturer === 'GARMIN' ? 'GARMIN' : fit.manufacturer === 'STRAVA' ? 'STRAVA' : 'OTHER';
  return build('FIT', source, fit.records, cfg, {
    ...(fit.session?.timerSeconds !== undefined ? { timerSeconds: fit.session.timerSeconds } : {}),
    ...(fit.session?.distanceMeters !== undefined ? { distanceMeters: fit.session.distanceMeters } : {}),
  });
}

function readTcx(root: Node, cfg: ActivityImportConfig): ActivityFileResult {
  const activities = arr(obj(root['Activities'])?.['Activity']);
  if (activities.length === 0) {
    if (arr(obj(root['Courses'])?.['Course']).length > 0) return { kind: 'COURSE', format: 'TCX' };
    return UNREADABLE('File TCX không có buổi chạy.');
  }
  const act = activities[0]!;
  const points: ActivityPoint[] = [];
  let timer = 0;
  let lapDistance = 0;
  let hasLapTimes = false;
  for (const lap of arr(act['Lap'])) {
    const t = num(lap['TotalTimeSeconds']);
    if (t !== undefined) {
      timer += t;
      hasLapTimes = true;
    }
    lapDistance += num(lap['DistanceMeters']) ?? 0;
    for (const track of arr(lap['Track'])) {
      for (const tp of arr(track['Trackpoint'])) {
        const at = time(tp['Time']);
        if (at === undefined) continue;
        const p: ActivityPoint = { time: at };
        const pos = obj(tp['Position']);
        const lat = num(pos?.['LatitudeDegrees']);
        const lon = num(pos?.['LongitudeDegrees']);
        if (lat !== undefined && lon !== undefined) Object.assign(p, { lat, lon });
        const d = num(tp['DistanceMeters']);
        if (d !== undefined) p.distanceMeters = d;
        const ele = num(tp['AltitudeMeters']);
        if (ele !== undefined) p.ele = ele;
        const hr = num(obj(tp['HeartRateBpm'])?.['Value']);
        if (hr !== undefined) p.heartRate = hr;
        // Garmin writes running cadence per foot in the TPX extension.
        const tpx = obj(obj(tp['Extensions'])?.['TPX']);
        const runCad = num(tpx?.['RunCadence']);
        if (runCad !== undefined) p.cadence = runCad * 2;
        points.push(p);
      }
    }
  }
  const creator = obj(act['Creator']);
  const device = str(creator?.['Name']);
  const author = str(obj(obj(root['Author'])?.['Name']) ?? obj(root['Author'])?.['Name']);
  const source: ActivitySource = /strava/i.test(author ?? '') ? 'STRAVA' : device || /garmin/i.test(author ?? '') ? 'GARMIN' : 'OTHER';
  return build('TCX', source, points, cfg, {
    ...(hasLapTimes ? { timerSeconds: timer } : {}),
    ...(lapDistance > 0 ? { distanceMeters: lapDistance } : {}),
    ...(device ? { device } : {}),
  });
}

function readGpx(fileName: string, gpx: Node, cfg: ActivityImportConfig): ActivityFileResult {
  const creator = str(gpx['@_creator']) ?? '';
  const tracks = arr(gpx['trk']);
  const raw: Node[] = tracks.flatMap((t) => arr(t['trkseg']).flatMap((s) => arr(s['trkpt'])));
  const timed = raw.filter((p) => time(p['time']) !== undefined);
  // A planned route: a <rte>, a track without times (Garmin courses), or a Garmin "COURSE_" file.
  if (/^COURSE_/i.test(fileName) || raw.length === 0 || timed.length < Math.max(cfg.minPoints, raw.length * 0.9)) {
    if (raw.length > 0 || arr(gpx['rte']).length > 0) return { kind: 'COURSE', format: 'GPX' };
    return UNREADABLE('File GPX không có điểm nào.');
  }
  const points: ActivityPoint[] = [];
  for (const p of timed) {
    const lat = num(p['@_lat']);
    const lon = num(p['@_lon']);
    const point: ActivityPoint = { time: time(p['time'])! };
    if (lat !== undefined && lon !== undefined && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) Object.assign(point, { lat, lon });
    const ele = num(p['ele']);
    if (ele !== undefined) point.ele = ele;
    const ext = obj(obj(p['extensions'])?.['TrackPointExtension']);
    const hr = num(ext?.['hr']);
    if (hr !== undefined) point.heartRate = hr;
    const cad = num(ext?.['cad']);
    // Garmin and Strava GPX write cadence per foot, like FIT.
    if (cad !== undefined) point.cadence = cad * 2;
    points.push(point);
  }
  const name = str(tracks[0]?.['name']) ?? str(obj(gpx['metadata'])?.['name']);
  const source: ActivitySource = /strava/i.test(creator) ? 'STRAVA' : /garmin/i.test(creator) ? 'GARMIN' : 'OTHER';
  return build('GPX', source, points, cfg, name ? { name } : {});
}

/** Sorts, fills each point's distance (device's, or summed from positions), and checks there is a run at all. */
function build(
  format: ActivityFormat,
  source: ActivitySource,
  raw: ActivityPoint[],
  cfg: ActivityImportConfig,
  extra: { timerSeconds?: number; distanceMeters?: number; device?: string; name?: string },
): ActivityFileResult {
  const sorted = [...raw].sort((a, b) => a.time - b.time);
  const deviceDistance = sorted.some((p) => p.distanceMeters !== undefined);
  const points: ActivityPoint[] = [];
  let summed = 0;
  let prevPos: ActivityPoint | undefined;
  let lastDistance = 0;
  for (const p of sorted) {
    if (points.length && p.time === points[points.length - 1]!.time) continue;
    const q = { ...p };
    if (deviceDistance) {
      // The device's distance never goes back; a missing one keeps the last known.
      q.distanceMeters = Math.max(lastDistance, p.distanceMeters ?? lastDistance);
    } else {
      if (p.lat !== undefined && p.lon !== undefined) {
        if (prevPos) summed += haversineMeters({ lat: prevPos.lat!, lon: prevPos.lon! }, { lat: p.lat, lon: p.lon });
        prevPos = p;
      }
      q.distanceMeters = summed;
    }
    lastDistance = q.distanceMeters!;
    points.push(q);
  }
  if (points.length < cfg.minPoints) return UNREADABLE('File không có đủ điểm có giờ để thành một buổi chạy.');
  const total = Math.max(lastDistance, extra.distanceMeters ?? 0);
  if (total <= 0) return UNREADABLE('File không có cự ly (không có tọa độ hay quãng đường).');
  const activity: Activity = {
    format,
    source,
    startedAt: points[0]!.time,
    distanceMeters: deviceDistance && extra.distanceMeters !== undefined ? extra.distanceMeters : total,
    distanceFromPositions: !deviceDistance,
    points,
    ...(extra.timerSeconds !== undefined && extra.timerSeconds > 0 ? { timerSeconds: extra.timerSeconds } : {}),
    ...(extra.device ? { device: extra.device } : {}),
    ...(extra.name ? { name: extra.name } : {}),
  };
  return { kind: 'ACTIVITY', activity };
}
