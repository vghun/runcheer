import type { Checkpoint, StartWatchDetail, StartWatchState, StartWatchStatus, TrackerState, UpdatePayload } from '@runcheer/geo-core';

/** What never changes during a run. Saved once when the run starts. */
export interface RunInfo {
  sessionId: string;
  /** Address of the API this run was started on, kept so a run continues even if the setting changes later. */
  serverUrl: string;
  raceName?: string;
  /** For a free run: when it started. For a race: see `RunState.startedAt` (unknown until it starts). */
  startedAt: number;
  /** Set for a race (FR-063): the run starts by hand or on its own from GPS ("Sẵn sàng"). */
  race?: { id: string; scheduledStartAt: number };
  route: {
    name?: string;
    /** Points with cumulative distance (geo-core `AnalyzedRoute.points`), what route matching needs. */
    points: Array<{ lat: number; lon: number; distanceMeters: number; ele?: number }>;
    totalDistanceMeters: number;
  };
  checkpoints: Checkpoint[];
}

/** A checkpoint confirmation (or undo) waiting for the server. `at` is when the Runner tapped (epoch ms). */
export interface CheckpointOp {
  checkpointId: string;
  action: 'CONFIRM' | 'CLEAR';
  at: number;
}

export type UploadProblemKind = 'OFFLINE' | 'UNAUTHORIZED' | 'SESSION_CLOSED' | 'REJECTED';

export interface UploadProblem {
  kind: UploadProblemKind;
  /** Vietnamese, for the Runner. */
  message: string;
  /** Epoch ms. */
  at: number;
}

export type StartedBy = 'AUTO_GPS' | 'MANUAL';

/** A race start not yet accepted by the server. Sent before anything else; the phone chose the id and the time. */
export interface StartOp {
  startedAt: number;
  startedBy: StartedBy;
}

/** What changes during a run: plain data, saved after every batch of fixes so nothing is lost if the app is killed. */
export interface RunState {
  /**
   * ARMED: "Sẵn sàng" was pressed, GPS runs, the race has not started (fixes go to the start watch, nothing is sent).
   * Absent means LIVE (and for runs saved before races existed).
   */
  phase?: 'ARMED' | 'LIVE';
  startWatch?: StartWatchState;
  /** The last fix the start watch looked at, shown on the waiting screen so the Runner sees why it has not started. */
  startCheck?: { status: StartWatchStatus; detail?: StartWatchDetail };
  /** When the race started (GPS or the Runner's tap). Free runs use `RunInfo.startedAt`. */
  startedAt?: number;
  startedBy?: StartedBy;
  /** The race start waiting for the server. While set, progress is matched and queued but not sent. */
  startOp?: StartOp;
  /** Local reminders already shown, so each shows once (rule 5: once per session). */
  reminded?: { manualStart?: boolean };
  tracker: TrackerState;
  lastUploadAt?: number;
  /** Why the last upload failed. Cleared by the next success. */
  problem?: UploadProblem;
  /** Samples the server refused (they are dropped, never retried forever). Shown, not hidden. */
  rejectedSamples: number;
  /** Checkpoints the Runner confirmed, id -> when (CONFIRMED). What the screen shows, even before the server has it. */
  confirmed?: Record<string, number>;
  /** Confirmations and undos not yet accepted by the server, oldest first. Sent before progress samples. */
  checkpointOps?: CheckpointOp[];
  /** The Runner pressed "kết thúc": no more fixes are processed. */
  stoppedAt?: number;
  /** The server confirmed the end of the session. */
  ended: boolean;
  /** The server says the session is over or gone: uploads stop. */
  serverClosed: boolean;
}

export function initialRunState(tracker: TrackerState): RunState {
  return { tracker, rejectedSamples: 0, ended: false, serverClosed: false };
}

export interface RunStore {
  loadInfo(): Promise<RunInfo | undefined>;
  loadState(): Promise<RunState | undefined>;
  saveState(state: RunState): Promise<void>;
}

export type UploadOutcome =
  | { kind: 'OK' }
  /** No network, timeout or a server error: try again later with the same data. */
  | { kind: 'OFFLINE'; message?: string }
  | { kind: 'UNAUTHORIZED' }
  /** 404 / 409: the session is gone or already ended. */
  | { kind: 'SESSION_CLOSED' }
  /** 400: the server will never accept this data. */
  | { kind: 'REJECTED'; message: string };

export interface Uploader {
  sendUpdate(info: Pick<RunInfo, 'sessionId' | 'serverUrl'>, payload: UpdatePayload): Promise<UploadOutcome>;
  /** `confirmed=false` undoes a confirmation. `at` is when the Runner tapped, so a late upload keeps the real time. */
  confirmCheckpoint(info: Pick<RunInfo, 'sessionId' | 'serverUrl'>, checkpointId: string, confirmed: boolean, at: number): Promise<UploadOutcome>;
  endSession(info: Pick<RunInfo, 'sessionId' | 'serverUrl'>): Promise<UploadOutcome>;
  /** FR-063: the race becomes this run (`info.sessionId`). Sending it again is safe. */
  startRace(info: Pick<RunInfo, 'sessionId' | 'serverUrl'> & { raceId: string }, op: StartOp): Promise<UploadOutcome>;
}

/** Local notifications (shown on an Apple Watch too while the iPhone is locked). */
export interface Notifier {
  raceStarted(startedAt: number, raceName: string | undefined): Promise<void>;
  manualStartReminder(raceName: string | undefined): Promise<void>;
}

export interface EngineDeps {
  store: RunStore;
  uploader: Uploader;
  notifier?: Notifier;
}
