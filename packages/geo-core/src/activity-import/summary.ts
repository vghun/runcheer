import type { ProgressSample } from '../pace';
import { runSummary, type RunSummary } from '../pace/run-summary';
import type { KmSplit } from '../pace/splits';
import type { LatLon } from '../shared/haversine';
import type { Activity, ActivityFormat, ActivityPoint, ActivitySource } from './types';

/** Heart rate and cadence of one km, from the points recorded inside it. Label: FILE. */
export interface KmMetrics {
  index: number;
  avgHeartRate?: number;
  maxHeartRate?: number;
  avgCadence?: number;
}

/** One stored point of heart rate / cadence (per time). */
export interface MetricSample {
  time: number;
  heartRate?: number;
  cadence?: number;
}

/**
 * What the phone or the browser sends to `POST /sessions/import`: the run thinned to at most a few thousand
 * points, never the file itself. The route is the path actually run; samples are (time, device distance).
 */
export interface ImportPayload {
  format: ActivityFormat;
  source: ActivitySource;
  device?: string;
  name?: string;
  startedAt: number;
  timerSeconds?: number;
  distanceMeters: number;
  distanceFromPositions: boolean;
  /** In time order; `lat`/`lon` only where the file had a position. */
  points: Array<{ time: number; distanceMeters: number; lat?: number; lon?: number; ele?: number; heartRate?: number; cadence?: number }>;
}

export interface ActivityOverview {
  /** Device distance (or summed from positions), whole run. */
  distanceMeters: number;
  /** Watch running time when the file has it, else first to last point. */
  durationSeconds: number;
  timerFromDevice: boolean;
  averagePaceSecondsPerKm?: number;
  summary: RunSummary;
  metrics: KmMetrics[];
  /** The path run, for a map. */
  path: LatLon[];
  /** Device distance at each point of `path`, to put the km marks where the watch counted them. */
  pathDistances: number[];
}

export const activitySamples = (points: readonly Pick<ActivityPoint, 'time' | 'distanceMeters'>[]): ProgressSample[] =>
  points.map((p) => ({ time: p.time, progressMeters: p.distanceMeters ?? 0 }));

/** Pause detection (proposed): a stretch with no point for this long... */
export const PAUSE_MIN_SECONDS = 20;
/** ...over which the device distance grew by less than this is the watch paused, not the Runner running. */
export const PAUSE_MAX_METERS = 5;

/**
 * Samples on the watch's running clock: when the file says the timer ran shorter than the whole run (the watch was
 * paused), each pause (a long stretch without points and without distance) is taken out of the times, the way the
 * watch leaves it out of its own km times. Without that sign of a pause, times are kept as recorded.
 */
export function movingSamples(points: readonly Pick<ActivityPoint, 'time' | 'distanceMeters'>[], startedAt: number, timerSeconds?: number): ProgressSample[] {
  const samples = activitySamples(points);
  const last = samples[samples.length - 1];
  if (!last || timerSeconds === undefined || (last.time - startedAt) / 1000 - timerSeconds < PAUSE_MIN_SECONDS / 2) return samples;
  const out: ProgressSample[] = [];
  let removed = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]!;
    const prev = samples[i - 1];
    if (prev && s.time - prev.time >= PAUSE_MIN_SECONDS * 1000 && s.progressMeters - prev.progressMeters < PAUSE_MAX_METERS) removed += s.time - prev.time;
    out.push({ time: s.time - removed, progressMeters: s.progressMeters });
  }
  return out;
}

/**
 * Heart rate and cadence for each km of `splits`: a point belongs to the km its distance falls in. Absent
 * values (no sensor, no data in that km) stay absent.
 */
export function kmMetrics(samples: readonly ProgressSample[], metrics: readonly MetricSample[], splits: readonly KmSplit[]): KmMetrics[] {
  const distanceAt = new Map(samples.map((s) => [s.time, s.progressMeters]));
  const buckets = splits.map(() => ({ hr: [] as number[], cad: [] as number[] }));
  for (const m of metrics) {
    const d = distanceAt.get(m.time);
    if (d === undefined) continue;
    const k = splits.findIndex((s) => d >= s.fromMeters && (d < s.toMeters || (s.partial && d <= s.toMeters)));
    if (k < 0) continue;
    if (m.heartRate !== undefined && m.heartRate > 0) buckets[k]!.hr.push(m.heartRate);
    if (m.cadence !== undefined && m.cadence > 0) buckets[k]!.cad.push(m.cadence);
  }
  return splits.map((s, i) => {
    const b = buckets[i]!;
    const out: KmMetrics = { index: s.index };
    if (b.hr.length) {
      out.avgHeartRate = Math.round(b.hr.reduce((a, v) => a + v, 0) / b.hr.length);
      out.maxHeartRate = Math.max(...b.hr);
    }
    if (b.cad.length) out.avgCadence = Math.round(b.cad.reduce((a, v) => a + v, 0) / b.cad.length);
    return out;
  });
}

