export type ElevationSourceName = 'GPX' | 'DEM' | 'NONE';
export type CheckpointTypeName = 'START' | 'FINISH' | 'WATER_STATION' | 'AID_STATION' | 'MEDICAL' | 'CHECKPOINT' | 'CUSTOM';
export type MatchStatusName = 'ON_ROUTE' | 'DEVIATING' | 'OFF_ROUTE' | 'IGNORED_LOW_ACCURACY' | 'IGNORED_STALE' | 'NO_ROUTE';

export interface RouteData {
  name?: string;
  points: Array<{ lat: number; lon: number; ele?: number }>;
  elevationSource: ElevationSourceName;
  elevationProvider?: string;
}

/** The same shape as geo-core's Checkpoint; the server stores it and does no route math. */
export interface CheckpointData {
  id: string;
  name: string;
  type: CheckpointTypeName;
  distanceMeters: number;
  lat: number;
  lon: number;
  elevationMeters?: number;
  elevationSource?: 'GPX' | 'DEM';
  description?: string;
  services?: string[];
  notes?: string;
  confirmed?: boolean;
  confirmedAt?: number;
  dataSource: 'ROUTE';
}

export interface SampleData {
  time: number;
  progressMeters: number;
  /** Free runs only: the GPS point the sample was taken at (the path run). Label GPS. */
  lat?: number;
  lon?: number;
}

/** Heart rate / cadence of an imported run at one moment. Health data: only the owner ever gets it. */
export interface MetricData {
  time: number;
  heartRate?: number;
  /** Steps per minute. */
  cadence?: number;
}

/**
 * Where a run measured by positions came from: a watch file (label FILE), or the phone's own GPS in a free run
 * (`source` PHONE, `format` LIVE, label GPS). Either way the numbers are measured, not estimated along a route.
 */
export interface ImportInfo {
  source: 'GARMIN' | 'STRAVA' | 'OTHER' | 'PHONE';
  format: 'TCX' | 'FIT' | 'GPX' | 'LIVE';
  device?: string;
  /** Watch running time (pauses left out), when the file had it. Free runs: the phone's moving time. */
  timerSeconds?: number;
  /** The watch's total distance (or summed from positions when `distanceFromPositions`). */
  distanceMeters: number;
  distanceFromPositions: boolean;
  /** Watch distance at each route point (same order), so km marks sit where the watch counted them. */
  routeDistances: number[];
}

/** APP: along a route, recorded by the phone. FILE: from a watch file. GPS: a free run ("Chạy ngay"), no route. */
export type SessionSource = 'APP' | 'FILE' | 'GPS';

export interface LiveState {
  match?: { confidence?: { value: number; level: 'HIGH' | 'MEDIUM' | 'LOW' }; status: MatchStatusName };
  lastFix?: { lat: number; lon: number; time: number };
  gpsLostSinceMs?: number;
}

export interface SessionRecord extends LiveState {
  id: string;
  runnerId: string;
  raceName?: string;
  route: RouteData;
  checkpoints: CheckpointData[];
  startedAt: number;
  endedAt?: number;
  /** The race this run came from (FR-063), when it did. */
  raceId?: string;
  /** How the run started: on its own from GPS ("Sẵn sàng"), or by the Runner's tap. Absent for runs started before races existed. */
  startedBy?: StartedBy;
  samples: SampleData[];
  /** Last time the Runner's app sent data (epoch ms). */
  lastUpdateAt: number;
  /** APP (recorded live by the phone) unless it was added afterwards from a watch file. */
  source?: SessionSource;
  import?: ImportInfo;
  /** Imported runs only; never sent to spectators or coaches. */
  metrics?: MetricData[];
}

export type StartedBy = 'AUTO_GPS' | 'MANUAL' | 'IMPORT';

/** Set by the races module when a race becomes a run: the phone chose the id and the start time (it may have been offline). */
export interface StartOptions {
  id: string;
  startedAt: number;
  raceId: string;
  startedBy: StartedBy;
}

export interface SessionRepository {
  insert(record: SessionRecord): Promise<void>;
  /** Saves everything except `samples`. Samples only grow, through `appendSamples`. */
  update(record: SessionRecord): Promise<void>;
  appendSamples(sessionId: string, samples: SampleData[]): Promise<void>;
  /** A run's numbers replaced by a watch file's: every field, the samples and the metrics, at once. */
  replaceRun(record: SessionRecord): Promise<void>;
  /** The full record, with samples. */
  findById(id: string): Promise<SessionRecord | undefined>;
  /** Oldest first. `samples` may be left empty: use `findById` when they are needed. */
  listByRunner(runnerId: string): Promise<SessionRecord[]>;
  /** Deletes the run with its samples and checkpoint confirmations. */
  delete(id: string): Promise<void>;
  deleteByRunner(runnerId: string): Promise<void>;
}

export interface SessionsConfig {
  /** Proposed limits, not in the SRS: they only protect the server from oversized uploads. */
  maxRoutePoints: number;
  maxCheckpoints: number;
  maxSamplesPerUpdate: number;
  maxSamplesStored: number;
  /** Imported runs: at most this many points (the phone or browser thins the file first). Proposed. */
  maxImportPoints: number;
  /** Imported runs longer than this are refused as a broken file. Proposed. */
  maxImportMeters: number;
  /** Two runs starting this close together are the same run (no double import). Proposed. */
  duplicateWindowMs: number;
}

export interface ImportRunInput {
  name?: string;
  route: RouteData;
  samples: SampleData[];
  metrics: MetricData[];
  startedAt: number;
  info: ImportInfo;
}

export interface StartSessionInput {
  raceName?: string;
  route: RouteData;
  checkpoints: CheckpointData[];
}

export interface SessionUpdateInput extends LiveState {
  samples: SampleData[];
  /** Free runs: the phone's GPS distance and moving time so far. */
  moving?: { seconds: number; distanceMeters: number };
}

/** `POST /sessions/free`: the phone chose the id and the start time (it may have started offline). */
export interface FreeStartInput {
  id: string;
  startedAt: number;
  name?: string;
}
