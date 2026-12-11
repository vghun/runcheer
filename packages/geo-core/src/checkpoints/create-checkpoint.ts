import { smoothedElevationAt } from '../elevation/profile';
import type { ProgressCheckpoint } from '../progress/route-progress';
import type { AnalyzedRoute } from '../route-metrics/analyze-route';
import { pointAtDistance } from '../route-metrics/pick-point';
import type { RouteStats } from '../route-metrics/route-stats';
import { projectOnSegment } from '../shared/project';
import { DEFAULT_CHECKPOINT_CONFIG, type CheckpointConfig } from './config';

export const CHECKPOINT_TYPES = ['START', 'FINISH', 'WATER_STATION', 'AID_STATION', 'MEDICAL', 'CHECKPOINT', 'CUSTOM'] as const;
export type CheckpointType = (typeof CHECKPOINT_TYPES)[number];

/** What the Runner fills in. The id comes from the caller (a UUID from storage), so this stays pure. */
export interface CheckpointDraft {
  id: string;
  name: string;
  type: CheckpointType;
  description?: string;
  /** Services available there, e.g. "nước", "chuối". */
  services?: string[];
  notes?: string;
}

/** FR-048 checkpoint. Position and elevation come from the route file (label ROUTE), so they are never invented. */
export interface Checkpoint extends ProgressCheckpoint {
  type: CheckpointType;
  /** The point on the route at `distanceMeters`. */
  lat: number;
  lon: number;
  /** Smoothed route elevation there. Absent when the route has no reliable elevation. */
  elevationMeters?: number;
  elevationSource?: 'GPX' | 'DEM';
  description?: string;
  services?: string[];
  notes?: string;
  /** When the Runner confirmed passing it (epoch ms). Set together with `confirmed`. Label: CONFIRMED. */
  confirmedAt?: number;
  dataSource: 'ROUTE';
}

export interface CheckpointIssue {
  code: 'ID_REQUIRED' | 'NAME_REQUIRED' | 'TYPE_INVALID' | 'KM_OUT_OF_RANGE' | 'COORDINATE_INVALID';
  /** Vietnamese, user-facing. */
  message: string;
}

export interface PlacementCandidate {
  distanceMeters: number;
  lat: number;
  lon: number;
  /** How far the picked point is from the route at this place. */
  deviationMeters: number;
}

export type CreateCheckpointResult =
  | { status: 'CREATED'; checkpoint: Checkpoint }
  | { status: 'INVALID'; errors: CheckpointIssue[] };

export type PlaceByCoordinateResult =
  | { status: 'CREATED'; checkpoint: Checkpoint; deviationMeters: number }
  /** The point is close to several places on the route: ask the Runner which km is right, then call createCheckpointAtKm. */
  | { status: 'NEEDS_CHOICE'; candidates: PlacementCandidate[]; message: string }
  | { status: 'TOO_FAR'; nearestDeviationMeters: number; message: string }
  | { status: 'INVALID'; errors: CheckpointIssue[] };

/** Names shown to users for each type. */
export const CHECKPOINT_TYPE_LABELS: Record<CheckpointType, string> = {
  START: 'Xuất phát',
  FINISH: 'Về đích',
  WATER_STATION: 'Trạm nước',
  AID_STATION: 'Trạm tiếp tế',
  MEDICAL: 'Y tế',
  CHECKPOINT: 'Checkpoint',
  CUSTOM: 'Tùy chọn',
};

const decimal = (value: number, digits: number) => value.toFixed(digits).replace('.', ',');

function validateDraft(draft: CheckpointDraft): CheckpointIssue[] {
  const issues: CheckpointIssue[] = [];
  if (!draft.id.trim()) issues.push({ code: 'ID_REQUIRED', message: 'Checkpoint cần có mã định danh.' });
  if (!draft.name.trim()) issues.push({ code: 'NAME_REQUIRED', message: 'Checkpoint cần có tên.' });
  if (!(CHECKPOINT_TYPES as readonly string[]).includes(draft.type)) {
    issues.push({ code: 'TYPE_INVALID', message: `Loại checkpoint không hợp lệ: ${String(draft.type)}.` });
  }
  return issues;
}

/**
 * FR-048: create a checkpoint at a km along the route. The Runner picked the km, or chose it among the
 * candidates of createCheckpointAtCoordinates. Position and elevation are read from the route.
 */
