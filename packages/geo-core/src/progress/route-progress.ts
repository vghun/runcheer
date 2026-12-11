import type { ConfidenceLevel, MatchResult, SignalStatus } from '../route-matching/match-fix';
import type { TerrainAnalysis, TerrainSegment } from '../terrain/segment-terrain';
import { upcomingTerrain } from '../terrain/upcoming-terrain';

/** The part of a checkpoint that progress needs. FR-048 will define the full checkpoint. */
export interface ProgressCheckpoint {
  id: string;
  name: string;
  /** Meters along the route. Label: ROUTE. */
  distanceMeters: number;
  /** True only when the Runner confirmed it (label CONFIRMED). Everything else is at most "estimated passed". */
  confirmed?: boolean;
}

export interface RouteProgressInput {
  totalDistanceMeters: number;
  /** Latest result of matchFix (FR-046). Only these fields are used. */
  match: Pick<MatchResult, 'progressMeters' | 'hasMatched' | 'confidence'>;
  /** From checkSignal (FR-046), to say when GPS was lost. */
  signal?: Pick<SignalStatus, 'gpsLost' | 'lostSinceMs'>;
  terrain?: TerrainAnalysis;
  checkpoints?: readonly ProgressCheckpoint[];
}

export type RouteProgress =
  | {
      /** No fix matched on the route yet: no progress is shown, nothing is guessed. */
      status: 'NOT_MATCHED';
      dataSource: 'ESTIMATED';
      totalMeters: number;
    }
  | {
      status: 'MATCHED';
      /** Every number below that depends on the match is an estimate. Label: ESTIMATED. */
      dataSource: 'ESTIMATED';
      totalMeters: number;
      /** Distance along the route (never the straight-line distance to the finish). */
      matchedMeters: number;
      percentComplete: number;
      remainingMeters: number;
      reachedFinish: boolean;
      confidence?: { value: number; level: ConfidenceLevel };
      /** Set while GPS is lost: progress is the last known one. */
      gpsLostSinceMs?: number;
      /** Terrain segment the Runner is on (parameters from the route file: ROUTE). Absent when terrain is unavailable. */
      currentSegment?: TerrainSegment;
      /** First checkpoint ahead that is not confirmed. The distance is an estimate. */
      nextCheckpoint?: { checkpoint: ProgressCheckpoint; distanceMeters: number };
    };

/** FR-047: progress along the route from the matched position. Pure; no GPS or straight-line distance involved. */
export function routeProgress(input: RouteProgressInput): RouteProgress {
  const total = input.totalDistanceMeters;
  if (!input.match.hasMatched || total <= 0) return { status: 'NOT_MATCHED', dataSource: 'ESTIMATED', totalMeters: total };

  const matched = Math.min(total, Math.max(0, input.match.progressMeters));
  const progress: Extract<RouteProgress, { status: 'MATCHED' }> = {
    status: 'MATCHED',
    dataSource: 'ESTIMATED',
    totalMeters: total,
    matchedMeters: matched,
    percentComplete: (matched / total) * 100,
    remainingMeters: total - matched,
    reachedFinish: matched >= total,
  };
  if (input.match.confidence) progress.confidence = input.match.confidence;
  if (input.signal?.gpsLost && input.signal.lostSinceMs !== undefined) progress.gpsLostSinceMs = input.signal.lostSinceMs;

  if (input.terrain) {
    const t = upcomingTerrain(input.terrain, matched);
    if (t.status === 'AVAILABLE') progress.currentSegment = t.current;
  }

  const ahead = (input.checkpoints ?? [])
    .filter((c) => !c.confirmed && c.distanceMeters > matched)
    .reduce<ProgressCheckpoint | undefined>((best, c) => (!best || c.distanceMeters < best.distanceMeters ? c : best), undefined);
  if (ahead) progress.nextCheckpoint = { checkpoint: ahead, distanceMeters: ahead.distanceMeters - matched };

  return progress;
}

const decimal = (value: number, digits: number) => value.toFixed(digits).replace('.', ',');
const km = (meters: number) => `${decimal(meters / 1000, 1)} km`;

/** Vietnamese text for the dashboard. Estimates say so; GPS loss is stated. */
export function describeRouteProgress(p: RouteProgress): { headline: string; gpsLost?: string; nextCheckpoint?: string } {
  if (p.status === 'NOT_MATCHED') return { headline: 'Chưa xác định được vị trí trên tuyến.' };
  const out: { headline: string; gpsLost?: string; nextCheckpoint?: string } = {
    headline: p.reachedFinish
      ? `Đã về đích, ${km(p.totalMeters)} (ước tính).`
      : `Đã chạy ${km(p.matchedMeters)} / ${km(p.totalMeters)} (${Math.round(p.percentComplete)}%), còn ${km(p.remainingMeters)} (ước tính).`,
  };
  if (p.gpsLostSinceMs !== undefined) out.gpsLost = 'Mất GPS, đang giữ vị trí cuối cùng.';
  if (p.nextCheckpoint) {
    out.nextCheckpoint = `Checkpoint kế tiếp: ${p.nextCheckpoint.checkpoint.name}, còn ${km(p.nextCheckpoint.distanceMeters)} (ước tính).`;
  }
  return out;
}
