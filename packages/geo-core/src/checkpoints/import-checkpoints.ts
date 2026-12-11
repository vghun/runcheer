import { DEFAULT_GPX_IMPORT_CONFIG } from '../gpx-import/config';
import { parseGpxWaypoints } from '../gpx-import/parse-waypoints';
import type { AnalyzedRoute } from '../route-metrics/analyze-route';
import { pointAtDistance } from '../route-metrics/pick-point';
import type { RouteStats } from '../route-metrics/route-stats';
import { haversineMeters } from '../shared/haversine';
import { DEFAULT_CHECKPOINT_CONFIG, type CheckpointConfig } from './config';
import {
  CHECKPOINT_TYPES,
  createCheckpointAtCoordinates,
  createCheckpointAtKm,
  sortCheckpoints,
  type Checkpoint,
  type CheckpointDraft,
  type CheckpointType,
  type PlacementCandidate,
} from './create-checkpoint';
import { detectDelimiter, normalizeHeader, parseCsvRecords } from './parse-csv';

export type CheckpointImportSource = { format: 'GPX'; content: string | Uint8Array } | { format: 'CSV'; content: string };

export interface CheckpointImportOptions {
  /** Makes the id of the n-th checkpoint of this import (n starts at 1). Passed in so the import stays pure. */
  makeId: (n: number) => string;
  config?: Partial<CheckpointConfig>;
  maxFileBytes?: number;
}

export interface ImportIssue {
  code: string;
  /** Vietnamese, user-facing. */
  message: string;
  /** Row of the CSV (the header is row 1) or number of the <wpt> in the GPX. */
  row?: number;
}

/** A row near several places on the route: the Runner picks the km, then createCheckpointAtKm(route, stats, draft, km). */
export interface PendingChoice {
  row: number;
  draft: CheckpointDraft;
  candidates: PlacementCandidate[];
  message: string;
}

export interface RejectedRow {
  row: number;
  name?: string;
  code: string;
  message: string;
}

export type CheckpointImportResult =
  | { status: 'FAILED'; errors: ImportIssue[] }
  /** The file has no checkpoints. Not an error: the Runner adds them by hand on the map. */
  | { status: 'NONE_FOUND'; message: string }
  | { status: 'DONE'; created: Checkpoint[]; needsChoice: PendingChoice[]; rejected: RejectedRow[]; warnings: ImportIssue[] };

interface RawEntry {
  row: number;
  name?: string;
  type?: string;
  lat?: number;
  lon?: number;
  km?: number;
  description?: string;
  services?: string[];
  notes?: string;
  /** CSV types are checked strictly; GPX <type> is free text and falls back to CHECKPOINT. */
  strictType: boolean;
  /** "Dòng 5" or "Điểm mốc thứ 5". */
  label: string;
  /** Problems found while reading the row (bad numbers). */
  readErrors: string[];
}

function resolveType(raw: string | undefined): CheckpointType | undefined {
  if (!raw) return undefined;
  const key = raw.trim().toUpperCase().replace(/[\s-]+/g, '_');
  return (CHECKPOINT_TYPES as readonly string[]).includes(key) ? (key as CheckpointType) : undefined;
}

const HEADERS = {
  name: ['name', 'ten', 'tencheckpoint', 'checkpoint'],
  type: ['type', 'loai'],
  lat: ['lat', 'latitude', 'vido'],
  lon: ['lon', 'lng', 'long', 'longitude', 'kinhdo'],
  km: ['km', 'distancekm', 'kmdoctuyen', 'culy'],
  description: ['description', 'desc', 'mota'],
  services: ['services', 'dichvu'],
  notes: ['notes', 'note', 'ghichu'],
} as const;

