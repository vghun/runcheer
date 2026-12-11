export interface CheckpointConfig {
  /** A point picked on the map must be within this distance of the route to be placed on it. Proposed default, not in the SRS. */
  maxDistanceFromRouteMeters: number;
  /**
   * Places on the route that are at least this far apart (along the route) count as different candidates
   * (out and back, laps). Closer ones are the same place. Proposed default, not in the SRS.
   */
  candidateSeparationMeters: number;
}

export const DEFAULT_CHECKPOINT_CONFIG: CheckpointConfig = {
  maxDistanceFromRouteMeters: 50,
  candidateSeparationMeters: 100,
};