/** Everything the preview and the result page show, worked out the same way on the web, the phone and in tests. */
export function activityOverview(a: Pick<ImportPayload, 'startedAt' | 'distanceMeters' | 'timerSeconds' | 'points'>): ActivityOverview {
  const samples = movingSamples(a.points, a.startedAt, a.timerSeconds);
  // The watch's own distance: it never skips along a route (there is none).
  const summary = runSummary(samples, a.startedAt, { skips: false });
  // Metrics are joined by the recorded time, so they use the samples as recorded.
  const metrics = kmMetrics(activitySamples(a.points), a.points, summary.splits);
  const last = a.points[a.points.length - 1];
  const elapsed = last ? (last.time - a.startedAt) / 1000 : 0;
  const durationSeconds = a.timerSeconds ?? elapsed;
  const path: LatLon[] = [];
  const pathDistances: number[] = [];
  for (const p of a.points) {
    if (p.lat === undefined || p.lon === undefined) continue;
    path.push({ lat: p.lat, lon: p.lon });
    pathDistances.push(p.distanceMeters);
  }
  return {
    distanceMeters: a.distanceMeters,
    durationSeconds,
    timerFromDevice: a.timerSeconds !== undefined,
    ...(a.distanceMeters >= 100 && durationSeconds > 0 ? { averagePaceSecondsPerKm: (durationSeconds / a.distanceMeters) * 1000 } : {}),
    summary,
    metrics,
    path,
    pathDistances,
  };
}

/**
 * Keeps at most `max` points, evenly by time, always with the first and the last (start and finish stay exact).
 * Proposed default 2000: enough for a map and for km splits of a marathon (~ one point every 8 s).
 */
export function thinActivity(activity: Activity, max = 2000): ImportPayload {
  const pts = activity.points;
  let kept: ActivityPoint[] = pts;
  if (pts.length > max) {
    const keep = new Set<number>();
    const step = (pts.length - 1) / (max - 1);
    for (let i = 0; i < max; i++) keep.add(Math.round(i * step));
    // Both ends of every pause stay, so the pause is still seen after thinning (a few points over `max` at most).
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      if (b.time - a.time >= PAUSE_MIN_SECONDS * 1000 && (b.distanceMeters ?? 0) - (a.distanceMeters ?? 0) < PAUSE_MAX_METERS) {
        keep.add(i - 1);
        keep.add(i);
      }
    }
    kept = [...keep].sort((x, y) => x - y).map((i) => pts[i]!);
  }
  return {
    format: activity.format,
    source: activity.source,
    ...(activity.device ? { device: activity.device } : {}),
    ...(activity.name ? { name: activity.name } : {}),
    startedAt: activity.startedAt,
    ...(activity.timerSeconds !== undefined ? { timerSeconds: activity.timerSeconds } : {}),
    distanceMeters: activity.distanceMeters,
    distanceFromPositions: activity.distanceFromPositions,
    points: kept.map((p) => ({
      time: p.time,
      distanceMeters: p.distanceMeters ?? 0,
      ...(p.lat !== undefined && p.lon !== undefined ? { lat: round(p.lat, 6), lon: round(p.lon, 6) } : {}),
      ...(p.ele !== undefined ? { ele: round(p.ele, 1) } : {}),
      ...(p.heartRate !== undefined ? { heartRate: p.heartRate } : {}),
      ...(p.cadence !== undefined ? { cadence: p.cadence } : {}),
    })),
  };
}

const round = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits;

/** "Từ Garmin · Forerunner 55", "Từ Strava", "Từ file"; a free run: "GPS điện thoại". */
export function activitySourceLabel(source: ActivitySource | 'PHONE', device?: string): string {
  if (source === 'PHONE') return 'GPS điện thoại';
  const base = source === 'GARMIN' ? 'Từ Garmin' : source === 'STRAVA' ? 'Từ Strava' : 'Từ file';
  return device ? `${base} · ${device}` : base;
}

/**
 * The overview of an imported run as stored by the server (samples = time and the watch's distance, heart rate and
 * cadence apart): the same numbers as the preview before it was sent. Web and phone call this; no second formula.
 */
export function storedImportOverview(input: {
  startedAt: number;
  samples: readonly ProgressSample[];
  metrics?: readonly MetricSample[];
  timerSeconds?: number;
  distanceMeters: number;
}): ActivityOverview {
  const byTime = new Map((input.metrics ?? []).map((m) => [m.time, m]));
  return activityOverview({
    startedAt: input.startedAt,
    distanceMeters: input.distanceMeters,
    ...(input.timerSeconds !== undefined ? { timerSeconds: input.timerSeconds } : {}),
    points: input.samples.map((s) => {
      const m = byTime.get(s.time);
      return {
        time: s.time,
        distanceMeters: s.progressMeters,
        ...(m?.heartRate !== undefined ? { heartRate: m.heartRate } : {}),
        ...(m?.cadence !== undefined ? { cadence: m.cadence } : {}),
      };
    }),
  });
}
