import AsyncStorage from '@react-native-async-storage/async-storage';
import { analyzeStoredRoute, canArm, type AnalyzedRoute, type RouteStats } from '@runcheer/geo-core';
import { getRace, listRaceMessages, listRaces, type RaceDetail, type RaceSummary } from './api';
import { toScheduled } from './engine/messages';
import { armedRunState } from './engine/run-engine';
import type { RemoteMessage, RunInfo } from './engine/types';
import { scheduleReadyReminder } from './notifications';
import { fileVoiceCache } from './voices';
import { readServerUrl, saveNewRun } from './storage';

const CACHE_PREFIX = 'runcheer.race.';
const LIST_KEY = 'runcheer.races';
const MESSAGES_PREFIX = 'runcheer.raceMessages.';

/** The race's scheduled messages as last downloaded, hidden ones included (the Runner reviews them). */
export interface RaceMessages {
  messages: RemoteMessage[];
  /** Epoch ms of the download. */
  at: number;
}

/** Downloads the race's messages and keeps a copy on the phone. Falls back to the copy when offline. */
export async function raceMessages(raceId: string): Promise<RaceMessages & { offline: boolean }> {
  try {
    const { messages } = await listRaceMessages(raceId);
    const saved: RaceMessages = { messages, at: Date.now() };
    await AsyncStorage.setItem(MESSAGES_PREFIX + raceId, JSON.stringify(saved));
    // Recordings too, while the signed addresses still work (FR-064: everything on the phone before the start).
    await fileVoiceCache.ensure(messages).catch(() => undefined);
    return { ...saved, offline: false };
  } catch (e) {
    const raw = await AsyncStorage.getItem(MESSAGES_PREFIX + raceId);
    if (raw) return { ...(JSON.parse(raw) as RaceMessages), offline: true };
    throw e;
  }
}

async function cachedRaceMessages(raceId: string): Promise<RaceMessages | undefined> {
  const raw = await AsyncStorage.getItem(MESSAGES_PREFIX + raceId);
  return raw ? (JSON.parse(raw) as RaceMessages) : undefined;
}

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
        await raceMessages(r.id).catch(() => undefined); // so "Sẵn sàng" has them even with no network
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

/** The copy saved on the phone only (no network): for figures on lists. */
export async function cachedRaceDetail(id: string): Promise<RaceDetail | undefined> {
  const raw = await AsyncStorage.getItem(CACHE_PREFIX + id);
  return raw ? (JSON.parse(raw) as RaceDetail) : undefined;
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
  const { route, stats } = analyzeStoredRoute(race.route);
  return { analyzed: route, stats };
}

/**
 * "Sẵn sàng": save the race as an armed run on the phone, with the spectators' messages (FR-064: downloaded before
 * the start; the copy from the last download if there is no network). The caller then starts GPS.
 */
export async function armRace(race: RaceDetail, now = Date.now()): Promise<RunInfo> {
  const downloaded = await raceMessages(race.id).catch(() => cachedRaceMessages(race.id));
  const voices = downloaded ? await fileVoiceCache.ensure(downloaded.messages).catch(() => undefined) : undefined;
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
  await saveNewRun(
    info,
    armedRunState({
      scheduled: downloaded ? toScheduled(downloaded.messages) : [],
      ...(downloaded ? { syncedAt: downloaded.at } : { syncProblem: 'Chưa tải được lời nhắn. Cần mạng trước giờ xuất phát.' }),
      ...(voices ? { voices } : {}),
      delivered: {},
      feed: [],
    }),
  );
  return info;
}
