import AsyncStorage from '@react-native-async-storage/async-storage';
import { analyzeRoute, canArm, computeRouteStats, type AnalyzedRoute, type ImportedRoute, type RouteStats } from '@runcheer/geo-core';
import { getRace, listRaces, type RaceDetail, type RaceSummary } from './api';
import { armedRunState } from './engine/run-engine';
import type { RunInfo } from './engine/types';
import { scheduleReadyReminder } from './notifications';
import { readServerUrl, saveNewRun } from './storage';

const CACHE_PREFIX = 'runcheer.race.';
const LIST_KEY = 'runcheer.races';

export interface RaceList {
  races: RaceSummary[];
  /** True when the server could not be reached: the list is the copy saved on the phone. */
  offline: boolean;
}

/**
 * Upcoming races, and a copy of each on the phone (route + checkpoints), so "Sẵn sàng" works at the start line
 * without a network (CLAUDE.md rule 6). Also (re)schedules the reminder to press "Sẵn sàng".
 */
export async function loadRaces(): Promise<RaceList> {
  try {
    const { races } = await listRaces();
    await AsyncStorage.setItem(LIST_KEY, JSON.stringify(races));
    for (const r of races.filter((x) => x.status === 'DRAFT' || x.status === 'SHARED')) {
      try {
        const { race } = await getRace(r.id);
        await AsyncStorage.setItem(CACHE_PREFIX + r.id, JSON.stringify(race));
        await scheduleReadyReminder(race).catch(() => undefined);
      } catch {
        /* keep the earlier copy */
      }
    }
    return { races, offline: false };
  } catch (e) {
    const raw = await AsyncStorage.getItem(LIST_KEY);
    if (raw) return { races: JSON.parse(raw) as RaceSummary[], offline: true };
    throw e;
  }
}

/** The copy saved on the phone, refreshed from the server when it can be reached. */
export async function raceDetail(id: string): Promise<RaceDetail | undefined> {
  try {
    const { race } = await getRace(id);
    await AsyncStorage.setItem(CACHE_PREFIX + id, JSON.stringify(race));
    return race;
  } catch {
    const raw = await AsyncStorage.getItem(CACHE_PREFIX + id);
    return raw ? (JSON.parse(raw) as RaceDetail) : undefined;
  }
}

export const readyOpensAt = (race: Pick<RaceSummary, 'scheduledStartAt'>) => race.scheduledStartAt - 2 * 3_600_000;
export const canPressReady = (race: Pick<RaceSummary, 'scheduledStartAt'>, now = Date.now()) => canArm(now, race.scheduledStartAt);

/** RFC 4122 version 4 id for the run, chosen on the phone (the server accepts it once, so a resend is safe). */
export const newRunId = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r & 3) | 8).toString(16);
  });

/** The race route with distances along it and its figures (label ROUTE), all from geo-core. */
export function analyzeRaceRoute(race: RaceDetail): { analyzed: AnalyzedRoute; stats: RouteStats } {
  const withEle = race.route.points.filter((p) => p.ele !== undefined).length;
  const imported: ImportedRoute = {
    kind: 'TRACK',
    points: race.route.points.map((p) => ({ lat: p.lat, lon: p.lon, ...(p.ele !== undefined ? { ele: p.ele } : {}) })),
    elevation: { status: withEle === 0 ? 'NONE' : withEle === race.route.points.length ? 'FULL' : 'PARTIAL', pointsWithElevation: withEle },
    segmentCount: 1,
    dataSource: 'ROUTE',
    ...(race.route.name ? { name: race.route.name } : {}),
  };
  const analyzed = analyzeRoute(imported);
  const stats = computeRouteStats({ route: analyzed, source: race.route.elevationSource, ...(race.route.elevationProvider ? { provider: race.route.elevationProvider } : {}) });
  return { analyzed, stats };
}

/** "Sẵn sàng": save the race as an armed run on the phone. The caller then starts GPS. */
export async function armRace(race: RaceDetail, now = Date.now()): Promise<RunInfo> {
  const { analyzed } = analyzeRaceRoute(race);
  const info: RunInfo = {
    sessionId: newRunId(),
    serverUrl: await readServerUrl(),
    raceName: race.name,
    startedAt: now,
    race: { id: race.id, scheduledStartAt: race.scheduledStartAt },
    route: {
      ...(race.route.name ? { name: race.route.name } : {}),
      points: analyzed.points.map((p) => ({ lat: p.lat, lon: p.lon, distanceMeters: p.distanceMeters, ...(p.ele !== undefined ? { ele: p.ele } : {}) })),
      totalDistanceMeters: analyzed.totalDistanceMeters,
    },
    checkpoints: race.checkpoints,
  };
  await saveNewRun(info, armedRunState());
  return info;
}
