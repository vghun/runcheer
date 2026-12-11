export interface TerrainConfig {
  /** |grade| below this (percent) is FLAT. SRS v1.2 proposed default: 2. */
  flatMaxGradePercent: number;
  /** |grade| at or above this (percent) is STEEP. SRS v1.2 proposed default: 8. */
  steepMinGradePercent: number;
  /** Segments shorter than this are merged into a neighbour. SRS v1.2 proposed default: 200 m. */
  minSegmentMeters: number;
  /** Grade is measured over steps of this length before grouping. Proposed default, not in the SRS. */
  sampleMeters: number;
}

export const DEFAULT_TERRAIN_CONFIG: TerrainConfig = {
  flatMaxGradePercent: 2,
  steepMinGradePercent: 8,
  minSegmentMeters: 200,
  sampleMeters: 50,
};
