import { localDate, VIETNAM_TIME_ZONE } from '../calendar/dates';
import { DEFAULT_SPLIT_CONFIG, type SplitConfig } from '../pace/splits';
import type { ProgressSample } from '../pace/pace';
import { haversineMeters, type LatLon } from '../shared/haversine';
import { METERS_PER_DEGREE, projectOnSegment } from '../shared/project';

/** What kind of race the Runner said it is when creating it. Null/undefined: an old race, not asked yet. */
export type RaceKind = 'EVENT' | 'TRAINING';

export interface AwardConfig {
  /** The race must exist this long before the run really started (not the planned time). Proposed. */
  minLeadHours: number;
  /** Share of the race route that must have been run. Leaves room for watch error (1–3%). Proposed. */
  minCoverage: number;
}

export const DEFAULT_AWARD_CONFIG: AwardConfig = { minLeadHours: 24, minCoverage: 0.95 };

export type AwardReason = 'NOT_EVENT' | 'NOT_ENDED' | 'RACE_TOO_LATE' | 'INCOMPLETE';

export interface AwardInput {
  kind?: RaceKind | null;
  ended: boolean;
  /** Epoch ms the race was created. */
  raceCreatedAt: number;
  /** Epoch ms the run really started. */
  runStartedAt: number;
  /** FILE: the watch distance. ESTIMATED: furthest progress along the route. */
  ranMeters: number;
  /** Length of the race route (ROUTE). */
  routeMeters: number;
}

export type AwardEligibility = { eligible: true } | { eligible: false; reason: AwardReason };

/**
 * Whether a finished run earns the award ("bằng khen"). The app issues it by itself: no button, no number
 * the Runner can type in. Only a race the Runner called a race ("Giải chạy") before the day, run in full.
 */
export function awardEligibility(input: AwardInput, config: Partial<AwardConfig> = {}): AwardEligibility {
  const cfg = { ...DEFAULT_AWARD_CONFIG, ...config };
  if (input.kind !== 'EVENT') return { eligible: false, reason: 'NOT_EVENT' };
  if (!input.ended) return { eligible: false, reason: 'NOT_ENDED' };
  if (input.raceCreatedAt > input.runStartedAt - cfg.minLeadHours * 3_600_000) return { eligible: false, reason: 'RACE_TOO_LATE' };
  if (!(input.routeMeters > 0) || input.ranMeters < input.routeMeters * cfg.minCoverage) return { eligible: false, reason: 'INCOMPLETE' };
  return { eligible: true };
}

/** One line for each reason, shared by web and app. `ran`/`route` in meters, for INCOMPLETE. */
export function awardReasonText(reason: AwardReason, ranMeters?: number, routeMeters?: number): string {
  switch (reason) {
    case 'NOT_EVENT':
      return 'Buổi tập: bằng khen chỉ dành cho giải chạy.';
    case 'NOT_ENDED':
      return 'Buổi chạy chưa kết thúc.';
    case 'RACE_TOO_LATE':
      return 'Giải được tạo chưa đủ 24 giờ trước giờ chạy, nên không có bằng khen.';
    case 'INCOMPLETE': {
      if (ranMeters === undefined || routeMeters === undefined) return 'Chưa chạy đủ tuyến giải.';
      return `Đã chạy ${km(ranMeters)}/${km(routeMeters)} km, chưa đủ tuyến giải.`;
    }
  }
}

const km = (m: number) => (Math.floor(m / 100) / 10).toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// ---------------------------------------------------------------------------------------------------------
// A watch file instead of the app's numbers: same day, same route.

export interface FileMatchConfig {
  /** A point of the file counts as on the route within this distance of it. Proposed. */
  nearMeters: number;
  /** Share of the file's points that must be on the route. Proposed. */
  minShare: number;
  /** Fewer positioned points than this: the route cannot be checked (treadmill, no GPS). */
  minPoints: number;
}

export const DEFAULT_FILE_MATCH_CONFIG: FileMatchConfig = { nearMeters: 50, minShare: 0.9, minPoints: 10 };

/**
 * Share (0..1) of `track` points that lie within `nearMeters` of the `route` polyline. Uses a grid over the
 * route's segments so a 2000-point file against a 50 000-point route stays fast.
 */
