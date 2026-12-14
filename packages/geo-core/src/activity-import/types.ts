/** Where an imported run comes from (guessed from the file itself). Shown as "Từ Garmin" / "Từ Strava" / "Từ file". */
export type ActivitySource = 'GARMIN' | 'STRAVA' | 'OTHER';
export type ActivityFormat = 'TCX' | 'FIT' | 'GPX';

/** One recorded point. Label: FILE (what the watch or the app that made the file recorded). */
export interface ActivityPoint {
  /** Epoch ms. */
  time: number;
  lat?: number;
  lon?: number;
  /** Distance from the start as the device recorded it (or summed from positions when the file has none). */
  distanceMeters?: number;
  /** Meters, as in the file. Never filled in. */
  ele?: number;
  heartRate?: number;
  /** Steps per minute (both feet). */
  cadence?: number;
}

/** A run read from a watch file. Every number is from the file: nothing is estimated or made up. */
export interface Activity {
  format: ActivityFormat;
  source: ActivitySource;
  /** Device name when the file says it ("Forerunner 55"). */
  device?: string;
  /** Name in the file (Strava/Garmin GPX), when any. */
  name?: string;
  startedAt: number;
  /** Time the watch was running (pauses left out), when the file has it (TCX laps, FIT session). */
  timerSeconds?: number;
  /** Total distance: the device's own number when the file has one, otherwise summed from positions. */
  distanceMeters: number;
  /** True when `distanceMeters` and the points' distances were summed from positions (no device distance). */
  distanceFromPositions: boolean;
  /** In time order, with a distance on every point. */
  points: ActivityPoint[];
}

export type ActivityFileResult =
  | { kind: 'ACTIVITY'; activity: Activity }
  /** A planned route (Garmin course, GPX route): belongs to "Tạo race", not to the history. */
  | { kind: 'COURSE'; format: ActivityFormat }
  | { kind: 'UNREADABLE'; reason: string };

export interface ActivityImportConfig {
  /** Larger files are refused before reading. Proposed. */
  maxFileBytes: number;
  /** A run needs at least this many timed points. */
  minPoints: number;
}

export const DEFAULT_ACTIVITY_IMPORT_CONFIG: ActivityImportConfig = {
  maxFileBytes: 60 * 1024 * 1024,
  minPoints: 2,
};
