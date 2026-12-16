import { DEFAULT_PACE_CONFIG, type Pace, type ProgressSample } from './pace';
import { skippedMeters, skippedSections, type SkipConfig, type SkippedSection } from './skipped';
import { kmSplits, type KmSplit, type SplitConfig } from './splits';

/**
 * A finished (or ongoing) run, for the Runner to look back on. Every figure comes from estimated progress along
 * the route (route matching), so the label is ESTIMATED: distance is along the GPX route, not the raw GPS track.
 */
export interface RunSummary {
  /** Distance run along the route: the furthest progress less the parts skipped (`skipped`). */
  distanceMeters: number;
  /** Furthest progress along the route (where the map's covered part ends). */
  furthestMeters: number;
  /** Parts of the route not run (turned back early, left the route): never counted as run. */
  skipped: SkippedSection[];
  /** From the start to the moment progress first reached `distanceMeters`; absent before any progress. */
  durationSeconds?: number;
  /** Elapsed time over distance (stops included); absent under `minAverageDistanceMeters`. */
  averagePace?: Pace;
  /** Pace for each km; the last, shorter one at its real length (e.g. 0.1 km). */
  splits: KmSplit[];
  /** `index` of the quickest and slowest whole km with data; absent with fewer than two such kms. */
  fastestIndex?: number;
  slowestIndex?: number;
}

export interface RunSummaryConfig {
  minAverageDistanceMeters: number;
  splits: Partial<SplitConfig>;
  /** How skipped parts are found; false for a watch's own distance (a file), which never skips. */
  skips: Partial<SkipConfig> | false;
}

/**
 * Sums up a run from its progress samples. Time standing still after the last progress (waiting before
 * pressing "Kết thúc") is left out, so the last split and the total are not stretched by it.
 */
export function runSummary(samples: readonly ProgressSample[], startedAtMs: number, config: Partial<RunSummaryConfig> = {}): RunSummary {
  const minAverage = config.minAverageDistanceMeters ?? DEFAULT_PACE_CONFIG.minAverageDistanceMeters;
  let furthest = 0;
  let reachedAt: number | undefined;
  for (const s of samples) {
    if (s.time <= startedAtMs) continue;
    if (s.progressMeters > furthest) {
      furthest = s.progressMeters;
      reachedAt = s.time;
    }
  }
  const upToEnd = reachedAt === undefined ? [] : samples.filter((s) => s.time <= reachedAt);
  const skipped = config.skips === false ? [] : skippedSections(upToEnd, startedAtMs, config.skips);
  const inSkip = (m: number) => skipped.some((x) => m > x.fromMeters && m <= x.toMeters);
  // A km whose start or end was skipped has no pace: shown as skipped, not as missing GPS.
  const splits = kmSplits(upToEnd, startedAtMs, config.splits).map((sp) =>
    sp.status === 'NO_DATA' && (inSkip(sp.fromMeters) || inSkip(sp.toMeters) || skipped.some((x) => x.fromMeters >= sp.fromMeters && x.toMeters <= sp.toMeters))
      ? { ...sp, status: 'SKIPPED' as const }
      : sp,
  );
  const distance = Math.max(0, furthest - skippedMeters(skipped));
  const summary: RunSummary = { distanceMeters: distance, furthestMeters: furthest, skipped, splits };
  if (reachedAt !== undefined) {
    summary.durationSeconds = (reachedAt - startedAtMs) / 1000;
    if (distance >= minAverage) summary.averagePace = { secondsPerKm: (summary.durationSeconds / distance) * 1000 };
  }
  const whole = splits.filter((s) => !s.partial && s.status === 'OK' && s.pace);
  if (whole.length >= 2) {
    const byPace = [...whole].sort((a, b) => a.pace!.secondsPerKm - b.pace!.secondsPerKm || a.index - b.index);
    summary.fastestIndex = byPace[0]!.index;
    summary.slowestIndex = byPace[byPace.length - 1]!.index;
  }
  return summary;
}
