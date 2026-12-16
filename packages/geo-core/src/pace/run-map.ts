import { cumulativeDistancesMeters } from '../route-metrics/cumulative-distance';
import { pointAtDistance } from '../route-metrics/pick-point';
import type { LatLon } from '../shared/haversine';
import { formatPace } from './pace';
import type { RunSummary } from './run-summary';

export type KmMarkTone = 'FAST' | 'SLOW' | 'NORMAL' | 'NO_DATA' | 'SKIPPED';

export interface KmMark extends LatLon {
  /** 1 for the end of the first km. */
  index: number;
  /** "Km 3 · 5:12" or "Km 3 · không đủ dữ liệu". */
  label: string;
  tone: KmMarkTone;
}

export interface RunMap {
  /** The part of the route covered, from the start to the furthest progress (ESTIMATED). */
  done: LatLon[];
  /** At the end of each km covered (the last one at the furthest point when it is shorter). */
  marks: KmMark[];
  /** Parts of the route not run, each as a line along the route, with its label ("Bỏ qua 1,2 km"). */
  skipped: Array<{ line: LatLon[]; label: string }>;
}

/**
 * Where a finished run went, for a map: the route up to the furthest progress, and a mark at the end of each
 * km with its pace. Drawn on the GPX route from estimated progress (ESTIMATED), not from a raw GPS trace,
 * which is not kept.
 */
export function runMap(
  route: readonly LatLon[],
  summary: Pick<RunSummary, 'distanceMeters' | 'splits' | 'fastestIndex' | 'slowestIndex'> & Partial<Pick<RunSummary, 'furthestMeters' | 'skipped'>>,
  /**
   * Distance at each route point as a watch counted it (a run imported from a file, label FILE). Without it the
   * distances are measured along the route. Ignored unless there is one per point and they never go back.
   */
  pointDistances?: readonly number[],
): RunMap {
  const furthest = summary.furthestMeters ?? summary.distanceMeters;
  if (route.length < 2 || furthest <= 0) return { done: [], marks: [], skipped: [] };
  const own = pointDistances && pointDistances.length === route.length && pointDistances.every((d, i) => i === 0 || d >= pointDistances[i - 1]!);
  const dist = own ? [...pointDistances] : cumulativeDistancesMeters(route);
  const withDist = route.map((p, i) => ({ lat: p.lat, lon: p.lon, distanceMeters: dist[i]! }));
  const end = Math.min(furthest, dist[dist.length - 1]!);

  const done: LatLon[] = [];
  for (const p of withDist) {
    if (p.distanceMeters >= end) break;
    done.push({ lat: p.lat, lon: p.lon });
  }
  const tip = pointAtDistance(withDist, end);
  if (tip) done.push(tip);

  const marks: KmMark[] = [];
  for (const sp of summary.splits) {
    const at = pointAtDistance(withDist, Math.min(sp.toMeters, end));
    if (!at) continue;
    const tone: KmMarkTone =
      sp.status === 'SKIPPED' ? 'SKIPPED' : sp.status !== 'OK' || !sp.pace ? 'NO_DATA' : sp.index === summary.fastestIndex ? 'FAST' : sp.index === summary.slowestIndex ? 'SLOW' : 'NORMAL';
    const pace = sp.pace ? formatPace(sp.pace).replace(' /km', '') : undefined;
    marks.push({ ...at, index: sp.index, tone, label: pace ? `Km ${sp.index} · ${pace}` : tone === 'SKIPPED' ? `Km ${sp.index} · có đoạn bỏ qua` : `Km ${sp.index} · không đủ dữ liệu` });
  }
  const skipped = (summary.skipped ?? []).flatMap((x) => {
    const from = Math.min(x.fromMeters, end);
    const to = Math.min(x.toMeters, end);
    if (to <= from) return [];
    const line: LatLon[] = [];
    const a = pointAtDistance(withDist, from);
    if (a) line.push(a);
    for (const p of withDist) if (p.distanceMeters > from && p.distanceMeters < to) line.push({ lat: p.lat, lon: p.lon });
    const b = pointAtDistance(withDist, to);
    if (b) line.push(b);
    const km = (x.notRunMeters / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
    return line.length >= 2 ? [{ line, label: x.notRunMeters >= 50 ? `Bỏ qua ${km} km` : 'Bỏ qua' }] : [];
  });
  return { done: done.length >= 2 ? done : [], marks, skipped };
}