function parseDecimal(raw: string, commaIsDecimal: boolean): number | undefined {
  const trimmed = raw.trim();
  const s = commaIsDecimal ? trimmed.replace(/,/g, '.') : trimmed;
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

function readCsv(content: string): { entries: RawEntry[] } | { errors: ImportIssue[] } {
  const delimiter = detectDelimiter(content);
  const records = parseCsvRecords(content, delimiter);
  const header = records[0];
  if (!header) return { errors: [{ code: 'EMPTY_FILE', message: 'File CSV trống.' }] };

  const columns = header.map(normalizeHeader);
  const col = (names: readonly string[]) => columns.findIndex((c) => names.includes(c));
  const idx = Object.fromEntries((Object.keys(HEADERS) as Array<keyof typeof HEADERS>).map((k) => [k, col(HEADERS[k])])) as Record<keyof typeof HEADERS, number>;

  const errors: ImportIssue[] = [];
  if (idx.name < 0) errors.push({ code: 'MISSING_COLUMN', message: 'File CSV thiếu cột tên (name hoặc "Tên").' });
  if (idx.km < 0 && (idx.lat < 0 || idx.lon < 0)) {
    errors.push({ code: 'MISSING_COLUMN', message: 'File CSV cần cột km (km dọc tuyến) hoặc cả hai cột vĩ độ và kinh độ (lat, lon).' });
  }
  if (errors.length > 0) return { errors };

  const commaIsDecimal = delimiter !== ',';
  const entries: RawEntry[] = records.slice(1).map((fields, i) => {
    const row = i + 2;
    const get = (k: keyof typeof HEADERS) => (idx[k] >= 0 ? (fields[idx[k]] ?? '').trim() : '');
    const entry: RawEntry = { row, strictType: true, label: `Dòng ${row}`, readErrors: [] };
    const num = (k: 'lat' | 'lon' | 'km', label: string) => {
      const raw = get(k);
      if (raw === '') return undefined;
      const n = parseDecimal(raw, commaIsDecimal);
      if (n === undefined) entry.readErrors.push(`${label} "${raw}" không phải số.`);
      return n;
    };
    const name = get('name');
    if (name) entry.name = name;
    const type = get('type');
    if (type) entry.type = type;
    const lat = num('lat', 'Vĩ độ');
    const lon = num('lon', 'Kinh độ');
    const km = num('km', 'Km');
    if (lat !== undefined) entry.lat = lat;
    if (lon !== undefined) entry.lon = lon;
    if (km !== undefined) entry.km = km;
    const description = get('description');
    if (description) entry.description = description;
    const notes = get('notes');
    if (notes) entry.notes = notes;
    const services = get('services')
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
    if (services.length > 0) entry.services = services;
    return entry;
  });
  return { entries };
}

function readGpx(content: string | Uint8Array, maxFileBytes: number): { entries: RawEntry[]; rejected: RejectedRow[] } | { errors: ImportIssue[] } {
  const parsed = parseGpxWaypoints(content, { maxFileBytes });
  if (!parsed.ok) return { errors: parsed.errors.map((e) => ({ code: e.code, message: e.message })) };
  const entries: RawEntry[] = parsed.waypoints.map((w) => {
    const entry: RawEntry = { row: w.index, lat: w.lat, lon: w.lon, strictType: false, label: `Điểm mốc thứ ${w.index}`, readErrors: [] };
    if (w.name) entry.name = w.name;
    if (w.type) entry.type = w.type;
    if (w.description) entry.description = w.description;
    if (w.comment) entry.notes = w.comment;
    return entry;
  });
  const rejected: RejectedRow[] = parsed.rejected.map((r) => ({ row: r.index, code: 'COORDINATE_INVALID', message: r.message }));
  return { entries, rejected };
}

/**
 * FR-049: import checkpoints from the organizer's file: GPX waypoints (<wpt>) or CSV.
 * Nothing is created beyond what the file lists. A file without checkpoints gives NONE_FOUND.
 *
 * CSV: a header row, then one checkpoint per row. Columns (case and accents ignored, others skipped):
 * name | ten, type | loai, km | culy, lat | vido, lon | kinhdo, description | mota,
 * services | dichvu (separated by "|"), notes | ghichu. Delimiter: comma, semicolon or tab; with semicolon
 * or tab, a decimal comma ("10,5") is accepted. Needs the name column and either km or both lat and lon.
 * A row with km uses the km; with only coordinates the km is computed like createCheckpointAtCoordinates.
 */
export function importCheckpoints(
  source: CheckpointImportSource,
  route: AnalyzedRoute,
  stats: RouteStats | undefined,
  options: CheckpointImportOptions,
): CheckpointImportResult {
  const cfg: CheckpointConfig = { ...DEFAULT_CHECKPOINT_CONFIG, ...options.config };
  const maxFileBytes = options.maxFileBytes ?? DEFAULT_GPX_IMPORT_CONFIG.maxFileBytes;

  let read: ReturnType<typeof readGpx> | ReturnType<typeof readCsv>;
  if (source.format === 'GPX') read = readGpx(source.content, maxFileBytes);
  else if (new TextEncoder().encode(source.content).length > maxFileBytes) {
    read = { errors: [{ code: 'FILE_TOO_LARGE', message: 'File CSV lớn hơn mức cho phép.' }] };
  } else read = readCsv(source.content);
  if ('errors' in read) return { status: 'FAILED', errors: read.errors };

  const rejected: RejectedRow[] = 'rejected' in read ? [...read.rejected] : [];
  if (read.entries.length === 0 && rejected.length === 0) {
    return { status: 'NONE_FOUND', message: 'File không có checkpoint nào. Bạn có thể thêm checkpoint thủ công trên bản đồ.' };
  }

  const created: Checkpoint[] = [];
  const needsChoice: PendingChoice[] = [];
  const warnings: ImportIssue[] = [];
  const reject = (e: RawEntry, code: string, message: string) => rejected.push({ row: e.row, ...(e.name ? { name: e.name } : {}), code, message: `${e.label}${e.name ? ` (${e.name})` : ''}: ${message}` });

  let n = 0;
  for (const e of read.entries) {
    if (e.readErrors.length > 0) {
      reject(e, 'NUMBER_INVALID', e.readErrors.join(' '));
      continue;
    }
    if (!e.name) {
      reject(e, 'NAME_REQUIRED', 'thiếu tên checkpoint.');
      continue;
    }
    let type: CheckpointType = 'CHECKPOINT';
    if (e.type) {
      const resolved = resolveType(e.type);
      if (resolved) type = resolved;
      else if (e.strictType) {
        reject(e, 'TYPE_INVALID', `loại "${e.type}" không hợp lệ (dùng một trong: ${CHECKPOINT_TYPES.join(', ')}).`);
        continue;
      }
    }
    n += 1;
    const draft: CheckpointDraft = { id: options.makeId(n), name: e.name, type };
    if (e.description) draft.description = e.description;
    if (e.services) draft.services = e.services;
    if (e.notes) draft.notes = e.notes;

    if (e.km !== undefined) {
      const out = createCheckpointAtKm(route, stats, draft, e.km * 1000);
      if (out.status === 'INVALID') {
        reject(e, out.errors[0]!.code, out.errors.map((x) => x.message).join(' '));
        continue;
      }
      created.push(out.checkpoint);
      if (e.lat !== undefined && e.lon !== undefined) {
        const at = pointAtDistance(route.points, e.km * 1000);
        if (at && haversineMeters(at, { lat: e.lat, lon: e.lon }) > cfg.maxDistanceFromRouteMeters) {
          warnings.push({ code: 'KM_COORDINATE_MISMATCH', row: e.row, message: `${e.label} (${e.name}): tọa độ không khớp với km đã ghi, đã dùng km.` });
        }
      }
      continue;
    }

    if (e.lat === undefined || e.lon === undefined) {
      reject(e, 'NO_POSITION', 'không có km cũng không có đủ vĩ độ và kinh độ.');
      continue;
    }
    const placed = createCheckpointAtCoordinates(route, stats, draft, { lat: e.lat, lon: e.lon }, cfg);
    if (placed.status === 'CREATED') created.push(placed.checkpoint);
    else if (placed.status === 'NEEDS_CHOICE') needsChoice.push({ row: e.row, draft, candidates: placed.candidates, message: `${e.label} (${e.name}): ${placed.message}` });
    else if (placed.status === 'TOO_FAR') reject(e, 'TOO_FAR', placed.message);
    else reject(e, placed.errors[0]!.code, placed.errors.map((x) => x.message).join(' '));
  }

  rejected.sort((a, b) => a.row - b.row);
  return { status: 'DONE', created: sortCheckpoints(created), needsChoice, rejected, warnings };
}

/**
 * FR-049: the only checkpoints the system may add by itself are START and FINISH.
 * Adds them (km 0 and the end of the route) when the list has none of that type.
 */
export function withStartAndFinish(
  checkpoints: readonly Checkpoint[],
  route: AnalyzedRoute,
  stats: RouteStats | undefined,
  makeId: (kind: 'START' | 'FINISH') => string,
): Checkpoint[] {
  const out = [...checkpoints];
  const add = (type: 'START' | 'FINISH', name: string, km: number) => {
    if (out.some((c) => c.type === type)) return;
    const made = createCheckpointAtKm(route, stats, { id: makeId(type), name, type }, km);
    if (made.status === 'CREATED') out.push(made.checkpoint);
  };
  add('START', 'Xuất phát', 0);
  add('FINISH', 'Về đích', route.totalDistanceMeters);
  return sortCheckpoints(out);
}
