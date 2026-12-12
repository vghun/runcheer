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
}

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
}

export type StartedBy = 'AUTO_GPS' | 'MANUAL';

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
}

export interface StartSessionInput {
  raceName?: string;
  route: RouteData;
  checkpoints: CheckpointData[];
}

export interface SessionUpdateInput extends LiveState {
  samples: SampleData[];
}
