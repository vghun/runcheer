import { movingSamples } from '../activity-import/summary';
import { movingSamplesFree } from '../free-run/free-run';
import type { ProgressSample } from '../pace/pace';
import { DEFAULT_SPLIT_CONFIG } from '../pace/splits';

/**
 * Personal records (PR), owner's decision 14/12/2026: the standard distances plus the longest run, from every run
 * whatever its source (watch file FILE, RunCheer ESTIMATED), each record keeping its source. The fastest stretch
 * inside a longer run counts (the fastest 5 km of a 10 km run). Needs writing into the SRS.
 */
export type RecordKey = '1K' | '5K' | '10K' | 'HALF' | 'FULL' | 'LONGEST';

export interface StandardEffort {
  key: Exclude<RecordKey, 'LONGEST'>;
  meters: number;
  label: string;
}

export const STANDARD_EFFORTS: readonly StandardEffort[] = [
  { key: '1K', meters: 1000, label: '1 km' },
  { key: '5K', meters: 5000, label: '5 km' },
  { key: '10K', meters: 10000, label: '10 km' },
  { key: 'HALF', meters: 21097.5, label: 'Bán marathon' },
  { key: 'FULL', meters: 42195, label: 'Marathon' },
];

export const RECORD_LABEL: Record<RecordKey, string> = {
  '1K': '1 km',
  '5K': '5 km',
  '10K': '10 km',
  HALF: 'Bán marathon',
  FULL: 'Marathon',
  LONGEST: 'Chạy xa nhất',
};

export const RECORD_KEYS: readonly RecordKey[] = ['1K', '5K', '10K', 'HALF', 'FULL', 'LONGEST'];

export const isRecordKey = (v: unknown): v is RecordKey => typeof v === 'string' && (RECORD_KEYS as readonly string[]).includes(v);

export interface RecordsConfig {
  /**
   * A stretch faster than this pace is not believed (GPS jump, wrong file) and never becomes a record.
   * Proposed: 2:00 /km, faster than any world record.
   */
  fastestSecondsPerKm: number;
  /** A gap between two samples longer than this (time or distance) is not run through: no record spans it. */
  maxGapSeconds: number;
  maxGapMeters: number;
}

/** Rounding along summed distances (4999.9999 m is 5 km). */
const EPS_M = 0.5;

export const DEFAULT_RECORDS_CONFIG: RecordsConfig = {
  fastestSecondsPerKm: 120,
  maxGapSeconds: DEFAULT_SPLIT_CONFIG.maxGapSeconds,
  maxGapMeters: DEFAULT_SPLIT_CONFIG.maxGapMeters,
};

export interface BestEffort {
  seconds: number;
  /** Where along the run the stretch starts. */
  fromMeters: number;
}

/**
 * The shortest time to cover `meters` without a break in the data, over samples on the run's clock. Time between
 * two samples is read on a straight line (as for km splits); a stretch never crosses a gap in the data, and a
 * stretch faster than `fastestSecondsPerKm` is left out. Undefined when no stretch qualifies.
 */
export function bestEffort(samples: readonly ProgressSample[], meters: number, config: Partial<RecordsConfig> = {}): BestEffort | undefined {
  const cfg = { ...DEFAULT_RECORDS_CONFIG, ...config };
  if (!(meters > 0)) return undefined;
  const minSeconds = (meters / 1000) * cfg.fastestSecondsPerKm;
  let best: BestEffort | undefined;
  for (const seg of segments(samples, cfg)) {
    const last = seg[seg.length - 1]!;
    if (last.progressMeters - seg[0]!.progressMeters + EPS_M < meters) continue;
    const timeAt = cursorOver(seg);
    const consider = (from: number) => {
      const to = from + meters;
      if (from < seg[0]!.progressMeters - EPS_M || to > last.progressMeters + EPS_M) return;
      const seconds = (timeAt.at(to) - timeAt.at(from)) / 1000;
      if (seconds < minSeconds || seconds <= 0) return;
      if (!best || seconds < best.seconds - 1e-9) best = { seconds, fromMeters: from };
    };
    // Time over a distance window is piecewise linear in its start: the minimum sits where the start or the end
    // of the window is on a sample.
    for (const p of seg) {
      consider(p.progressMeters);
      consider(p.progressMeters - meters);
    }
  }
  return best;
}

