export interface RouteMatchingConfig {
  /** GPS fixes with a reported error larger than this are dropped. SRS v1.2 proposed default: 50 m. */
  maxAccuracyMeters: number;
  /** Deviation from the route above this counts as "off route". SRS v1.2 proposed default: 75 m... */
  offRouteMeters: number;
  /** ...for this many seconds in a row. SRS v1.2 proposed default: 30 s. */
  offRouteSeconds: number;
  /** No usable fix for this long means "GPS lost". Proposed default, not in the SRS. */
  gpsLostAfterSeconds: number;
  /** Search window ahead of the last progress, before adding what the runner could have covered meanwhile. Proposed. */
  baseWindowMeters: number;
  /** Search window behind the last progress (noise tolerance; progress itself never goes back). Proposed. */
  backWindowMeters: number;
  /** Fastest plausible speed; widens the window after a gap by this speed times the elapsed time. Proposed. */
  maxSpeedMetersPerSecond: number;
  /** Typical running speed: where the runner is expected to be = last progress + this speed x elapsed time. Proposed. */
  cruiseSpeedMetersPerSecond: number;
  /**
   * Candidate score = deviation + this per meter between the candidate and the expected position.
   * Breaks ties where the route runs over itself (out and back, laps) in favour of the pass the runner is on. Proposed.
   */
  positionPenaltyPerMeter: number;
  /** Another place on the route at least this far along, nearly as close to the fix, makes the match ambiguous. */
  ambiguitySeparationMeters: number;
  ambiguityMarginMeters: number;
  /** Confidence value at or above which the level is HIGH / MEDIUM (below MEDIUM is LOW). */
  confidenceHigh: number;
  confidenceMedium: number;
}

export const DEFAULT_ROUTE_MATCHING_CONFIG: RouteMatchingConfig = {
  maxAccuracyMeters: 50,
  offRouteMeters: 75,
  offRouteSeconds: 30,
  gpsLostAfterSeconds: 15,
  baseWindowMeters: 100,
  backWindowMeters: 50,
  maxSpeedMetersPerSecond: 8,
  cruiseSpeedMetersPerSecond: 3,
  positionPenaltyPerMeter: 0.1,
  ambiguitySeparationMeters: 100,
  ambiguityMarginMeters: 15,
  confidenceHigh: 0.7,
  confidenceMedium: 0.4,
};