export function createCheckpointAtKm(
  route: AnalyzedRoute,
  stats: RouteStats | undefined,
  draft: CheckpointDraft,
  distanceMeters: number,
): CreateCheckpointResult {
  const errors = validateDraft(draft);
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0 || distanceMeters > route.totalDistanceMeters) {
    errors.push({
      code: 'KM_OUT_OF_RANGE',
      message: `Vị trí phải nằm trên tuyến, từ km 0,0 đến km ${decimal(route.totalDistanceMeters / 1000, 1)}.`,
    });
  }
  const position = errors.length === 0 ? pointAtDistance(route.points, distanceMeters) : undefined;
  if (errors.length > 0 || !position) return { status: 'INVALID', errors };

  const checkpoint: Checkpoint = {
    id: draft.id.trim(),
    name: draft.name.trim(),
    type: draft.type,
    distanceMeters,
    lat: position.lat,
    lon: position.lon,
    dataSource: 'ROUTE',
  };
  if (stats?.elevation.status === 'AVAILABLE') {
    const elevation = smoothedElevationAt(stats.elevation.profile, distanceMeters);
    if (elevation !== undefined) {
      checkpoint.elevationMeters = elevation;
      checkpoint.elevationSource = stats.elevation.source;
    }
  }
  const description = draft.description?.trim();
  if (description) checkpoint.description = description;
  const notes = draft.notes?.trim();
  if (notes) checkpoint.notes = notes;
  const services = [...new Set((draft.services ?? []).map((s) => s.trim()).filter(Boolean))];
  if (services.length > 0) checkpoint.services = services;
  return { status: 'CREATED', checkpoint };
}

/** Every place on the route within `maxDistance` of a point, one per stretch (see candidateSeparationMeters). */
export function findPlacementCandidates(
  route: AnalyzedRoute,
  target: { lat: number; lon: number },
  config: Partial<CheckpointConfig> = {},
): { candidates: PlacementCandidate[]; nearestDeviationMeters: number } {
  const cfg: CheckpointConfig = { ...DEFAULT_CHECKPOINT_CONFIG, ...config };
  const cosLat = Math.cos((target.lat * Math.PI) / 180);
  const hits: PlacementCandidate[] = [];
  let nearest = Infinity;
  for (let i = 0; i < route.points.length - 1; i++) {
    const a = route.points[i]!;
    const b = route.points[i + 1]!;
    const hit = projectOnSegment(target, a, b, cosLat);
    if (!hit) continue;
    nearest = Math.min(nearest, hit.deviation);
    if (hit.deviation > cfg.maxDistanceFromRouteMeters) continue;
    hits.push({
      distanceMeters: a.distanceMeters + hit.t * (b.distanceMeters - a.distanceMeters),
      lat: a.lat + hit.t * (b.lat - a.lat),
      lon: a.lon + hit.t * (b.lon - a.lon),
      deviationMeters: hit.deviation,
    });
  }

  // Hits come in route order. Close ones are one stretch: keep the closest of each.
  const candidates: PlacementCandidate[] = [];
  let group: PlacementCandidate[] = [];
  const flush = () => {
    if (group.length > 0) candidates.push(group.reduce((best, c) => (c.deviationMeters < best.deviationMeters ? c : best)));
    group = [];
  };
  for (const hit of hits) {
    const prev = group[group.length - 1];
    if (prev && hit.distanceMeters - prev.distanceMeters > cfg.candidateSeparationMeters) flush();
    group.push(hit);
  }
  flush();
  return { candidates, nearestDeviationMeters: nearest };
}

/**
 * FR-048: place a checkpoint by tapping a coordinate. The km along the route is computed, never typed.
 * If the point is near several places on the route (out and back, laps) the Runner must choose the km:
 * the result is NEEDS_CHOICE and the chosen candidate goes to createCheckpointAtKm.
 * A point too far from the route is not snapped silently.
 */
export function createCheckpointAtCoordinates(
  route: AnalyzedRoute,
  stats: RouteStats | undefined,
  draft: CheckpointDraft,
  target: { lat: number; lon: number },
  config: Partial<CheckpointConfig> = {},
): PlaceByCoordinateResult {
  if (!Number.isFinite(target.lat) || !Number.isFinite(target.lon) || Math.abs(target.lat) > 90 || Math.abs(target.lon) > 180) {
    return { status: 'INVALID', errors: [{ code: 'COORDINATE_INVALID', message: 'Tọa độ đã chọn không hợp lệ.' }] };
  }
  const cfg: CheckpointConfig = { ...DEFAULT_CHECKPOINT_CONFIG, ...config };
  const { candidates, nearestDeviationMeters } = findPlacementCandidates(route, target, cfg);

  if (candidates.length === 0) {
    return {
      status: 'TOO_FAR',
      nearestDeviationMeters,
      message: `Điểm đã chọn cách tuyến ${Math.round(nearestDeviationMeters)} m, quá xa (tối đa ${cfg.maxDistanceFromRouteMeters} m). Hãy chọn điểm sát tuyến hơn.`,
    };
  }
  if (candidates.length > 1) {
    const kms = candidates.map((c) => `km ${decimal(c.distanceMeters / 1000, 1)}`).join(', ');
    return { status: 'NEEDS_CHOICE', candidates, message: `Điểm này gần ${candidates.length} vị trí trên tuyến (${kms}). Hãy chọn km đúng.` };
  }

  const only = candidates[0]!;
  const created = createCheckpointAtKm(route, stats, draft, only.distanceMeters);
  if (created.status === 'INVALID') return created;
  return { status: 'CREATED', checkpoint: created.checkpoint, deviationMeters: only.deviationMeters };
}

/** Checkpoints in the order they are met along the route. */
export function sortCheckpoints<T extends { distanceMeters: number }>(checkpoints: readonly T[]): T[] {
  return [...checkpoints].sort((a, b) => a.distanceMeters - b.distanceMeters);
}