/** Splits samples into runs of data without a gap; time and progress always move on inside one. */
function segments(samples: readonly ProgressSample[], cfg: RecordsConfig): ProgressSample[][] {
  const out: ProgressSample[][] = [];
  let cur: ProgressSample[] = [];
  for (const s of samples) {
    const prev = cur[cur.length - 1];
    if (prev && (s.time <= prev.time || s.progressMeters < prev.progressMeters)) continue;
    if (prev && (s.time - prev.time > cfg.maxGapSeconds * 1000 || s.progressMeters - prev.progressMeters > cfg.maxGapMeters)) {
      if (cur.length >= 2) out.push(cur);
      cur = [];
    }
    cur.push(s);
  }
  if (cur.length >= 2) out.push(cur);
  return out;
}

/** When progress first reached a distance, on a straight line between samples (binary search). */
function cursorOver(seg: readonly ProgressSample[]) {
  return {
    at(meters: number): number {
      let lo = 0;
      let hi = seg.length - 1;
      if (meters <= seg[0]!.progressMeters) return seg[0]!.time;
      if (meters >= seg[hi]!.progressMeters) {
        // First moment the last distance was reached (a flat tail is standing still).
        while (hi > 0 && seg[hi - 1]!.progressMeters >= meters) hi--;
        return seg[hi]!.time;
      }
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (seg[mid]!.progressMeters < meters) lo = mid;
        else hi = mid;
      }
      const a = seg[lo]!;
      const b = seg[hi]!;
      const span = b.progressMeters - a.progressMeters;
      return span <= 0 ? b.time : a.time + ((meters - a.progressMeters) / span) * (b.time - a.time);
    },
  };
}

/** One finished run, as the history has it. */
export interface RecordRun {
  sessionId: string;
  startedAt: number;
  /** FILE: samples are (time, watch distance); GPS: a free run, (time, the phone's GPS distance); ESTIMATED: progress along the route. */
  source: 'FILE' | 'GPS' | 'ESTIMATED';
  /** "Từ Garmin · Forerunner 55" for a file. */
  sourceLabel?: string;
  samples: readonly ProgressSample[];
  /** The run's distance and time as the result page shows them (geo-core `analyzeRun`). */
  distanceMeters: number;
  durationSeconds?: number;
  /** FILE: the watch's running time, so pauses are left out of the stretches like the watch does. */
  timerSeconds?: number;
}

export interface Effort {
  key: RecordKey;
  /** Distance of the effort: the standard distance, or the whole run for LONGEST. */
  meters: number;
  /** Absent for LONGEST without a time. */
  seconds?: number;
  sessionId: string;
  startedAt: number;
  source: 'FILE' | 'GPS' | 'ESTIMATED';
  sourceLabel?: string;
}

/** Samples on the run's clock: from the start (progress 0), pauses taken out for a watch file. */
export function recordSamples(run: Pick<RecordRun, 'startedAt' | 'source' | 'samples' | 'timerSeconds'>): ProgressSample[] {
  const base =
    run.source === 'FILE'
      ? movingSamples(run.samples.map((s) => ({ time: s.time, distanceMeters: s.progressMeters })), run.startedAt, run.timerSeconds)
      : run.source === 'GPS'
        ? movingSamplesFree(run.samples.map((s) => ({ time: s.time, distanceMeters: s.progressMeters })), run.startedAt)
        : [...run.samples];
  const first = base[0];
  // The run starts at progress 0 when it starts; an app run whose first sample is further along keeps the gap rule.
  if (!first || first.time > run.startedAt) base.unshift({ time: run.startedAt, progressMeters: 0 });
  return base;
}

