import { clampNumber } from '../shared/clamp';
import { projectOnSegment } from '../shared/project';
import { DEFAULT_ROUTE_MATCHING_CONFIG, type RouteMatchingConfig } from './config';

/** Route points with cumulative distance (the `points` of an AnalyzedRoute fit). */
export type MatchRoute = ReadonlyArray<{ lat: number; lon: number; distanceMeters: number }>;

/** A GPS reading from the phone. Label: GPS. */
export interface GpsFix {
  lat: number;
  lon: number;
  /** Epoch milliseconds. */
  time: number;
  /** Reported horizontal error in meters, when the phone gives one. */
  accuracyMeters?: number;
}

export type ConfidenceLevel = 'HIGH' | 'MEDIUM' | 'LOW';

export type MatchStatus =
  | 'ON_ROUTE'
  /** More than offRouteMeters away, but not yet for offRouteSeconds in a row. */
  | 'DEVIATING'
  /** More than offRouteMeters away for offRouteSeconds in a row: "đang lệch tuyến". */
  | 'OFF_ROUTE'
  | 'IGNORED_LOW_ACCURACY'
  | 'IGNORED_STALE'
  | 'NO_ROUTE';

export interface MatchResult {
  /** Progress is an estimate from route matching. Label: ESTIMATED. */
  dataSource: 'ESTIMATED';
  status: MatchStatus;
  /** Meters along the route. Never decreases from one result to the next. */
  progressMeters: number;
  /** False until a fix has been matched on the route; progress is then 0 and means "not started". */
  hasMatched: boolean;
  /** Distance from the fix to the route. Absent when the fix was ignored. */
  deviationMeters?: number;
  /** Absent when the fix was ignored (there is no new estimate: keep the previous one). */
  confidence?: { value: number; level: ConfidenceLevel };
  /** Set on the first usable fix after a gap longer than gpsLostAfterSeconds. */
  signalRecoveredAfterSeconds?: number;
  /** Seconds the fix has been continuously off the route (DEVIATING / OFF_ROUTE). */
  offRouteSeconds?: number;
}

/** Everything the matcher remembers between fixes. Plain data: safe to persist and restore. */
export interface MatchState {
  hasMatched: boolean;
  progressMeters: number;
  /** Time of the last fix that moved progress (on route). Widens the search window after a gap. */
  progressTime?: number;
  /** Time of the last usable fix (even if off route). Used to detect GPS loss and stale fixes. */
  lastFixTime?: number;
  /** Time the fix first went off the route in the current run of off-route fixes. */
  offRouteSince?: number;
}

export function initialMatchState(): MatchState {
  return { hasMatched: false, progressMeters: 0 };
}

const clamp = clampNumber;

interface Candidate {
  deviation: number;
  along: number;
  score: number;
}

