import type { ActivityOverview } from '../activity-import/summary';
import type { ProgressSample } from '../pace';
import { runSummary } from '../pace/run-summary';
import type { GpsFix } from '../route-matching';
import { haversineMeters, type LatLon } from '../shared/haversine';
import type { TrackerState, TrackSample, TrackerConfig } from '../live-tracking/tracker';
import { DEFAULT_TRACKER_CONFIG } from '../live-tracking/tracker';

/**
 * A free run ("Chạy ngay", like a Strava activity): no route, so there is no route matching. Distance is summed
 * from the phone's own GPS points (label GPS), after dropping noise. Owner's decision 16/12/2026; needs the SRS.
 * Every value here is proposed, not approved.
 */
export interface FreeRunConfig {
  /** Fixes reporting a larger error than this are dropped (stricter than route matching: nothing snaps them). */
  maxAccuracyMeters: number;
  /** A point is kept only once the Runner moved at least this far from the last kept one (standing jitter adds nothing). */
  minStepMeters: number;
  /** Faster than this from the last kept point is a GPS jump, dropped... */
  maxSpeedMetersPerSecond: number;
  /** ...unless that long has passed (GPS came back after a loss: the straight line is counted, the km says "thiếu dữ liệu"). */
  gapSeconds: number;
  /** Auto pause: no movement for this long... */
  autoPauseSeconds: number;
  /** ...or slower than this between two kept points over such a stretch: the time (and the drift) is not counted. */
  autoPauseSpeedMetersPerSecond: number;
}

export const DEFAULT_FREE_RUN_CONFIG: FreeRunConfig = {
  maxAccuracyMeters: 30,
  minStepMeters: 8,
  maxSpeedMetersPerSecond: 12,
  gapSeconds: 30,
  autoPauseSeconds: 10,
  autoPauseSpeedMetersPerSecond: 0.5,
};

/** What the phone remembers of a free run (inside `TrackerState.free`). Plain data, saved after every fix. */
export interface FreeRunData {
  distanceMeters: number;
  /** Moving time up to `last.time` (pauses left out). */
  movingMs: number;
  /** The last point kept (a sample was queued for it). */
  last?: { lat: number; lon: number; time: number };
  /** The Runner tapped "Tạm dừng": no point is kept until "Tiếp tục". */
  manualPausedAt?: number;
  /** After "Tiếp tục": the next point starts a new stretch (the way back from where the Runner paused is not counted). */
  resume?: boolean;
  /** GPS jumps dropped. Shown, never hidden. */
  droppedJumps: number;
  /** Kept points of the last `currentWindowSeconds`, for the current pace. */
  recent?: Array<{ time: number; distanceMeters: number }>;
}

/** Current pace over the last minute (proposed), the same window as the spectator page. */
export const FREE_CURRENT_WINDOW_SECONDS = 60;

export type FreePause = 'MANUAL' | 'AUTO';

export function createFreeTracker(): TrackerState {
  return { match: { hasMatched: false, progressMeters: 0 }, pending: [], droppedSamples: 0, free: { distanceMeters: 0, movingMs: 0, droppedJumps: 0 } };
}

/** Moving time now: the time to the last kept point, plus the time since it while the Runner is still moving. */
export function freeMovingSeconds(free: FreeRunData, nowMs: number, config: Partial<FreeRunConfig> = {}): number {
  const cfg = { ...DEFAULT_FREE_RUN_CONFIG, ...config };
  const since = free.last && freePause(free, nowMs, cfg) === undefined && !free.resume ? Math.max(0, nowMs - free.last.time) : 0;
  return (free.movingMs + since) / 1000;
}

/** Paused by the Runner, paused on its own (standing still), or running. */
export function freePause(free: FreeRunData, nowMs: number, config: Partial<FreeRunConfig> = {}): FreePause | undefined {
  if (free.manualPausedAt !== undefined) return 'MANUAL';
  const cfg = { ...DEFAULT_FREE_RUN_CONFIG, ...config };
  if (free.last && nowMs - free.last.time >= cfg.autoPauseSeconds * 1000) return 'AUTO';
  return undefined;
}

/** Seconds per km over the last minute, while running; undefined when paused or with too little movement (< 50 m, < 15 s). */
export function freeCurrentPace(free: FreeRunData, nowMs: number, config: Partial<FreeRunConfig> = {}): number | undefined {
  if (freePause(free, nowMs, config) !== undefined) return undefined;
  const r = (free.recent ?? []).filter((x) => x.time >= nowMs - FREE_CURRENT_WINDOW_SECONDS * 1000);
  const a = r[0];
  const b = r[r.length - 1];
  if (!a || !b) return undefined;
  const dd = b.distanceMeters - a.distanceMeters;
  const dt = (b.time - a.time) / 1000;
  return dd >= 50 && dt >= 15 ? (dt / dd) * 1000 : undefined;
}