export function shareNearRoute(track: readonly LatLon[], route: readonly LatLon[], nearMeters: number): number {
  if (track.length === 0 || route.length === 0) return 0;
  const lat0 = route[0]!.lat;
  const cosLat = Math.cos((lat0 * Math.PI) / 180);
  const cellDegLat = Math.max(nearMeters, 25) / METERS_PER_DEGREE;
  const cellDegLon = cellDegLat / Math.max(cosLat, 0.01);
  const key = (cx: number, cy: number) => `${cx}:${cy}`;
  const grid = new Map<string, number[]>();
  const pad = nearMeters / METERS_PER_DEGREE;
  const padLon = pad / Math.max(cosLat, 0.01);
  const segs = Math.max(route.length - 1, 1);
  for (let i = 0; i < segs; i++) {
    const a = route[i]!;
    const b = route[Math.min(i + 1, route.length - 1)]!;
    const x0 = Math.floor((Math.min(a.lon, b.lon) - padLon) / cellDegLon);
    const x1 = Math.floor((Math.max(a.lon, b.lon) + padLon) / cellDegLon);
    const y0 = Math.floor((Math.min(a.lat, b.lat) - pad) / cellDegLat);
    const y1 = Math.floor((Math.max(a.lat, b.lat) + pad) / cellDegLat);
    // A very long segment (sparse GPX) over thousands of cells is still fine: routes are a few hundred km at most.
    for (let cx = x0; cx <= x1; cx++)
      for (let cy = y0; cy <= y1; cy++) {
        const k = key(cx, cy);
        const list = grid.get(k);
        if (list) list.push(i);
        else grid.set(k, [i]);
      }
  }
  let near = 0;
  for (const p of track) {
    const list = grid.get(key(Math.floor(p.lon / cellDegLon), Math.floor(p.lat / cellDegLat)));
    if (!list) continue;
    const c = Math.cos((p.lat * Math.PI) / 180);
    for (const i of list) {
      const a = route[i]!;
      const b = route[Math.min(i + 1, route.length - 1)]!;
      const d = projectOnSegment(p, a, b, c)?.deviation ?? haversineMeters(p, a);
      if (d <= nearMeters) {
        near++;
        break;
      }
    }
  }
  return near / track.length;
}

export type FileMatch =
  | { ok: true; share: number }
  | { ok: false; reason: 'NOT_SAME_DAY' | 'NO_POSITIONS' | 'OFF_ROUTE'; share?: number };

/**
 * Whether a watch file is the same run as an app run: the same calendar day (Vietnam time; the watch may have
 * been started late or the app forgotten) and the file's track along the app run's route.
 */
export function fileMatchesRun(
  file: { startedAt: number; points: ReadonlyArray<{ lat?: number; lon?: number }> },
  run: { startedAt: number; route: readonly LatLon[] },
  config: Partial<FileMatchConfig> = {},
  timeZone: string = VIETNAM_TIME_ZONE,
): FileMatch {
  const cfg = { ...DEFAULT_FILE_MATCH_CONFIG, ...config };
  if (localDate(file.startedAt, timeZone) !== localDate(run.startedAt, timeZone)) return { ok: false, reason: 'NOT_SAME_DAY' };
  const track: LatLon[] = [];
  for (const p of file.points) if (typeof p.lat === 'number' && typeof p.lon === 'number') track.push({ lat: p.lat, lon: p.lon });
  if (track.length < cfg.minPoints) return { ok: false, reason: 'NO_POSITIONS' };
  const share = shareNearRoute(track, run.route, cfg.nearMeters);
  return share >= cfg.minShare ? { ok: true, share } : { ok: false, reason: 'OFF_ROUTE', share };
}

export function fileMatchText(reason: 'NOT_SAME_DAY' | 'NO_POSITIONS' | 'OFF_ROUTE'): string {
  switch (reason) {
    case 'NOT_SAME_DAY':
      return 'File này không cùng ngày với buổi chạy.';
    case 'NO_POSITIONS':
      return 'File này không có vị trí GPS, nên không kiểm được tuyến.';
    case 'OFF_ROUTE':
      return 'File này không chạy theo tuyến của buổi chạy.';
  }
}

// ---------------------------------------------------------------------------------------------------------
// Missing GPS stretches, printed small on the award ("Thiếu dữ liệu GPS km 6,8–9,5").

export interface ProgressGap {
  fromMeters: number;
  toMeters: number;
}

/** Stretches of an estimated run with no data: the same rule as the km splits (never filled in). */
export function progressGaps(
  samples: readonly ProgressSample[],
  startedAtMs: number,
  config: Partial<Pick<SplitConfig, 'maxGapSeconds' | 'maxGapMeters'>> = {},
  /** Parts the Runner skipped (`RunSummary.skipped`): GPS was there, so they are not missing GPS. */
  skipped: readonly ProgressGap[] = [],
): ProgressGap[] {
  const cfg = { ...DEFAULT_SPLIT_CONFIG, ...config };
  const out: ProgressGap[] = [];
  let prev: ProgressSample = { time: startedAtMs, progressMeters: 0 };
  for (const s of samples) {
    if (s.time <= prev.time || s.progressMeters < prev.progressMeters) continue;
    if (s.time - prev.time > cfg.maxGapSeconds * 1000 || s.progressMeters - prev.progressMeters > cfg.maxGapMeters) {
      const last = out[out.length - 1];
      if (last && last.toMeters >= prev.progressMeters) last.toMeters = s.progressMeters;
      else out.push({ fromMeters: prev.progressMeters, toMeters: s.progressMeters });
    }
    prev = s;
  }
  // A long stop in place (time gap, no distance) is not missing GPS along the route.
  return out.filter((g) => g.toMeters - g.fromMeters > 0 && !skipped.some((x) => x.fromMeters < g.toMeters && x.toMeters > g.fromMeters));
}

export function gapsText(gaps: readonly ProgressGap[]): string | undefined {
  if (gaps.length === 0) return undefined;
  const one = (g: ProgressGap) => `km ${(g.fromMeters / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}–${(g.toMeters / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}`;
  return `Thiếu dữ liệu GPS ${gaps.slice(0, 3).map(one).join(', ')}${gaps.length > 3 ? '…' : ''}`;
}
