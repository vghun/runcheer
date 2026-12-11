import { DEFAULT_ROUTE_MATCHING_CONFIG, type RouteMatchingConfig } from '../route-matching/config';
import { matchFix, type GpsFix, type MatchResult, type MatchRoute, type MatchState } from '../route-matching/match-fix';
import { haversineMeters } from '../shared/haversine';
import { DEFAULT_RACE_START_CONFIG, type RaceStartConfig } from './config';

/**
 * What the watch remembers between fixes while the Runner is "Sẵn sàng" (armed) and the race is not live yet.
 * Plain data: safe to save on the phone and restore after the app is woken again.
 */
export interface StartWatchState {
  /** Time of the last usable fix at the start line since "Sẵn sàng". Becomes the start time (label: GPS). */
  lastAtLineTime?: number;
  /** Time of the last fix looked at (stale fixes are skipped). */
  lastFixTime?: number;
  /** Route matching since the last fix at the line, anchored at km 0. */
  match?: MatchState;
  /** Fixes from the last one at the line on: replayed into the live tracker once started, so nothing is lost. */
  buffered: GpsFix[];
  /** Set once: the watch never fires twice. */
  startedAt?: number;
}

export type StartWatchStatus =
  /** Not seen at the start line yet (or wandered off long ago). */
  | 'WAITING_FOR_START_ZONE'
  | 'AT_START_LINE'
  /** Moved off the line, but not far enough along the route, too early, or not sure where on the route. */
  | 'LEFT_START_LINE'
  | 'IGNORED_LOW_ACCURACY'
  | 'IGNORED_STALE'
  /** Too long after the scheduled time: auto start is given up; the Runner starts by hand. */
  | 'GAVE_UP'
  | 'STARTED';

export interface StartWatchOptions {
  /** Epoch ms of the race start time the Runner set. */
  scheduledStartAt: number;
  config?: Partial<RaceStartConfig>;
  matching?: Partial<RouteMatchingConfig>;
}

export interface StartWatchResult {
  state: StartWatchState;
  status: StartWatchStatus;
  /** What this fix looked like, for showing the Runner why the race has not started yet. */
  detail?: StartWatchDetail;
  /** Present on the one fix that starts the race. */
  started?: {
    /** Last time the Runner was seen at the start line, from the phone's GPS. Label: GPS. */
    startedAt: number;
    dataSource: 'GPS';
    /** Fixes from the start on, oldest first: feed them to the live tracker. */
    fixes: GpsFix[];
  };
}

export interface StartWatchDetail {
  time: number;
  /** Straight-line distance from the fix to the first route point (label: GPS). */
  distanceToStartMeters: number;
  accuracyMeters?: number;
  /** Progress along the route counted from the line, when matched. Label: ESTIMATED. */
  progressMeters?: number;
  confidence?: 'LOW' | 'MEDIUM' | 'HIGH';
  /** The fix is before the earliest time the race may start on its own. */
  tooEarly?: boolean;
}

export function createStartWatch(): StartWatchState {
  return { buffered: [] };
}

/** Matching state that pins the runner at km 0 (search window starts at the line, so a loop cannot jump to the finish). */
const atKmZero = (time: number): MatchState => ({ hasMatched: true, progressMeters: 0, progressTime: time });

/**
 * FR-063 auto start: feed every GPS fix while the Runner is "Sẵn sàng". The race starts on the one fix where:
 *  - the Runner was at the start line at or after the scheduled time minus a tolerance,
 *  - then went at least `departureMeters` along the route from there,
 *  - and the route match is not of low confidence (rule 5: nothing fires on a doubtful match).
 * "At the line" = within `startZoneMeters` of the first route point and matched at most `startLineMeters` along it
 * (standing behind the line counts too). Each fix at the line restarts matching from km 0: progress never goes back,
 * so a warm-up along the course before the gun would otherwise stick. Nothing is invented: with no fix at the line
 * near the start time, the race never starts on its own and the Runner starts it by hand.
 */
