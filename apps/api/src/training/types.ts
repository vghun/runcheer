/** Training calendar (owner request 13/12/2026). Same shape as geo-core `calendar/workouts` on web and app. */
export type WorkoutType = 'EASY' | 'TEMPO' | 'LONG' | 'INTERVAL';
export type WorkoutStatus = 'PLANNED' | 'DONE' | 'SKIPPED';

export interface IntervalSet {
  reps: number;
  repMeters: number;
  repPaceSecondsPerKm: number;
  restSeconds: number;
}

export interface WorkoutRecord {
  id: string;
  runnerId: string;
  /** YYYY-MM-DD, the Runner's calendar day. */
  date: string;
  type: WorkoutType;
  distanceMeters?: number;
  durationSeconds?: number;
  targetPaceSecondsPerKm?: number;
  notes?: string;
  status: WorkoutStatus;
  intervals?: IntervalSet;
  createdAt: number;
  updatedAt: number;
}

/** What the API returns: the record without the owner. */
export type Workout = Omit<WorkoutRecord, 'runnerId'>;

export interface TrainingRepository {
  insert(record: WorkoutRecord): Promise<void>;
  update(record: WorkoutRecord): Promise<void>;
  findById(id: string): Promise<WorkoutRecord | undefined>;
  /** Days from..to inclusive, by date then creation. */
  listByRunner(runnerId: string, from: string, to: string): Promise<WorkoutRecord[]>;
  countByRunner(runnerId: string): Promise<number>;
  delete(id: string): Promise<void>;
  deleteByRunner(runnerId: string): Promise<void>;
}

/** Limits. All proposed, not approved by the owner. */
export interface TrainingConfig {
  maxDistanceMeters: number;
  maxDurationSeconds: number;
  /** Pace range accepted, seconds per km. */
  minPaceSecondsPerKm: number;
  maxPaceSecondsPerKm: number;
  maxNotesLength: number;
  maxReps: number;
  maxRepMeters: number;
  maxRestSeconds: number;
  /** Widest range one list call may ask for (a month grid is 42 days). */
  maxRangeDays: number;
  maxWorkoutsPerRunner: number;
}
