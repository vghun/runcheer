import { DEFAULT_ELEVATION_CONFIG, type ElevationConfig } from '../elevation/config';
import type { ElevationSource } from '../elevation/provider';
import { findElevationProblems, type ElevationReason } from '../elevation/reliability';
import { smoothByDistance, sumGainAndLoss } from '../elevation/smoothing';
import type { AnalyzedRoute } from './analyze-route';

export interface ElevationProfilePoint {
  distanceMeters: number;
  /** As in the source (GPX or DEM). */
  rawMeters: number;
  /** After smoothing; this is what D+/D-, highest and lowest are computed from. */
  smoothedMeters: number;
}

export type ElevationStats =
  | {
      status: 'AVAILABLE';
      source: 'GPX' | 'DEM';
      provider?: string;
      gainMeters: number;
      lossMeters: number;
      highestMeters: number;
      lowestMeters: number;
      profile: ElevationProfilePoint[];
    }
  | {
      /** Data exists but looks wrong: show the reasons and no D+/D-. */
      status: 'UNRELIABLE';
      source: 'GPX' | 'DEM';
      provider?: string;
      reasons: ElevationReason[];
      profile: ElevationProfilePoint[];
    }
  | {
      /** No elevation data: show "không có dữ liệu độ cao", no D+/D-. */
      status: 'UNAVAILABLE';
      message: string;
      note?: string;
    };

export interface RouteStats {
  /** Distance and elevation are computed from the route file (or DEM), label ROUTE. */
  dataSource: 'ROUTE';
  totalDistanceMeters: number;
  elevation: ElevationStats;
}

export interface RouteStatsInput {
  route: AnalyzedRoute;
  source: ElevationSource;
  provider?: string;
  note?: string;
}

const NO_ELEVATION_MESSAGE = 'Không có dữ liệu độ cao';

/** FR-042: total distance, D+, D-, highest, lowest and elevation profile. Takes the output of resolveElevation. */
export function computeRouteStats(input: RouteStatsInput, config: Partial<ElevationConfig> = {}): RouteStats {
  const cfg: ElevationConfig = { ...DEFAULT_ELEVATION_CONFIG, ...config };
  const { route, source } = input;
  const base = { dataSource: 'ROUTE' as const, totalDistanceMeters: route.totalDistanceMeters };

  if (source === 'NONE' || route.elevation.status !== 'FULL') {
    const unavailable: ElevationStats = { status: 'UNAVAILABLE', message: NO_ELEVATION_MESSAGE };
    if (input.note) unavailable.note = input.note;
    return { ...base, elevation: unavailable };
  }

  const distances = route.points.map((p) => p.distanceMeters);
  const raw = route.points.map((p) => p.ele as number);
  const smoothed = smoothByDistance(distances, raw, cfg.smoothingWindowMeters);
  const profile: ElevationProfilePoint[] = route.points.map((p, i) => ({
    distanceMeters: p.distanceMeters,
    rawMeters: raw[i]!,
    smoothedMeters: smoothed[i]!,
  }));
  const common = input.provider ? { source, provider: input.provider } : { source };

  const reasons = findElevationProblems(route.points, cfg);
  if (reasons.length > 0) {
    return { ...base, elevation: { status: 'UNRELIABLE', ...common, reasons, profile } };
  }

  const { gain, loss } = sumGainAndLoss(smoothed, cfg.minElevationChangeMeters);
  return {
    ...base,
    elevation: {
      status: 'AVAILABLE',
      ...common,
      gainMeters: gain,
      lossMeters: loss,
      highestMeters: smoothed.reduce((a, b) => (b > a ? b : a), -Infinity),
      lowestMeters: smoothed.reduce((a, b) => (b < a ? b : a), Infinity),
      profile,
    },
  };
}