/** Every record distance reached in one run, and its distance as LONGEST. */
export function runEfforts(run: RecordRun, config: Partial<RecordsConfig> = {}): Effort[] {
  const common = { sessionId: run.sessionId, startedAt: run.startedAt, source: run.source, ...(run.sourceLabel ? { sourceLabel: run.sourceLabel } : {}) };
  const out: Effort[] = [];
  if (run.distanceMeters <= 0) return out;
  const samples = recordSamples(run);
  for (const e of STANDARD_EFFORTS) {
    if (run.distanceMeters + EPS_M < e.meters) continue;
    const b = bestEffort(samples, e.meters, config);
    if (b) out.push({ key: e.key, meters: e.meters, seconds: b.seconds, ...common });
  }
  out.push({ key: 'LONGEST', meters: run.distanceMeters, ...(run.durationSeconds !== undefined ? { seconds: run.durationSeconds } : {}), ...common });
  return out;
}

/** b beats a: quicker time for a distance, longer distance for LONGEST. Ties keep the earlier run. */
export function beats(b: Effort, a: Effort | undefined): boolean {
  if (!a) return true;
  if (b.key === 'LONGEST') return b.meters > a.meters + 1e-6 || (Math.abs(b.meters - a.meters) <= 1e-6 && b.startedAt < a.startedAt);
  if (b.seconds === undefined) return false;
  if (a.seconds === undefined) return true;
  return b.seconds < a.seconds - 1e-6 || (Math.abs(b.seconds - a.seconds) <= 1e-6 && b.startedAt < a.startedAt);
}

export type PersonalRecords = Partial<Record<RecordKey, Effort>>;

/** The best effort for each record distance over the given runs. A distance nobody reached stays absent. */
export function personalRecords(runs: readonly RecordRun[], config: Partial<RecordsConfig> = {}): PersonalRecords {
  const out: PersonalRecords = {};
  for (const run of runs) for (const e of runEfforts(run, config)) if (beats(e, out[e.key])) out[e.key] = e;
  return out;
}

export interface NewRecord {
  effort: Effort;
  /** The record it beat; absent when it is the first run reaching that distance. */
  previous?: Effort;
}

/** The records a run set: compared with runs that started before it only. */
export function newRecordsOf(run: RecordRun, all: readonly RecordRun[], config: Partial<RecordsConfig> = {}): NewRecord[] {
  const before = personalRecords(
    all.filter((r) => r.sessionId !== run.sessionId && r.startedAt < run.startedAt),
    config,
  );
  const out: NewRecord[] = [];
  for (const e of runEfforts(run, config)) {
    const prev = before[e.key];
    if (e.key === 'LONGEST' ? !prev || e.meters > prev.meters + 1e-6 : beats(e, prev)) out.push({ effort: e, ...(prev ? { previous: prev } : {}) });
  }
  return out;
}

/**
 * The records each run set, for a whole history at once (each run's efforts worked out once): same answer as
 * `newRecordsOf` for every run, without redoing the runs before it each time. Runs that started at the same moment are
 * not compared with each other, like `newRecordsOf`. Keyed by session id; a run that set nothing has an empty list.
 */
export function recordsByRun(runs: readonly RecordRun[], config: Partial<RecordsConfig> = {}): Map<string, NewRecord[]> {
  const out = new Map<string, NewRecord[]>();
  const best: PersonalRecords = {};
  const sorted = [...runs].sort((a, b) => a.startedAt - b.startedAt);
  for (let i = 0; i < sorted.length; ) {
    // One group of runs started at the same moment: compared with the records before the group only.
    let j = i;
    while (j < sorted.length && sorted[j]!.startedAt === sorted[i]!.startedAt) j++;
    const group = sorted.slice(i, j).map((run) => ({ run, efforts: runEfforts(run, config) }));
    for (const { run, efforts } of group) {
      const fresh: NewRecord[] = [];
      for (const e of efforts) {
        const prev = best[e.key];
        if (e.key === 'LONGEST' ? !prev || e.meters > prev.meters + 1e-6 : beats(e, prev)) fresh.push({ effort: e, ...(prev ? { previous: prev } : {}) });
      }
      out.set(run.sessionId, fresh);
    }
    for (const { efforts } of group) for (const e of efforts) if (beats(e, best[e.key])) best[e.key] = e;
    i = j;
  }
  return out;
}

/** "24:10" or "1:42:05": a record's time. */
export function recordTime(seconds: number): string {
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}
