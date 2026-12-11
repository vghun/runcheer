import type { ElevationProfilePoint, RouteStats } from '../route-metrics/route-stats';
import { DEFAULT_TERRAIN_CONFIG, type TerrainConfig } from './config';

export type TerrainType = 'FLAT' | 'UPHILL' | 'DOWNHILL' | 'STEEP_UPHILL' | 'STEEP_DOWNHILL';

export interface TerrainSegment {
  type: TerrainType;
  startMeters: number;
  endMeters: number;
  lengthMeters: number;
  /** Elevations are from the smoothed profile (source GPX or DEM, see the route's elevation stats). */
  startElevationMeters: number;
  endElevationMeters: number;
  elevationChangeMeters: number;
  /** Percent, signed: positive uphill. */
  averageGradePercent: number;
}

export type TerrainAnalysis =
  | { status: 'AVAILABLE'; dataSource: 'ROUTE'; segments: TerrainSegment[] }
  | {
      /** No segmentation: show `message`. Never guessed from missing or untrustworthy elevation. */
      status: 'UNAVAILABLE';
      reason: 'ELEVATION_UNAVAILABLE' | 'ELEVATION_UNRELIABLE' | 'ROUTE_HAS_NO_LENGTH';
      message: string;
    };

interface Span {
  startM: number;
  endM: number;
  startE: number;
  endE: number;
}

const gradePercent = (s: Span) => ((s.endE - s.startE) / (s.endM - s.startM)) * 100;

function classify(grade: number, cfg: TerrainConfig): TerrainType {
  const abs = Math.abs(grade);
  if (abs < cfg.flatMaxGradePercent) return 'FLAT';
  const up = grade > 0;
  if (abs >= cfg.steepMinGradePercent) return up ? 'STEEP_UPHILL' : 'STEEP_DOWNHILL';
  return up ? 'UPHILL' : 'DOWNHILL';
}

/** Linear interpolation of the smoothed profile at a distance; `hint` is a moving start index. */
function elevationAt(profile: readonly ElevationProfilePoint[], d: number, hint: { i: number }): number {
  let i = hint.i;
  while (i < profile.length - 2 && profile[i + 1]!.distanceMeters < d) i++;
  hint.i = i;
  const a = profile[i]!;
  const b = profile[Math.min(i + 1, profile.length - 1)]!;
  const span = b.distanceMeters - a.distanceMeters;
  if (span <= 0) return a.smoothedMeters;
  const t = Math.min(1, Math.max(0, (d - a.distanceMeters) / span));
  return a.smoothedMeters + t * (b.smoothedMeters - a.smoothedMeters);
}

function join(a: Span, b: Span): Span {
  return { startM: a.startM, endM: b.endM, startE: a.startE, endE: b.endE };
}

/** Merge neighbours that now classify the same, until none do. */
function coalesce(spans: Span[], cfg: TerrainConfig): Span[] {
  let out = spans;
  for (;;) {
    const next: Span[] = [];
    let merged = false;
    for (const s of out) {
      const last = next[next.length - 1];
      if (last && classify(gradePercent(last), cfg) === classify(gradePercent(s), cfg)) {
        next[next.length - 1] = join(last, s);
        merged = true;
      } else next.push(s);
    }
    out = next;
    if (!merged) return out;
  }
}

/**
 * FR-044: split the route into FLAT / UPHILL / DOWNHILL / STEEP_UPHILL / STEEP_DOWNHILL segments.
 * Grade is measured on the smoothed elevation profile in steps of `sampleMeters`; neighbouring steps of
 * the same class are grouped; segments shorter than `minSegmentMeters` are merged into the longer
 * neighbour and re-classified from their new average grade. Needs reliable elevation (FR-042).
 */
export function segmentTerrain(stats: RouteStats, config: Partial<TerrainConfig> = {}): TerrainAnalysis {
  const cfg: TerrainConfig = { ...DEFAULT_TERRAIN_CONFIG, ...config };
  const elevation = stats.elevation;
  if (elevation.status === 'UNAVAILABLE') {
    return { status: 'UNAVAILABLE', reason: 'ELEVATION_UNAVAILABLE', message: elevation.message };
  }
  if (elevation.status === 'UNRELIABLE') {
    return {
      status: 'UNAVAILABLE',
      reason: 'ELEVATION_UNRELIABLE',
      message: `Không chia đoạn địa hình vì độ cao không đáng tin: ${elevation.reasons.map((r) => r.message).join(' ')}`,
    };
  }

  const profile = elevation.profile;
  const total = profile[profile.length - 1]?.distanceMeters ?? 0;
  if (total <= 0) {
    return { status: 'UNAVAILABLE', reason: 'ROUTE_HAS_NO_LENGTH', message: 'Tuyến không có chiều dài, không chia đoạn được.' };
  }

  // 1. Steps of equal length along the route.
  const hint = { i: 0 };
  let spans: Span[] = [];
  for (let start = 0; start < total; start += cfg.sampleMeters) {
    const end = Math.min(start + cfg.sampleMeters, total);
    spans.push({ startM: start, endM: end, startE: elevationAt(profile, start, hint), endE: elevationAt(profile, end, hint) });
  }

  // 2. Group by class, then absorb short segments until none is left.
  spans = coalesce(spans, cfg);
  while (spans.length > 1) {
    let shortest = -1;
    for (let i = 0; i < spans.length; i++) {
      const len = spans[i]!.endM - spans[i]!.startM;
      if (len < cfg.minSegmentMeters && (shortest < 0 || len < spans[shortest]!.endM - spans[shortest]!.startM)) shortest = i;
    }
    if (shortest < 0) break;
    const prev = spans[shortest - 1];
    const next = spans[shortest + 1];
    const intoPrev = prev && (!next || prev.endM - prev.startM >= next.endM - next.startM);
    if (intoPrev) spans.splice(shortest - 1, 2, join(prev, spans[shortest]!));
    else spans.splice(shortest, 2, join(spans[shortest]!, next!));
    spans = coalesce(spans, cfg);
  }

  const segments: TerrainSegment[] = spans.map((s) => {
    const grade = gradePercent(s);
    return {
      type: classify(grade, cfg),
      startMeters: s.startM,
      endMeters: s.endM,
      lengthMeters: s.endM - s.startM,
      startElevationMeters: s.startE,
      endElevationMeters: s.endE,
      elevationChangeMeters: s.endE - s.startE,
      averageGradePercent: grade,
    };
  });
  return { status: 'AVAILABLE', dataSource: 'ROUTE', segments };
}
