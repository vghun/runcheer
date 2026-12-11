export interface ElevationConfig {
  /**
   * Moving-average window along the route, in meters, centered on each point.
   * Proposed default (SRS v1.2 gives the method but no window): needs owner approval.
   */
  smoothingWindowMeters: number;
  /** Elevation changes smaller than this are ignored when summing D+/D- (SRS v1.2: 3 m). */
  minElevationChangeMeters: number;
  /** More than this share of points at exactly 0 m marks the elevation as unreliable. Proposed default. */
  zeroElevationFractionThreshold: number;
  /** A step between consecutive points changing by at least this many meters... */
  maxElevationJumpMeters: number;
  /** ...and steeper than this grade (1 = 100%) marks the elevation as unreliable. Proposed default. */
  maxGradeBetweenPoints: number;
}

export const DEFAULT_ELEVATION_CONFIG: ElevationConfig = {
  smoothingWindowMeters: 50,
  minElevationChangeMeters: 3,
  zeroElevationFractionThreshold: 0.1,
  maxElevationJumpMeters: 30,
  maxGradeBetweenPoints: 1,
};
