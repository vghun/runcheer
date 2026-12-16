import { classifyCheckpoints, type Checkpoint, type CheckpointView } from '../checkpoints';
import type { ElevationSource } from '../elevation/provider';
import { averagePace, currentPace, DEFAULT_PACE_CONFIG, kmSplits, type KmSplit, type Pace, type PaceConfig, type ProgressSample, type SplitConfig } from '../pace';
import { describeRouteProgress, routeProgress, type RouteProgress } from '../progress/route-progress';
import type { ConfidenceLevel, MatchStatus } from '../route-matching/match-fix';
import type { AnalyzedRoute } from '../route-metrics/analyze-route';
import { pointAtDistance } from '../route-metrics/pick-point';
import type { RouteStats } from '../route-metrics/route-stats';
import { analyzeStoredRoute } from '../session-route/stored-route';
import type { LatLon } from '../shared/haversine';
import { segmentTerrain, type TerrainAnalysis } from '../terrain/segment-terrain';
import { describeUpcomingTerrain, upcomingTerrain, type UpcomingTerrain } from '../terrain/upcoming-terrain';

/**
 * Everything a spectator's page needs, as plain data (JSON). The server sends this; the page builds the view
 * from it with the same geo-core code the Runner's app uses, so every number is the same everywhere.
 */
export interface SpectatorSnapshot {
  runnerName: string;
  raceName?: string;
  /** SCHEDULED: a race that has not started yet (FR-063): route and scheduled time only, no progress. */
  status: 'SCHEDULED' | 'LIVE' | 'ENDED';
  /** Epoch ms the Runner set for the race start. */
  scheduledStartAt?: number;
  /** Epoch ms the run really started. Absent while SCHEDULED: never filled in from the scheduled time. */
  startedAt?: number;
  /** Where the start time comes from: the phone's GPS (auto start, FR-063) or the Runner's tap. */
  startSource?: 'GPS' | 'MANUAL';
  endedAt?: number;
  /** When this snapshot was made (epoch ms). */
  asOf: number;
  route: {
    name?: string;
    points: Array<{ lat: number; lon: number; ele?: number }>;
    elevationSource: ElevationSource;
    /** DEM provider name when the source is DEM. */
    elevationProvider?: string;
  };
  checkpoints: Checkpoint[];
  /** Matched progress over time, oldest first. Empty before the first match. */
  samples: ProgressSample[];
  /** Latest match details (FR-046). */
  match?: { confidence?: { value: number; level: ConfidenceLevel }; status: MatchStatus };
  /** Latest raw GPS reading. Label: GPS. */
  lastFix?: { lat: number; lon: number; time: number };
  /** Set while GPS is lost. */
  gpsLostSinceMs?: number;
  /**
   * A free run ("Chạy ngay"): no planned route. `route` is then the path run so far (GPS points) and the samples are
   * the GPS distance. `moving` is the phone's moving time (pauses left out) and distance. Label GPS.
   */
  free?: { moving?: { seconds: number; distanceMeters: number } };
}

export interface SpectatorView {
  runnerName: string;
  raceName?: string;
  status: 'SCHEDULED' | 'LIVE' | 'ENDED';
  scheduledStartAt?: number;
  startedAt?: number;
  startSource?: 'GPS' | 'MANUAL';
  route: AnalyzedRoute;
  stats: RouteStats;
  terrain: TerrainAnalysis;
  progress: RouteProgress;
  /** Vietnamese lines for the progress card (estimates say so). */
  progressText: ReturnType<typeof describeRouteProgress>;
  /** Pace over the last minute and since the start. Estimates. */
  pace: { current?: Pace; average?: Pace };
  /** Pace for each km run so far (ESTIMATED). Empty before the start; a km with a gap in the data says so. */
  splits: KmSplit[];
  /** The terrain right ahead, with the sentence to show. Absent before the first match or without terrain data. */
  upcomingTerrain?: { upcoming: UpcomingTerrain; headline: string; distance: string };
  checkpoints: CheckpointView[];
  /** Two different markers: the raw GPS reading (GPS) and the position matched onto the route (ESTIMATED). */
  positions: { rawGps?: LatLon & { time: number }; matched?: LatLon };
  /** Seconds since the latest progress sample, when there is one. */
  dataAgeSeconds?: number;
  /** Live session whose data has stopped coming. */
  stale: boolean;
  /** A free run: no route, so no "còn lại", terrain or checkpoints. Distance and time from the phone's GPS (label GPS). */
  free?: { distanceMeters: number; movingSeconds?: number };
}

