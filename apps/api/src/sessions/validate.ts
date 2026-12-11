import type {
  CheckpointData, CheckpointTypeName, LiveState, RouteData, SampleData, SessionUpdateInput, SessionsConfig, StartSessionInput,
} from './types.js';

export type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

const CHECKPOINT_TYPES: CheckpointTypeName[] = ['START', 'FINISH', 'WATER_STATION', 'AID_STATION', 'MEDICAL', 'CHECKPOINT', 'CUSTOM'];
const MATCH_STATUSES = ['ON_ROUTE', 'DEVIATING', 'OFF_ROUTE', 'IGNORED_LOW_ACCURACY', 'IGNORED_STALE', 'NO_ROUTE'];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isLat = (v: unknown): v is number => isNum(v) && v >= -90 && v <= 90;
const isLon = (v: unknown): v is number => isNum(v) && v >= -180 && v <= 180;
/**
 * Times are whole epoch milliseconds (bigint columns). iOS reports location times with a fraction of a millisecond:
 * rounded here, so a run is never refused (or a database write failed) over a sub-millisecond part.
 */
const ms = (v: number): number => Math.round(v);
const fail = (message: string): { ok: false; message: string } => ({ ok: false, message });
const text = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.length <= max ? v : undefined);

/** Whitelists fields: anything the Runner's app sends beyond the known ones is dropped, never stored. */
function parseRoute(raw: unknown, cfg: SessionsConfig): Parsed<RouteData> {
  if (!isObj(raw) || !Array.isArray(raw['points'])) return fail('Tuyến không hợp lệ.');
  if (raw['points'].length < 2) return fail('Tuyến cần ít nhất 2 điểm.');
  if (raw['points'].length > cfg.maxRoutePoints) return fail(`Tuyến tối đa ${cfg.maxRoutePoints} điểm.`);
  const points: RouteData['points'] = [];
  for (const [i, p] of raw['points'].entries()) {
    if (!isObj(p) || !isLat(p['lat']) || !isLon(p['lon'])) return fail(`Điểm thứ ${i + 1} của tuyến có tọa độ không hợp lệ.`);
    if (p['ele'] !== undefined && !isNum(p['ele'])) return fail(`Điểm thứ ${i + 1} của tuyến có độ cao không hợp lệ.`);
    points.push(p['ele'] === undefined ? { lat: p['lat'], lon: p['lon'] } : { lat: p['lat'], lon: p['lon'], ele: p['ele'] });
  }
  const source = raw['elevationSource'];
  if (source !== 'GPX' && source !== 'DEM' && source !== 'NONE') return fail('Nguồn độ cao của tuyến không hợp lệ.');
  const route: RouteData = { points, elevationSource: source };
  const name = text(raw['name'], 200);
  if (name) route.name = name;
  const provider = text(raw['elevationProvider'], 100);
  if (source === 'DEM' && provider) route.elevationProvider = provider;
  return { ok: true, value: route };
}

function parseCheckpoints(raw: unknown, cfg: SessionsConfig): Parsed<CheckpointData[]> {
  if (raw === undefined) return { ok: true, value: [] };
  if (!Array.isArray(raw) || raw.length > cfg.maxCheckpoints) return fail(`Tối đa ${cfg.maxCheckpoints} checkpoint.`);
  const out: CheckpointData[] = [];
  for (const [i, c] of raw.entries()) {
    const bad = (why: string) => fail(`Checkpoint thứ ${i + 1}: ${why}`);
    if (!isObj(c)) return bad('không hợp lệ.');
    const id = text(c['id'], 100);
    const name = text(c['name'], 200);
    if (!id || !name) return bad('thiếu mã hoặc tên.');
    if (!CHECKPOINT_TYPES.includes(c['type'] as CheckpointTypeName)) return bad('loại không hợp lệ.');
    if (!isNum(c['distanceMeters']) || c['distanceMeters'] < 0) return bad('vị trí trên tuyến không hợp lệ.');
    if (!isLat(c['lat']) || !isLon(c['lon'])) return bad('tọa độ không hợp lệ.');
    const cp: CheckpointData = {
      id, name, type: c['type'] as CheckpointTypeName, distanceMeters: c['distanceMeters'], lat: c['lat'], lon: c['lon'], dataSource: 'ROUTE',
    };
    if (isNum(c['elevationMeters'])) cp.elevationMeters = c['elevationMeters'];
    if (c['elevationSource'] === 'GPX' || c['elevationSource'] === 'DEM') cp.elevationSource = c['elevationSource'];
    const description = text(c['description'], 1000);
    if (description) cp.description = description;
    const notes = text(c['notes'], 1000);
    if (notes) cp.notes = notes;
    if (Array.isArray(c['services'])) cp.services = c['services'].filter((s): s is string => typeof s === 'string' && s.length <= 100).slice(0, 20);
    if (c['confirmed'] === true && isNum(c['confirmedAt'])) {
      cp.confirmed = true;
      cp.confirmedAt = c['confirmedAt'];
    }
    out.push(cp);
  }
  return { ok: true, value: out };
}

