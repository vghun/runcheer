import { DEFAULT_PACE_CONFIG, type Pace, type ProgressSample } from './pace';

export interface SplitConfig {
  /** Length of one split. 1000 m = pace for each km. */
  splitMeters: number;
  /**
   * When the Runner crossed a km mark is read between the two samples around it. If those two samples are
   * further apart than this (GPS lost, app closed), the crossing time is unknown: never filled in. Proposed.
   */
  maxGapSeconds: number;
  /** Same, for distance: a jump along the route (e.g. km 6.8 to 9.5) leaves the marks inside it unknown. Proposed. */
  maxGapMeters: number;
  /** The last, unfinished split is shown once it is at least this long. */
  minPartialMeters: number;
}

export const DEFAULT_SPLIT_CONFIG: SplitConfig = {
  splitMeters: 1000,
  maxGapSeconds: 90,
  maxGapMeters: 400,
  minPartialMeters: DEFAULT_PACE_CONFIG.minAverageDistanceMeters,
};

/**
 * One km of the run. Times come from estimated progress (route matching), so the label is ESTIMATED.
 * `seconds`/`pace` are absent when a mark's crossing time is unknown (status NO_DATA): shown as missing.
 */
export interface KmSplit {
  /** 1 for the first km. */
  index: number;
  fromMeters: number;
  toMeters: number;
  /** The last split, not finished yet (or the short end of the route). */
  partial: boolean;
  /** SKIPPED: part of this km was not run (see `skippedSections`); set by `runSummary`. */
  status: 'OK' | 'NO_DATA' | 'SKIPPED';
  seconds?: number;
  pace?: Pace;
}

/**
 * FR-052: pace for each km run so far. The run starts at `startedAtMs` at the start of the route (progress 0);
 * a run started further along leaves the first kms without data instead of guessing them.
 */
export function kmSplits(
  samples: readonly ProgressSample[],
  startedAtMs: number,
  config: Partial<SplitConfig> = {},
): KmSplit[] {
  const cfg: SplitConfig = { ...DEFAULT_SPLIT_CONFIG, ...config };
  const pts: ProgressSample[] = [{ time: startedAtMs, progressMeters: 0 }];
  for (const s of samples) {
    const prev = pts[pts.length - 1]!;
    // Progress never goes back and time always moves on (the server refuses anything else); stay safe anyway.
    if (s.time <= prev.time || s.progressMeters < prev.progressMeters) continue;
    pts.push(s);
  }
  const last = pts[pts.length - 1]!;
  if (pts.length < 2) return [];

  /** When progress first reached `meters`, or undefined when that moment falls in a gap. */
  let cursor = 1;
  const crossing = (meters: number): number | undefined => {
    if (meters <= 0) return startedAtMs;
    while (cursor < pts.length && pts[cursor]!.progressMeters < meters) cursor++;
    if (cursor >= pts.length) return undefined;
    const a = pts[cursor - 1]!;
    const b = pts[cursor]!;
    if (b.time - a.time > cfg.maxGapSeconds * 1000 || b.progressMeters - a.progressMeters > cfg.maxGapMeters) return undefined;
    const span = b.progressMeters - a.progressMeters;
    return span <= 0 ? b.time : a.time + ((meters - a.progressMeters) / span) * (b.time - a.time);
  };

  const out: KmSplit[] = [];
  const full = Math.floor(last.progressMeters / cfg.splitMeters);
  let from = crossing(0);
  for (let k = 1; k <= full; k++) {
    const to = crossing(k * cfg.splitMeters);
    out.push(split(k, (k - 1) * cfg.splitMeters, k * cfg.splitMeters, false, from, to));
    from = to;
  }
  const rest = last.progressMeters - full * cfg.splitMeters;
  if (rest >= cfg.minPartialMeters) out.push(split(full + 1, full * cfg.splitMeters, last.progressMeters, true, from, last.time));
  return out;
}

function split(index: number, fromMeters: number, toMeters: number, partial: boolean, t0: number | undefined, t1: number | undefined): KmSplit {
  const base = { index, fromMeters, toMeters, partial };
  if (t0 === undefined || t1 === undefined || t1 <= t0) return { ...base, status: 'NO_DATA' };
  const seconds = (t1 - t0) / 1000;
  return { ...base, status: 'OK', seconds, pace: { secondsPerKm: (seconds / (toMeters - fromMeters)) * 1000 } };
}