export interface SpectatorViewConfig {
  pace: Partial<PaceConfig>;
  splits: Partial<SplitConfig>;
}

/** FR-052: turn a snapshot into what the spectator's page shows. Pure. */
export function buildSpectatorView(snapshot: SpectatorSnapshot, config: Partial<SpectatorViewConfig> = {}): SpectatorView {
  const { route, stats } = analyzeStoredRoute(snapshot.route);
  const terrain = segmentTerrain(stats);

  const lastSample = snapshot.samples[snapshot.samples.length - 1];
  const hasMatched = lastSample !== undefined;
  const progressMeters = lastSample?.progressMeters ?? 0;
  const progress = routeProgress({
    totalDistanceMeters: route.totalDistanceMeters,
    match: { progressMeters, hasMatched, ...(snapshot.match?.confidence ? { confidence: snapshot.match.confidence } : {}) },
    ...(snapshot.gpsLostSinceMs !== undefined ? { signal: { gpsLost: true, lostSinceMs: snapshot.gpsLostSinceMs } } : {}),
    terrain,
    checkpoints: snapshot.checkpoints,
  });

  const view: SpectatorView = {
    runnerName: snapshot.runnerName,
    status: snapshot.status,
    route,
    stats,
    terrain,
    progress,
    progressText: describeRouteProgress(progress),
    pace: {},
    splits: [],
    checkpoints: classifyCheckpoints(snapshot.checkpoints, hasMatched ? progressMeters : undefined),
    positions: {},
    stale: false,
  };
  if (snapshot.raceName) view.raceName = snapshot.raceName;
  if (snapshot.scheduledStartAt !== undefined) view.scheduledStartAt = snapshot.scheduledStartAt;
  if (snapshot.startedAt !== undefined) view.startedAt = snapshot.startedAt;
  if (snapshot.startSource) view.startSource = snapshot.startSource;

  if (snapshot.status === 'LIVE') {
    const cur = currentPace(snapshot.samples, snapshot.asOf, config.pace);
    if (cur) view.pace.current = cur;
  }
  if (snapshot.startedAt !== undefined) {
    const avg = averagePace(snapshot.samples, snapshot.startedAt, config.pace);
    if (avg) view.pace.average = avg;
    if (snapshot.status !== 'SCHEDULED') view.splits = kmSplits(snapshot.samples, snapshot.startedAt, config.splits);
  }

  if (hasMatched) {
    const up = upcomingTerrain(terrain, progressMeters);
    if (up.status === 'AVAILABLE' && up.next) view.upcomingTerrain = { upcoming: up.next, ...describeUpcomingTerrain(up.next) };
    const matched = pointAtDistance(route.points, progressMeters);
    if (matched) view.positions.matched = matched;
  }
  if (snapshot.lastFix) view.positions.rawGps = { lat: snapshot.lastFix.lat, lon: snapshot.lastFix.lon, time: snapshot.lastFix.time };

  if (snapshot.free) {
    view.free = {
      distanceMeters: snapshot.free.moving?.distanceMeters ?? progressMeters,
      ...(snapshot.free.moving ? { movingSeconds: snapshot.free.moving.seconds } : {}),
    };
    // The path is the run itself: the Runner is where the GPS says, not on a planned route.
    delete view.upcomingTerrain;
    delete view.positions.matched;
    view.checkpoints = [];
  }

  if (lastSample) {
    view.dataAgeSeconds = Math.max(0, (snapshot.asOf - lastSample.time) / 1000);
    view.stale = snapshot.status === 'LIVE' && view.dataAgeSeconds > (config.pace?.staleAfterSeconds ?? DEFAULT_PACE_CONFIG.staleAfterSeconds);
  }
  return view;
}