export function watchFix(route: MatchRoute, state: StartWatchState, fix: GpsFix, options: StartWatchOptions): StartWatchResult {
  const cfg: RaceStartConfig = { ...DEFAULT_RACE_START_CONFIG, ...options.config };
  const matching: RouteMatchingConfig = { ...DEFAULT_ROUTE_MATCHING_CONFIG, ...options.matching };

  if (state.startedAt !== undefined) return { state, status: 'STARTED' };
  if (state.lastFixTime !== undefined && fix.time <= state.lastFixTime) return { state, status: 'IGNORED_STALE' };
  if (fix.time > options.scheduledStartAt + cfg.autoStartGiveUpMs) {
    return { state: { ...state, lastFixTime: fix.time, buffered: [] }, status: 'GAVE_UP' };
  }
  const first = route[0];
  if (!first || route.length < 2) return { state: { ...state, lastFixTime: fix.time }, status: 'WAITING_FOR_START_ZONE' };
  const earliest = options.scheduledStartAt - cfg.earlyStartToleranceMs;
  const distanceToStart = haversineMeters(fix, first);
  const detail = (m?: MatchResult): StartWatchDetail => ({
    time: fix.time,
    distanceToStartMeters: distanceToStart,
    ...(fix.accuracyMeters !== undefined ? { accuracyMeters: fix.accuracyMeters } : {}),
    ...(m && m.status === 'ON_ROUTE' ? { progressMeters: m.progressMeters } : {}),
    ...(m?.confidence ? { confidence: m.confidence.level } : {}),
    ...(fix.time < earliest ? { tooEarly: true } : {}),
  });

  if (fix.accuracyMeters !== undefined && fix.accuracyMeters > matching.maxAccuracyMeters) {
    return { state: { ...state, lastFixTime: fix.time }, status: 'IGNORED_LOW_ACCURACY', detail: detail() };
  }

  if (distanceToStart <= cfg.startZoneMeters) {
    const fresh = matchFix(route, atKmZero(fix.time), fix, matching);
    const atLine = fresh.result.progressMeters <= cfg.startLineMeters;
    // At the line, or in the zone with no earlier visit to the line: (re)start from here.
    if (atLine || state.lastAtLineTime === undefined || !state.match) {
      return {
        state: { lastAtLineTime: fix.time, lastFixTime: fix.time, match: fresh.state, buffered: [fix] },
        status: 'AT_START_LINE',
        detail: detail(fresh.result),
      };
    }
    // In the zone but past the line: the Runner is moving off, keep matching from the line.
  } else if (state.lastAtLineTime === undefined || !state.match) {
    return { state: { ...state, lastFixTime: fix.time }, status: 'WAITING_FOR_START_ZONE', detail: detail() };
  }

  const lastAtLine = state.lastAtLineTime;
  const buffered = [...state.buffered, fix];
  if (buffered.length > cfg.maxBufferedFixes) {
    // Away from the line for hours without starting: forget it; the next visit to the line counts again.
    return { state: { lastFixTime: fix.time, buffered: [] }, status: 'WAITING_FOR_START_ZONE', detail: detail() };
  }

  const { state: match, result } = matchFix(route, state.match, fix, matching);
  const next: StartWatchState = { ...state, lastFixTime: fix.time, match, buffered };

  const leftLateEnough = lastAtLine >= earliest;
  const farEnough = result.status === 'ON_ROUTE' && result.progressMeters >= cfg.departureMeters;
  const sure = result.confidence !== undefined && result.confidence.level !== 'LOW';
  if (leftLateEnough && farEnough && sure) {
    return {
      state: { ...next, startedAt: lastAtLine, buffered: [] },
      status: 'STARTED',
      detail: detail(result),
      started: { startedAt: lastAtLine, dataSource: 'GPS', fixes: buffered },
    };
  }
  // tooEarly here means: the last visit to the line was before the earliest auto-start time.
  return { state: next, status: 'LEFT_START_LINE', detail: { ...detail(result), ...(leftLateEnough ? {} : { tooEarly: true }) } };
}

/** Whether "Sẵn sàng" can be pressed now (the button is shown from this time on). */
export function canArm(nowMs: number, scheduledStartAt: number, config: Partial<RaceStartConfig> = {}): boolean {
  const cfg = { ...DEFAULT_RACE_START_CONFIG, ...config };
  return nowMs >= scheduledStartAt - cfg.armWindowBeforeMs && nowMs <= scheduledStartAt + cfg.autoStartGiveUpMs;
}

/** Whether to remind the Runner to start by hand: armed, past the scheduled time by `manualReminderAfterMs`, not started. */
export function needsManualStartReminder(nowMs: number, scheduledStartAt: number, state: StartWatchState, config: Partial<RaceStartConfig> = {}): boolean {
  const cfg = { ...DEFAULT_RACE_START_CONFIG, ...config };
  return state.startedAt === undefined && nowMs >= scheduledStartAt + cfg.manualReminderAfterMs && nowMs <= scheduledStartAt + cfg.autoStartGiveUpMs;
}