/** Index of the last point whose distance is <= d (binary search). */
function segmentIndexAt(route: MatchRoute, d: number): number {
  let lo = 0;
  let hi = route.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (route[mid]!.distanceMeters <= d) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function confidenceLevel(value: number, cfg: RouteMatchingConfig): ConfidenceLevel {
  return value >= cfg.confidenceHigh ? 'HIGH' : value >= cfg.confidenceMedium ? 'MEDIUM' : 'LOW';
}

/**
 * FR-046: match one GPS fix to the route (constrained nearest segment).
 * Pure: takes the previous state and returns the next one, so the app (offline) and the backend run
 * the same code, and a recorded track can be replayed in tests.
 *
 * - Only a window around the last progress is searched (wider after a gap, by max speed x elapsed time),
 *   so a route that comes back along itself, or loops, cannot pull the match to the other pass.
 * - Fixes with poor accuracy are dropped.
 * - Progress never goes back; a fix that is far from the route does not move it.
 * - Progress is distance along the route, never the straight-line distance to the finish.
 */
export function matchFix(
  route: MatchRoute,
  state: MatchState,
  fix: GpsFix,
  config: Partial<RouteMatchingConfig> = {},
): { state: MatchState; result: MatchResult } {
  const cfg: RouteMatchingConfig = { ...DEFAULT_ROUTE_MATCHING_CONFIG, ...config };
  const total = route[route.length - 1]?.distanceMeters ?? 0;
  const held = { dataSource: 'ESTIMATED' as const, progressMeters: state.progressMeters, hasMatched: state.hasMatched };

  if (route.length < 2 || total <= 0) return { state, result: { ...held, status: 'NO_ROUTE' } };
  if (state.lastFixTime !== undefined && fix.time <= state.lastFixTime) return { state, result: { ...held, status: 'IGNORED_STALE' } };
  if (fix.accuracyMeters !== undefined && fix.accuracyMeters > cfg.maxAccuracyMeters) {
    return { state, result: { ...held, status: 'IGNORED_LOW_ACCURACY' } };
  }

  // Search window.
  const last = state.hasMatched ? state.progressMeters : 0;
  let lo = 0;
  let hi = total;
  let expected = 0;
  if (state.hasMatched) {
    const elapsed = Math.max(0, (fix.time - (state.progressTime ?? fix.time)) / 1000);
    lo = Math.max(0, last - cfg.backWindowMeters);
    hi = Math.min(total, last + cfg.baseWindowMeters + cfg.maxSpeedMetersPerSecond * elapsed);
    expected = last + cfg.cruiseSpeedMetersPerSecond * elapsed;
  }

  // Scan the segments in the window.
  const cosLat = Math.cos((fix.lat * Math.PI) / 180);
  const candidates: Candidate[] = [];
  for (let i = segmentIndexAt(route, lo); i < route.length - 1; i++) {
    const a = route[i]!;
    const b = route[i + 1]!;
    if (a.distanceMeters > hi) break;
    const hit = projectOnSegment(fix, a, b, cosLat);
    if (!hit) continue;
    const along = clamp(a.distanceMeters + hit.t * (b.distanceMeters - a.distanceMeters), lo, hi);
    const score = hit.deviation + cfg.positionPenaltyPerMeter * Math.abs(along - expected);
    candidates.push({ deviation: hit.deviation, along, score });
  }
  let best: Candidate | undefined;
  for (const c of candidates) if (!best || c.score < best.score) best = c;
  if (!best) return { state, result: { ...held, status: 'NO_ROUTE' } };

  const gapSeconds = state.lastFixTime === undefined ? 0 : (fix.time - state.lastFixTime) / 1000;
  const recovered = gapSeconds > cfg.gpsLostAfterSeconds ? { signalRecoveredAfterSeconds: Math.round(gapSeconds) } : {};

  // Far from the route: hold the progress, count how long it lasts.
  if (best.deviation > cfg.offRouteMeters) {
    const since = state.offRouteSince ?? fix.time;
    const offSeconds = (fix.time - since) / 1000;
    return {
      state: { ...state, lastFixTime: fix.time, offRouteSince: since },
      result: {
        ...held,
        ...recovered,
        status: offSeconds >= cfg.offRouteSeconds ? 'OFF_ROUTE' : 'DEVIATING',
        deviationMeters: best.deviation,
        offRouteSeconds: offSeconds,
        confidence: { value: 0, level: 'LOW' },
      },
    };
  }

  // On the route: progress moves forward only.
  const progress = Math.min(total, state.hasMatched ? Math.max(state.progressMeters, best.along) : best.along);

  // Confidence: closeness to the route, reported accuracy, and whether another stretch of the route fits as well.
  let confidence = 1 - clamp(best.deviation / cfg.offRouteMeters, 0, 1);
  if (fix.accuracyMeters !== undefined) confidence *= 1 - 0.4 * clamp(fix.accuracyMeters / cfg.maxAccuracyMeters, 0, 1);
  const ambiguous = candidates.some(
    (c) => Math.abs(c.along - best.along) >= cfg.ambiguitySeparationMeters && c.deviation <= best.deviation + cfg.ambiguityMarginMeters,
  );
  if (ambiguous) confidence *= 0.5;

  return {
    state: { hasMatched: true, progressMeters: progress, progressTime: fix.time, lastFixTime: fix.time },
    result: {
      dataSource: 'ESTIMATED',
      status: 'ON_ROUTE',
      progressMeters: progress,
      hasMatched: true,
      deviationMeters: best.deviation,
      confidence: { value: confidence, level: confidenceLevel(confidence, cfg) },
      ...recovered,
    },
  };
}

export interface SignalStatus {
  gpsLost: boolean;
  /** Epoch ms of the last usable fix, when GPS is lost. Show it as "mất GPS từ hh:mm". */
  lostSinceMs?: number;
  lostSeconds?: number;
  /** The last known progress, kept while GPS is lost. */
  progressMeters: number;
}

/** Call periodically (and on a timer when no fixes arrive): GPS counts as lost after gpsLostAfterSeconds without a usable fix. */
export function checkSignal(state: MatchState, nowMs: number, config: Partial<RouteMatchingConfig> = {}): SignalStatus {
  const cfg: RouteMatchingConfig = { ...DEFAULT_ROUTE_MATCHING_CONFIG, ...config };
  if (state.lastFixTime === undefined) return { gpsLost: false, progressMeters: state.progressMeters };
  const lostSeconds = (nowMs - state.lastFixTime) / 1000;
  if (lostSeconds <= cfg.gpsLostAfterSeconds) return { gpsLost: false, progressMeters: state.progressMeters };
  return { gpsLost: true, lostSinceMs: state.lastFixTime, lostSeconds: Math.round(lostSeconds), progressMeters: state.progressMeters };
}

/** Feed a recorded track through the matcher, in order. For tests and for re-checking a session. */
export function replayTrack(
  route: MatchRoute,
  fixes: readonly GpsFix[],
  config: Partial<RouteMatchingConfig> = {},
  initial: MatchState = initialMatchState(),
): { results: MatchResult[]; state: MatchState } {
  let state = initial;
  const results: MatchResult[] = [];
  for (const fix of fixes) {
    const out = matchFix(route, state, fix, config);
    state = out.state;
    results.push(out.result);
  }
  return { results, state };
}
