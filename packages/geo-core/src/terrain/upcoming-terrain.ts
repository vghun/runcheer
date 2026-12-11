import type { TerrainAnalysis, TerrainSegment, TerrainType } from './segment-terrain';

export interface UpcomingTerrain {
  /** Segment parameters come from the route file. Label: ROUTE. */
  segment: TerrainSegment;
  /** Meters still to go until the segment starts. It depends on the progress estimate. Label: ESTIMATED. */
  distanceToStartMeters: number;
}

export type UpcomingTerrainResult =
  | {
      status: 'AVAILABLE';
      /** The segment the Runner is estimated to be on now. */
      current: TerrainSegment;
      /** The segment right after it, or undefined when the Runner is on the last one. */
      next: UpcomingTerrain | undefined;
    }
  | { status: 'UNAVAILABLE'; message: string };

/**
 * FR-045: from the terrain segments (FR-044) and the estimated progress along the route
 * (meters from the start, never the straight-line distance to the finish), find the segment the
 * Runner is on and the one coming next. Progress outside the route is clamped to it.
 * A progress exactly on a boundary belongs to the segment that starts there.
 */
export function upcomingTerrain(analysis: TerrainAnalysis, progressMeters: number): UpcomingTerrainResult {
  if (analysis.status === 'UNAVAILABLE') return { status: 'UNAVAILABLE', message: analysis.message };
  const { segments } = analysis;
  if (segments.length === 0) return { status: 'UNAVAILABLE', message: 'Tuyến không có đoạn địa hình nào.' };

  let index = segments.findIndex((s) => progressMeters < s.endMeters);
  if (index < 0) index = segments.length - 1; // at or past the finish
  const current = segments[index]!;
  const nextSegment = segments[index + 1];
  const next = nextSegment ? { segment: nextSegment, distanceToStartMeters: Math.max(0, nextSegment.startMeters - progressMeters) } : undefined;
  return { status: 'AVAILABLE', current, next };
}

const TITLES: Record<TerrainType, string> = {
  FLAT: 'Đoạn bằng',
  UPHILL: 'Dốc lên',
  DOWNHILL: 'Dốc xuống',
  STEEP_UPHILL: 'Dốc lên gắt',
  STEEP_DOWNHILL: 'Dốc xuống gắt',
};

/** Vietnamese decimal comma: 15 -> "15,0". */
const decimal = (value: number, digits: number) => value.toFixed(digits).replace('.', ',');

export function terrainTitle(type: TerrainType): string {
  return TITLES[type];
}

/**
 * Text for the Runner and spectators, e.g.
 * "Dốc lên sắp tới, bắt đầu km 15,0, kết thúc km 16,2, dài 1,2 km, leo khoảng 65 m."
 * The distance line is an estimate and says so.
 */
export function describeUpcomingTerrain(upcoming: UpcomingTerrain): { headline: string; distance: string } {
  const s = upcoming.segment;
  const change = Math.round(Math.abs(s.elevationChangeMeters));
  let tail: string;
  if (s.type === 'UPHILL' || s.type === 'STEEP_UPHILL') tail = `leo khoảng ${change} m`;
  else if (s.type === 'DOWNHILL' || s.type === 'STEEP_DOWNHILL') tail = `xuống khoảng ${change} m`;
  else tail = change === 0 ? 'độ cao gần như không đổi' : `độ cao chênh khoảng ${change} m`;

  const headline =
    `${TITLES[s.type]} sắp tới, bắt đầu km ${decimal(s.startMeters / 1000, 1)}, kết thúc km ${decimal(s.endMeters / 1000, 1)}, ` +
    `dài ${decimal(s.lengthMeters / 1000, 1)} km, ${tail}.`;

  const d = upcoming.distanceToStartMeters;
  const distance = d >= 1000 ? `Còn khoảng ${decimal(d / 1000, 1)} km (ước tính)` : `Còn khoảng ${Math.round(d / 10) * 10} m (ước tính)`;
  return { headline, distance };
}
