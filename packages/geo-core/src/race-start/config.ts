/**
 * Thresholds for starting a race on its own from GPS (FR-063, "Sẵn sàng" + auto start).
 * All proposed values: not in SRS v1.2 yet, waiting for the project owner's approval.
 */
export interface RaceStartConfig {
  /** A fix this close to the first route point counts as "at the start". Proposed: 60 m. */
  startZoneMeters: number;
  /**
   * Inside the start zone, a fix matched at most this far along the route (or behind the line) is "at the line".
   * The start time is the last fix at the line. Proposed: 15 m.
   */
  startLineMeters: number;
  /** Progress along the route, after the last fix at the line, that counts as "started". Proposed: 50 m. */
  departureMeters: number;
  /** The race may start on its own this long before the scheduled time (a gun fired early, a watch off). Proposed: 10 min. */
  earlyStartToleranceMs: number;
  /** "Sẵn sàng" can be pressed at the earliest this long before the scheduled time. Proposed: 2 h. */
  armWindowBeforeMs: number;
  /** Not started this long after the scheduled time: remind the Runner to start by hand (auto start keeps waiting). Proposed: 15 min. */
  manualReminderAfterMs: number;
  /** After this long past the scheduled time, auto start is given up for good. Proposed: 3 h. */
  autoStartGiveUpMs: number;
  /** Fixes kept to replay into the tracker once started (about 2 h at one fix every 2 s). Protects memory. */
  maxBufferedFixes: number;
}

export const DEFAULT_RACE_START_CONFIG: RaceStartConfig = {
  startZoneMeters: 60,
  startLineMeters: 15,
  departureMeters: 50,
  earlyStartToleranceMs: 10 * 60_000,
  armWindowBeforeMs: 2 * 3_600_000,
  manualReminderAfterMs: 15 * 60_000,
  autoStartGiveUpMs: 3 * 3_600_000,
  maxBufferedFixes: 3600,
};
