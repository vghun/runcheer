/** One point of the matched progress history: when, and how far along the route (FR-046). */
export interface ProgressSample {
  /** Epoch milliseconds. */
  time: number;
  progressMeters: number;
}

export interface PaceConfig {
  /** Current pace is measured over this many seconds up to the latest sample. Proposed default, not in the SRS. */
  currentWindowSeconds: number;
  /** Less than this covered inside the window (standing, GPS drift) gives no current pace. Proposed. */
  minWindowDistanceMeters: number;
  /** Average pace needs at least this distance covered. Proposed. */
  minAverageDistanceMeters: number;
  /** A latest sample older than this (against `nowMs`) means no current pace: GPS lost or app closed. Proposed. */
  staleAfterSeconds: number;
}

export const DEFAULT_PACE_CONFIG: PaceConfig = {
  currentWindowSeconds: 60,
  minWindowDistanceMeters: 20,
  minAverageDistanceMeters: 100,
  staleAfterSeconds: 30,
};

/** Seconds per kilometer. Computed from estimated progress, so it is an estimate. Label: ESTIMATED. */
export interface Pace {
  secondsPerKm: number;
}

/** FR-052: pace over the last minute or so. Undefined when stopped, when there is too little data, or when the data is old. */
export function currentPace(samples: readonly ProgressSample[], nowMs: number, config: Partial<PaceConfig> = {}): Pace | undefined {
  const cfg: PaceConfig = { ...DEFAULT_PACE_CONFIG, ...config };
  const last = samples[samples.length - 1];
  if (!last || nowMs - last.time > cfg.staleAfterSeconds * 1000) return undefined;
  const from = last.time - cfg.currentWindowSeconds * 1000;
  const base = samples.find((s) => s.time >= from);
  if (!base) return undefined;
  const seconds = (last.time - base.time) / 1000;
  const meters = last.progressMeters - base.progressMeters;
  if (seconds <= 0 || meters < cfg.minWindowDistanceMeters) return undefined;
  return { secondsPerKm: (seconds / meters) * 1000 };
}

/**
 * FR-052: average pace from the start of the session to the latest sample (pauses count: it is elapsed time
 * over distance). Undefined until enough distance has been covered.
 */
export function averagePace(samples: readonly ProgressSample[], startedAtMs: number, config: Partial<PaceConfig> = {}): Pace | undefined {
  const cfg: PaceConfig = { ...DEFAULT_PACE_CONFIG, ...config };
  const last = samples[samples.length - 1];
  if (!last || last.progressMeters < cfg.minAverageDistanceMeters) return undefined;
  const seconds = (last.time - startedAtMs) / 1000;
  if (seconds <= 0) return undefined;
  return { secondsPerKm: (seconds / last.progressMeters) * 1000 };
}

/** 332 s/km -> "5:32 /km". */
export function formatPace(pace: Pace): string {
  const total = Math.round(pace.secondsPerKm);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')} /km`;
}
