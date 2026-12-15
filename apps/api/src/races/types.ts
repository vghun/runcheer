import type { CheckpointData, RouteData, StartedBy } from '../sessions/types.js';

/** A real race ("Giải chạy") or a training run the Runner lets people watch. Null: an old race, not asked yet. */
export type RaceKind = 'EVENT' | 'TRAINING';
/** The distance the Runner registered for (a race only). OTHER comes with `eventMeters`. */
export type EventDistance = '5K' | '10K' | 'HALF' | 'FULL' | 'OTHER';

/** What the Runner says about the race (owner's decision 14/12/2026). */
export interface RaceKindInfo {
  kind?: RaceKind;
  eventDistance?: EventDistance;
  eventMeters?: number;
  /** Bib number, as printed (letters allowed). */
  bib?: string;
}

/** FR-063: a run planned ahead. The phone downloads it before race day and starts it there (by hand or from GPS). */
export interface RaceRecord extends RaceKindInfo {
  id: string;
  runnerId: string;
  name: string;
  /** Epoch ms the Runner set for the start. */
  scheduledStartAt: number;
  route: RouteData;
  checkpoints: CheckpointData[];
  createdAt: number;
  updatedAt: number;
}

/**
 * SRS states. DRAFT/SHARED: not started (SHARED once a live link exists). LIVE/FINISHED: from the run it became.
 * ARCHIVED (FR-067) comes with the messages (P3).
 */
export type RaceStatus = 'DRAFT' | 'SHARED' | 'LIVE' | 'FINISHED';

/** What a list shows: no route. */
export interface RaceSummary extends RaceKindInfo {
  id: string;
  name: string;
  scheduledStartAt: number;
  status: RaceStatus;
  /** The run it became, once started. */
  sessionId?: string;
  startedAt?: number;
  startedBy?: StartedBy;
  createdAt: number;
}

/** What the phone downloads before race day: everything needed to run it offline. */
export interface RaceDetail extends RaceSummary {
  route: RouteData;
  checkpoints: CheckpointData[];
}

export interface RaceRepository {
  insert(record: RaceRecord): Promise<void>;
  update(record: RaceRecord): Promise<void>;
  findById(id: string): Promise<RaceRecord | undefined>;
  /** Soonest first. */
  listByRunner(runnerId: string): Promise<RaceRecord[]>;
  delete(id: string): Promise<void>;
  deleteByRunner(runnerId: string): Promise<void>;
}

export interface RacesConfig {
  /** A start time sent by the phone may be a little ahead of the server clock. */
  clockSkewMs: number;
  /** A start sent later (phone was offline) may be at most this old. Proposed: 24 h. */
  maxStartDelayMs: number;
  /** Scheduled start: not more than this far in the past when created or changed. Proposed: 24 h. */
  maxScheduledInPastMs: number;
  /** Scheduled start: not more than this far ahead. Proposed: 2 years. */
  maxScheduledAheadMs: number;
}
