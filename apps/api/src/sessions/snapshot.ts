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
  /** A free run: `route` is the path run so far; `moving` the phone's GPS distance and moving time. */
  free?: { moving?: { seconds: number; distanceMeters: number } };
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
  if (session.source === 'GPS') {
    const info = session.import;
    snapshot.free = info && info.timerSeconds !== undefined ? { moving: { seconds: info.timerSeconds, distanceMeters: info.distanceMeters } } : {};
    // The positions are already the route; the samples go out as (time, distance) like any run.
    snapshot.samples = session.samples.map((x) => ({ time: x.time, progressMeters: x.progressMeters }));
  }
  return snapshot;
}
