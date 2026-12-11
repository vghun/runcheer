import type { CheckpointData, LiveState, RouteData, SampleData, SessionRecord } from './types.js';

/** What `GET /spectator/:token` returns. Same shape as geo-core's `SpectatorSnapshot`, which the web page reads. */
export interface SpectatorSnapshotData extends LiveState {
  runnerName: string;
  raceName?: string;
  /** SCHEDULED: a race not started yet (FR-063): route and scheduled time only, no progress. */
  status: 'SCHEDULED' | 'LIVE' | 'ENDED';
  scheduledStartAt?: number;
  /** Absent while SCHEDULED: never filled in from the scheduled time. */
  startedAt?: number;
  /** Where the start time comes from: the phone's GPS (auto start) or the Runner's tap. */
  startSource?: 'GPS' | 'MANUAL';
  endedAt?: number;
  asOf: number;
  route: RouteData;
  checkpoints: CheckpointData[];
  samples: SampleData[];
}

/**
 * Only fields a spectator may see. No account id, no email, no share-link data.
 * `asOf` is the time the phone last sent data (not "now"), so the page can tell when data has gone stale.
 */
export function buildSnapshot(session: SessionRecord, runnerName: string, scheduledStartAt?: number): SpectatorSnapshotData {
  const snapshot: SpectatorSnapshotData = {
    runnerName,
    status: session.endedAt === undefined ? 'LIVE' : 'ENDED',
    startedAt: session.startedAt,
    asOf: session.lastUpdateAt,
    route: session.route,
    checkpoints: session.checkpoints,
    samples: session.samples,
  };
  if (session.raceName) snapshot.raceName = session.raceName;
  if (scheduledStartAt !== undefined) snapshot.scheduledStartAt = scheduledStartAt;
  if (session.startedBy) snapshot.startSource = session.startedBy === 'AUTO_GPS' ? 'GPS' : 'MANUAL';
  if (session.endedAt !== undefined) snapshot.endedAt = session.endedAt;
  if (session.match) snapshot.match = session.match;
  if (session.lastFix) snapshot.lastFix = session.lastFix;
  if (session.gpsLostSinceMs !== undefined) snapshot.gpsLostSinceMs = session.gpsLostSinceMs;
  return snapshot;
}