/** "Tạm dừng" / "Tiếp tục". Pausing twice keeps the first time. */
export function setFreePaused(state: TrackerState, paused: boolean, nowMs: number, config: Partial<FreeRunConfig> = {}): TrackerState {
  const free = state.free;
  if (!free) return state;
  if (paused) {
    if (free.manualPausedAt !== undefined) return state;
    // The moving time up to the tap is kept: the stretch since the last point counts if the Runner was moving.
    const movingMs = Math.round(freeMovingSeconds(free, nowMs, config) * 1000);
    return { ...state, free: { ...free, movingMs, manualPausedAt: nowMs } };
  }
  if (free.manualPausedAt === undefined) return state;
  const { manualPausedAt: _p, ...rest } = free;
  return { ...state, free: { ...rest, resume: true } };
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * One GPS fix of a free run. Pure. The fix is "GPS news" (last position, signal) whenever it is usable; it becomes a
 * kept point only when the Runner moved far enough, at a believable speed, and is not paused.
 */
export function trackFreeFix(
  state: TrackerState,
  fix: GpsFix,
  config: Partial<FreeRunConfig> = {},
  tracker: Partial<TrackerConfig> = {},
): TrackerState {
  const cfg = { ...DEFAULT_FREE_RUN_CONFIG, ...config };
  const tcfg = { ...DEFAULT_TRACKER_CONFIG, ...tracker };
  const free = state.free;
  if (!free || !isNum(fix.lat) || !isNum(fix.lon) || !isNum(fix.time)) return state;
  if (fix.accuracyMeters !== undefined && fix.accuracyMeters > cfg.maxAccuracyMeters) return state;
  if (state.match.lastFixTime !== undefined && fix.time <= state.match.lastFixTime) return state;

  const next: TrackerState = {
    ...state,
    match: { ...state.match, lastFixTime: fix.time },
    lastFix: { lat: fix.lat, lon: fix.lon, time: fix.time },
  };
  if (free.manualPausedAt !== undefined) return next;

  const keep = (f: FreeRunData): TrackerState => {
    const sample: TrackSample = { time: fix.time, progressMeters: round1(f.distanceMeters), lat: round6(fix.lat), lon: round6(fix.lon) };
    let pending = [...state.pending, sample];
    let dropped = state.droppedSamples;
    if (pending.length > tcfg.maxPendingSamples) {
      dropped += pending.length - tcfg.maxPendingSamples;
      pending = pending.slice(pending.length - tcfg.maxPendingSamples);
    }
    const { resume: _r, ...rest } = f;
    // A pause breaks the window: the pace after it starts afresh.
    const fresh = f.movingMs === free.movingMs && free.last !== undefined;
    const recent = [...(fresh ? [] : (free.recent ?? [])), { time: fix.time, distanceMeters: f.distanceMeters }].filter((x) => x.time >= fix.time - FREE_CURRENT_WINDOW_SECONDS * 1000);
    return { ...next, pending, lastSampleTime: fix.time, droppedSamples: dropped, free: { ...rest, recent, last: { lat: fix.lat, lon: fix.lon, time: fix.time } } };
  };

  if (!free.last || free.resume) return keep(free);
  const d = haversineMeters(free.last, fix);
  if (d < cfg.minStepMeters) return next;
  const dtMs = fix.time - free.last.time;
  const speed = d / (dtMs / 1000);
  if (speed > cfg.maxSpeedMetersPerSecond && dtMs < cfg.gapSeconds * 1000) return { ...next, free: { ...free, droppedJumps: free.droppedJumps + 1 } };
  // A long, slow stretch is standing still (or GPS drift): neither its time nor its distance counts.
  if (dtMs >= cfg.autoPauseSeconds * 1000 && speed < cfg.autoPauseSpeedMetersPerSecond) return keep(free);
  return keep({ ...free, distanceMeters: free.distanceMeters + d, movingMs: free.movingMs + dtMs });
}

const round1 = (v: number) => Math.round(v * 10) / 10;
const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** A stored free run: samples (time, GPS distance), its points, and the moving time the phone measured. */
export interface StoredFreeRun {
  startedAt: number;
  samples: readonly ProgressSample[];
  /** Moving time (pauses left out), as the phone sent it. */
  movingSeconds?: number;
  distanceMeters?: number;
  /** The points of the run, with the distance at each (same order). */
  path?: readonly LatLon[];
  pathDistances?: readonly number[];
}

/**
 * The numbers of a free run, the same on the phone during the run, on the result page and on the web.
 * Pauses (stretches with no distance) are taken out of the times, so km times are running times.
 */
export function freeRunOverview(run: StoredFreeRun): ActivityOverview {
  const last = run.samples[run.samples.length - 1];
  const distanceMeters = run.distanceMeters ?? last?.progressMeters ?? 0;
  const points = run.samples.map((s) => ({ time: s.time, distanceMeters: s.progressMeters }));
  const elapsed = last ? (last.time - run.startedAt) / 1000 : 0;
  const durationSeconds = run.movingSeconds ?? elapsed;
  // A kept point after a pause adds no distance: the stretch before it is a pause (any length ≥ the auto pause).
  const samples = movingSamplesFree(points, run.startedAt);
  const summary = runSummary(samples, run.startedAt, { skips: false });
  return {
    distanceMeters,
    durationSeconds,
    timerFromDevice: run.movingSeconds !== undefined,
    ...(distanceMeters >= 100 && durationSeconds > 0 ? { averagePaceSecondsPerKm: (durationSeconds / distanceMeters) * 1000 } : {}),
    summary,
    metrics: [],
    path: [...(run.path ?? [])],
    pathDistances: [...(run.pathDistances ?? [])],
  };
}

/** Samples on the running clock: every stretch that added no distance is a pause and its time is removed. */
export function movingSamplesFree(points: ReadonlyArray<{ time: number; distanceMeters: number }>, startedAt: number): ProgressSample[] {
  const out: ProgressSample[] = [];
  let removed = 0;
  let prevTime = startedAt;
  let prevDist = 0;
  for (const [i, p] of points.entries()) {
    const dt = p.time - prevTime;
    // The first point is where the run starts: the wait for the first fix is not running time either.
    if ((i === 0 && p.distanceMeters < 0.05) || (i > 0 && p.distanceMeters - prevDist < 0.05 && dt > 0)) removed += dt;
    out.push({ time: p.time - removed, progressMeters: p.distanceMeters });
    prevTime = p.time;
    prevDist = p.distanceMeters;
  }
  return out;
}