export function parseStartInput(raw: unknown, cfg: SessionsConfig): Parsed<StartSessionInput> {
  if (!isObj(raw)) return fail('Dữ liệu không hợp lệ.');
  const route = parseRoute(raw['route'], cfg);
  if (!route.ok) return route;
  const checkpoints = parseCheckpoints(raw['checkpoints'], cfg);
  if (!checkpoints.ok) return checkpoints;
  const input: StartSessionInput = { route: route.value, checkpoints: checkpoints.value };
  const raceName = text(raw['raceName'], 200);
  if (raceName?.trim()) input.raceName = raceName.trim();
  return { ok: true, value: input };
}

function parseLive(raw: Record<string, unknown>): Parsed<LiveState> {
  const live: LiveState = {};
  const m = raw['match'];
  if (m !== undefined) {
    if (!isObj(m) || typeof m['status'] !== 'string' || !MATCH_STATUSES.includes(m['status'])) return fail('Trạng thái khớp tuyến không hợp lệ.');
    live.match = { status: m['status'] as NonNullable<LiveState['match']>['status'] };
    const c = m['confidence'];
    if (c !== undefined) {
      if (!isObj(c) || !isNum(c['value']) || (c['level'] !== 'HIGH' && c['level'] !== 'MEDIUM' && c['level'] !== 'LOW')) return fail('Độ tin cậy không hợp lệ.');
      live.match.confidence = { value: c['value'], level: c['level'] };
    }
  }
  const f = raw['lastFix'];
  if (f !== undefined) {
    if (!isObj(f) || !isLat(f['lat']) || !isLon(f['lon']) || !isNum(f['time'])) return fail('Vị trí GPS không hợp lệ.');
    live.lastFix = { lat: f['lat'], lon: f['lon'], time: ms(f['time']) };
  }
  if (raw['gpsLostSinceMs'] !== undefined) {
    if (!isNum(raw['gpsLostSinceMs'])) return fail('Thời điểm mất GPS không hợp lệ.');
    live.gpsLostSinceMs = ms(raw['gpsLostSinceMs']);
  }
  return { ok: true, value: live };
}

export function parseUpdateInput(raw: unknown, cfg: SessionsConfig): Parsed<SessionUpdateInput> {
  if (!isObj(raw)) return fail('Dữ liệu không hợp lệ.');
  const rawSamples = raw['samples'] ?? [];
  if (!Array.isArray(rawSamples) || rawSamples.length > cfg.maxSamplesPerUpdate) return fail(`Mỗi lần gửi tối đa ${cfg.maxSamplesPerUpdate} mẫu tiến độ.`);
  const samples: SampleData[] = [];
  for (const s of rawSamples) {
    if (!isObj(s) || !isNum(s['time']) || !isNum(s['progressMeters']) || s['progressMeters'] < 0) return fail('Mẫu tiến độ không hợp lệ.');
    samples.push({ time: ms(s['time']), progressMeters: s['progressMeters'] });
  }
  const live = parseLive(raw);
  if (!live.ok) return live;
  return { ok: true, value: { samples, ...live.value } };
}
