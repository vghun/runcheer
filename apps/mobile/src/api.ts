import type { Checkpoint, UpdatePayload } from '@runcheer/geo-core';
import type { FetchOutcome, RemoteMessage, RunInfo, StartOp, UploadOutcome, Uploader } from './engine/types';
import { readServerUrl, readToken } from './storage';

const TIMEOUT_MS = 15_000;
/** Sign-in and sign-up wait longer: the free Render server sleeps and takes 30–50 s to wake up. */
const WAKE_TIMEOUT_MS = 70_000;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

async function request(url: string, init: { method: string; token?: string | undefined; json?: unknown; timeoutMs?: number }): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? TIMEOUT_MS);
  try {
    return await fetch(url, {
      method: init.method,
      headers: {
        ...(init.json !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
      },
      ...(init.json !== undefined ? { body: JSON.stringify(init.json) } : {}),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function errorOf(res: Response): Promise<ApiError> {
  try {
    const data = (await res.json()) as { message?: unknown; error?: unknown };
    return new ApiError(res.status, typeof data.message === 'string' ? data.message : 'Có lỗi xảy ra.', typeof data.error === 'string' ? data.error : undefined);
  } catch {
    return new ApiError(res.status, 'Có lỗi xảy ra.');
  }
}

/** For screens: throws ApiError (server said no) or a plain Error (no connection). */
async function call<T>(serverUrl: string, path: string, init: { method: string; token?: string; json?: unknown; timeoutMs?: number }): Promise<T> {
  let res: Response;
  try {
    res = await request(`${serverUrl}${path}`, init);
  } catch {
    throw new Error('Không kết nối được máy chủ. Kiểm tra mạng và địa chỉ máy chủ.');
  }
  if (!res.ok) throw await errorOf(res);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export interface LoginResult {
  token: string;
  expiresAt: number;
  profile: { id: string; email: string; displayName: string };
}

export const login = (serverUrl: string, email: string, password: string) =>
  call<LoginResult>(serverUrl, '/auth/login', { method: 'POST', json: { email, password }, timeoutMs: WAKE_TIMEOUT_MS });

export const register = (serverUrl: string, body: { email: string; password: string; displayName: string }) =>
  call<{ profile: { id: string; email: string; displayName: string } }>(serverUrl, '/auth/register', { method: 'POST', json: body, timeoutMs: WAKE_TIMEOUT_MS });

export type ShareScope = { kind: 'ALL_SESSIONS' } | { kind: 'SESSION'; sessionId: string } | { kind: 'RACE'; raceId: string };
export interface ShareLink {
  id: string;
  scope: ShareScope;
  createdAt: number;
  revokedAt?: number;
  status: 'ACTIVE' | 'REVOKED';
}

/** The share-link calls need the saved sign-in; a missing token is the same as an expired one. */
async function authed<T>(path: string, init: { method: string; json?: unknown }): Promise<T> {
  const token = await readToken();
  if (!token) throw new ApiError(401, 'Bạn cần đăng nhập.', 'NOT_SIGNED_IN');
  return call<T>(await readServerUrl(), path, { ...init, token });
}

export const listShareLinks = () => authed<{ links: ShareLink[] }>('/share-links', { method: 'GET' });
/** `url` comes back only now: the server keeps just a hash, so it can never show it again. */
export const createShareLink = (scope: ShareScope) => authed<{ link: ShareLink; url: string }>('/share-links', { method: 'POST', json: { scope } });
export const revokeShareLink = (id: string) => authed<{ link: ShareLink }>(`/share-links/${id}/revoke`, { method: 'POST', json: {} });
export const regenerateShareLink = (id: string) => authed<{ link: ShareLink; url: string }>(`/share-links/${id}/regenerate`, { method: 'POST', json: {} });

/** FR-063. DRAFT/SHARED: not started yet. */
export interface RaceSummary {
  id: string;
  name: string;
  scheduledStartAt: number;
  status: 'DRAFT' | 'SHARED' | 'LIVE' | 'FINISHED';
  sessionId?: string;
  startedAt?: number;
  startedBy?: 'AUTO_GPS' | 'MANUAL';
}

/** What the phone downloads before race day: route points without distances (geo-core adds them) and checkpoints. */
export interface RaceDetail extends RaceSummary {
  route: { name?: string; points: Array<{ lat: number; lon: number; ele?: number }>; elevationSource: 'GPX' | 'DEM' | 'NONE'; elevationProvider?: string };
  checkpoints: Checkpoint[];
}

export const listRaces = () => authed<{ races: RaceSummary[] }>('/races', { method: 'GET' });
export const getRace = (id: string) => authed<{ race: RaceDetail }>(`/races/${encodeURIComponent(id)}`, { method: 'GET' });
export const createRace = (body: { name: string; scheduledStartAt: number } & Record<string, unknown>) => authed<{ race: RaceDetail }>('/races', { method: 'POST', json: body });
/** Until the race starts: name, start time, or the route (route and checkpoints together). */
export const updateRace = (id: string, body: { name?: string; scheduledStartAt?: number } & Record<string, unknown>) =>
  authed<{ race: RaceDetail }>(`/races/${encodeURIComponent(id)}`, { method: 'PATCH', json: body });

/** FR-064: every scheduled message of a race, hidden ones flagged, for the Runner to review before the start. */
export const listRaceMessages = (raceId: string) => authed<{ messages: RemoteMessage[] }>(`/races/${encodeURIComponent(raceId)}/messages`, { method: 'GET' });
/** Hide (or show again) a message: a hidden message never shows on the phone. */
export const setMessageHidden = (id: string, hidden: boolean) => authed<{ message: RemoteMessage }>(`/messages/${encodeURIComponent(id)}`, { method: 'PATCH', json: { hidden } });

export const startSession = (serverUrl: string, token: string, body: unknown) =>
  call<{ session: { id: string } }>(serverUrl, '/sessions', { method: 'POST', token, json: body });

/** The Uploader the run engine uses, over HTTP. It maps every answer to something the engine knows how to handle. */
export const httpUploader: Uploader = {
  async sendUpdate(info: Pick<RunInfo, 'sessionId' | 'serverUrl'>, payload: UpdatePayload): Promise<UploadOutcome> {
    return post(`${info.serverUrl}/sessions/${info.sessionId}/updates`, payload);
  },
  async confirmCheckpoint(info: Pick<RunInfo, 'sessionId' | 'serverUrl'>, checkpointId: string, confirmed: boolean, at: number): Promise<UploadOutcome> {
    const url = `${info.serverUrl}/sessions/${info.sessionId}/checkpoints/${encodeURIComponent(checkpointId)}/confirm`;
    // 404 here means "no such checkpoint" as often as "no such session": refuse this tap, the next update finds a gone session.
    return post(url, confirmed ? { confirmedAt: at } : undefined, confirmed ? 'POST' : 'DELETE', true);
  },
  async endSession(info: Pick<RunInfo, 'sessionId' | 'serverUrl'>): Promise<UploadOutcome> {
    return post(`${info.serverUrl}/sessions/${info.sessionId}/end`, undefined);
  },
  async startRace(info: Pick<RunInfo, 'sessionId' | 'serverUrl'> & { raceId: string }, op: StartOp): Promise<UploadOutcome> {
    const url = `${info.serverUrl}/races/${encodeURIComponent(info.raceId)}/start`;
    // 404 (race deleted) and 409 (started on another phone, or another run is live) will never change: say why.
    return post(url, { sessionId: info.sessionId, startedAt: op.startedAt, startedBy: op.startedBy }, 'POST', true, true);
  },
  async fetchRaceMessages(info: Pick<RunInfo, 'serverUrl'> & { raceId: string }): Promise<FetchOutcome> {
    return getMessages(`${info.serverUrl}/races/${encodeURIComponent(info.raceId)}/messages`);
  },
  async fetchInstantMessages(info: Pick<RunInfo, 'sessionId' | 'serverUrl'>, after: number | undefined): Promise<FetchOutcome> {
    return getMessages(`${info.serverUrl}/sessions/${info.sessionId}/messages${after !== undefined ? `?after=${Math.floor(after)}` : ''}`);
  },
};

async function getMessages(url: string): Promise<FetchOutcome> {
  const token = await readToken();
  if (!token) return { kind: 'UNAUTHORIZED' };
  let res: Response;
  try {
    res = await request(url, { method: 'GET', token });
  } catch {
    return { kind: 'OFFLINE' };
  }
  if (res.status === 401) return { kind: 'UNAUTHORIZED' };
  if (res.status === 404) return { kind: 'SESSION_CLOSED' };
  if (!res.ok) return { kind: 'OFFLINE' };
  try {
    const body = (await res.json()) as { messages?: unknown };
    return { kind: 'OK', messages: Array.isArray(body.messages) ? (body.messages as RemoteMessage[]) : [] };
  } catch {
    return { kind: 'OFFLINE' };
  }
}

async function post(url: string, json: unknown, method = 'POST', notFoundIsRejected = false, conflictIsRejected = false): Promise<UploadOutcome> {
  const token = await readToken();
  if (!token) return { kind: 'UNAUTHORIZED' };
  let res: Response;
  try {
    res = await request(url, { method, token, ...(method === 'DELETE' ? {} : { json: json ?? {} }) });
  } catch {
    return { kind: 'OFFLINE' };
  }
  if (res.ok) return { kind: 'OK' };
  if (res.status === 401) return { kind: 'UNAUTHORIZED' };
  if (res.status === 409 && conflictIsRejected) return { kind: 'REJECTED', message: (await errorOf(res)).message };
  if (res.status === 404 && conflictIsRejected) return { kind: 'REJECTED', message: 'Race không còn trên máy chủ.' };
  if (res.status === 404 && notFoundIsRejected) return { kind: 'REJECTED', message: 'Máy chủ không nhận xác nhận checkpoint này.' };
  if (res.status === 404 || res.status === 409) return { kind: 'SESSION_CLOSED' };
  if (res.status === 400) return { kind: 'REJECTED', message: (await errorOf(res)).message };
  // 5xx, 429...: the server may recover, keep the data and retry.
  return { kind: 'OFFLINE', message: 'Máy chủ đang bận. Dữ liệu vẫn lưu trên máy và sẽ gửi lại.' };
}
