import type { ProgressSample } from '../pace';
import {
  checkSignal,
  matchFix,
  initialMatchState,
  type ConfidenceLevel,
  type GpsFix,
  type MatchResult,
  type MatchRoute,
  type MatchState,
  type MatchStatus,
  type RouteMatchingConfig,
} from '../route-matching';
import { freeMovingSeconds, type FreeRunData } from '../free-run/free-run';

export interface TrackerConfig {
  /** At most one progress sample per this many seconds (a phone gives about one fix per second). Proposed, not in the SRS. */
  sampleIntervalSeconds: number;
  /** Samples per upload. Must not exceed the server limit (apps/api `maxSamplesPerUpdate`, 500). */
  maxSamplesPerUpdate: number;
  /**
   * Samples kept while the server cannot be reached. Beyond this the oldest are dropped (and counted), so a very
   * long offline stretch cannot fill the phone. Must stay below the server's stored-samples limit (20 000). Proposed.
   */
  maxPendingSamples: number;
}

export const DEFAULT_TRACKER_CONFIG: TrackerConfig = {
  sampleIntervalSeconds: 5,
  maxSamplesPerUpdate: 500,
  maxPendingSamples: 5000,
};

/**
 * Everything the phone remembers about a live session: plain data, safe to save to disk after every fix so a
 * restart of the app (or of the background task) loses nothing.
 */
/** A progress sample; a free run (no route) also carries the GPS point it was taken at. Label: GPS. */
export interface TrackSample extends ProgressSample {
  lat?: number;
  lon?: number;
}

export interface TrackerState {
  match: MatchState;
  /** Progress samples not yet confirmed by the server, oldest first. This is the offline queue. */
  pending: TrackSample[];
  /** Time of the last sample taken (not of the last fix). */
  lastSampleTime?: number;
  /** Latest estimate details (FR-046). Fixes that were ignored do not replace it. */
  lastMatch?: { status: MatchStatus; confidence?: { value: number; level: ConfidenceLevel } };
  /** Latest raw GPS reading that was usable. Label: GPS. */
  lastFix?: { lat: number; lon: number; time: number };
  /** Samples thrown away because the queue was full. Shown to the Runner, never hidden. */
  droppedSamples: number;
  /** A free run (no route, "Chạy ngay"): distance and moving time measured from GPS (see `free-run`). */
  free?: FreeRunData;
}

export function createTracker(): TrackerState {
  return { match: initialMatchState(), pending: [], droppedSamples: 0 };
}

/**
 * One GPS fix from the phone: match it to the route (FR-046, on the Runner's device, so it works without network),
 * and queue a progress sample at most every `sampleIntervalSeconds`. Pure: returns the next state.
 * Only fixes that land on the route make samples: while the Runner is off the route progress is held, and the
 * status is reported instead of a made-up sample.
 */
export function trackFix(
  route: MatchRoute,
  state: TrackerState,
  fix: GpsFix,
  config: Partial<TrackerConfig> = {},
  matching: Partial<RouteMatchingConfig> = {},
): { state: TrackerState; result: MatchResult } {
  const cfg = { ...DEFAULT_TRACKER_CONFIG, ...config };
  const out = matchFix(route, state.match, fix, matching);
  const result = out.result;
  // Ignored fixes (low accuracy, out of order) are no news.
  if (result.status === 'IGNORED_LOW_ACCURACY' || result.status === 'IGNORED_STALE') return { state, result };

  let next: TrackerState = { ...state, match: out.state, lastFix: { lat: fix.lat, lon: fix.lon, time: fix.time } };
  next.lastMatch = { status: result.status, ...(result.confidence ? { confidence: result.confidence } : {}) };

  const due = state.lastSampleTime === undefined || fix.time - state.lastSampleTime >= cfg.sampleIntervalSeconds * 1000;
  if (result.status === 'ON_ROUTE' && result.hasMatched && due) {
    let pending = [...state.pending, { time: fix.time, progressMeters: result.progressMeters }];
    let dropped = state.droppedSamples;
    if (pending.length > cfg.maxPendingSamples) {
      dropped += pending.length - cfg.maxPendingSamples;
      pending = pending.slice(pending.length - cfg.maxPendingSamples);
    }
    next = { ...next, pending, lastSampleTime: fix.time, droppedSamples: dropped };
  }
  return { state: next, result };
}

/** The body of `POST /sessions/:id/updates`. */
export interface UpdatePayload {
  samples: TrackSample[];
  /** Free runs: GPS distance and moving time so far (pauses left out). Label: GPS. */
  moving?: { seconds: number; distanceMeters: number };
  match?: { status: MatchStatus; confidence?: { value: number; level: ConfidenceLevel } };
  lastFix?: { lat: number; lon: number; time: number };
  /** Epoch ms of the last usable fix while GPS is lost: the page shows "mất GPS từ hh:mm". */
  gpsLostSinceMs?: number;
}

/**
 * What to upload now: the oldest queued samples (up to `maxSamplesPerUpdate`) and the current state.
 * Nothing is removed from the queue here: call `markSent` only after the server answered OK, so a failed
 * upload (no network) is simply tried again with the same samples.
 * Returns undefined when there is nothing to say yet (no usable fix).
 */
export function buildUpdate(
  state: TrackerState,
  nowMs: number,
  config: Partial<TrackerConfig> = {},
  matching: Partial<RouteMatchingConfig> = {},
): UpdatePayload | undefined {
  const cfg = { ...DEFAULT_TRACKER_CONFIG, ...config };
  if (!state.lastFix && state.pending.length === 0) return undefined;
  const payload: UpdatePayload = { samples: state.pending.slice(0, cfg.maxSamplesPerUpdate) };
  if (state.lastMatch) payload.match = state.lastMatch;
  if (state.lastFix) payload.lastFix = state.lastFix;
  const signal = checkSignal(state.match, nowMs, matching);
  if (signal.gpsLost && signal.lostSinceMs !== undefined) payload.gpsLostSinceMs = signal.lostSinceMs;
  if (state.free) payload.moving = { seconds: Math.round(freeMovingSeconds(state.free, nowMs)), distanceMeters: Math.round(state.free.distanceMeters * 10) / 10 };
  return payload;
}

/** The server accepted `count` samples: drop them from the queue. */
export function markSent(state: TrackerState, count: number): TrackerState {
  return { ...state, pending: state.pending.slice(Math.max(0, count)) };
}

/** True while more samples wait than one upload can carry: upload again straight away. */
export function hasMoreToSend(state: TrackerState, config: Partial<TrackerConfig> = {}): boolean {
  return state.pending.length > { ...DEFAULT_TRACKER_CONFIG, ...config }.maxSamplesPerUpdate;
}
