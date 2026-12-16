import type { Checkpoint, StoredRoute } from '@runcheer/geo-core';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

const STORAGE_KEY = 'runcheer.auth';

interface StoredAuth {
  token: string;
  /** Epoch ms. The server also enforces it; this only avoids a pointless call. */
  expiresAt: number;
}

/**
 * The sign-in token lives in this browser's localStorage for 24 hours. It is readable by any script on this
 * page, so the web app must never load third-party scripts. Fine for the trial; revisit before opening wider.
 */
export function readStoredToken(): string | undefined {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return undefined;
    const auth = JSON.parse(raw) as StoredAuth;
    if (typeof auth.token !== 'string' || typeof auth.expiresAt !== 'number' || auth.expiresAt <= Date.now()) {
      localStorage.removeItem(STORAGE_KEY);
      return undefined;
    }
    return auth.token;
  } catch {
    return undefined;
  }
}

export function storeAuth(auth: StoredAuth): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(auth));
}

export function clearAuth(): void {
  localStorage.removeItem(STORAGE_KEY);
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    /** The whole error body (e.g. the run already in the history for a DUPLICATE import). */
    readonly data?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export interface Profile {
  id: string;
  email: string;
  displayName: string;
  hasAvatar: boolean;
  /** Own cover photo; absent or false: the default photo. */
  hasCover?: boolean;
  /** Changes with each new cover. */
  coverUpdatedAt?: number;
  role?: 'RUNNER';
}

export interface SessionSummary {
  id: string;
  raceName?: string;
  raceId?: string;
  startedAt: number;
  endedAt?: number;
  status: 'LIVE' | 'ENDED';
  /** FILE: added afterwards from a watch file. Absent from API versions before 14/12/2026 (= APP). */
  source?: 'APP' | 'FILE' | 'GPS';
  imported?: { source: 'GARMIN' | 'STRAVA' | 'OTHER' | 'PHONE'; device?: string; distanceMeters: number; timerSeconds?: number };
}

export interface ShareLink {
  id: string;
  scope: { kind: 'SESSION'; sessionId: string } | { kind: 'ALL_SESSIONS' } | { kind: 'RACE'; raceId: string };
  createdAt: number;
  revokedAt?: number;
  status: 'ACTIVE' | 'REVOKED';
}

/** A real race ("Giải chạy") or a training run the Runner lets people watch. Absent: a race made before kinds (asked once). */
export type RaceKind = 'EVENT' | 'TRAINING';
export type EventDistance = '5K' | '10K' | 'HALF' | 'FULL' | 'OTHER';
export interface RaceKindInfo {
  kind?: RaceKind;
  eventDistance?: EventDistance;
  eventMeters?: number;
  bib?: string;
}

/** FR-063. DRAFT/SHARED: not started yet. */
export interface RaceSummary extends RaceKindInfo {
  id: string;
  name: string;
  scheduledStartAt: number;
  status: 'DRAFT' | 'SHARED' | 'LIVE' | 'FINISHED';
  sessionId?: string;
  startedAt?: number;
  startedBy?: 'AUTO_GPS' | 'MANUAL';
  createdAt: number;
}

/** One race with its route (points only, no distances: geo-core adds them) and checkpoints. */
export interface RaceDetail extends RaceSummary {
  route: StoredRoute;
  checkpoints: Checkpoint[];
}

interface Options {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  token?: string | undefined;
  /** Sent as JSON. */
  json?: unknown;
  /** Sent as raw bytes (avatar upload). */
  bytes?: Uint8Array;
  /** Return the body as a Blob instead of JSON. */
  blob?: boolean;
}

/** Calls the API. Errors carry the server's Vietnamese message; a network failure says so plainly. */
export async function api<T>(path: string, options: Options = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  let body: BodyInit | undefined;
  if (options.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.json);
  } else if (options.bytes) {
    headers['Content-Type'] = 'application/octet-stream';
    body = options.bytes as unknown as BodyInit;
  }
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { method: options.method ?? 'GET', headers, ...(body !== undefined ? { body } : {}), cache: 'no-store' });
  } catch {
    throw new ApiError(0, 'Không kết nối được máy chủ. Hãy thử lại sau.');
  }
  if (!res.ok) {
    let message = 'Có lỗi xảy ra. Hãy thử lại.';
    let code: string | undefined;
    let body: Record<string, unknown> | undefined;
    try {
      const data = (await res.json()) as { message?: unknown; error?: unknown };
      body = data as Record<string, unknown>;
      if (typeof data.message === 'string') message = data.message;
      if (typeof data.error === 'string') code = data.error;
    } catch {
      /* no JSON body */
    }
    throw new ApiError(res.status, message, code, body);
  }
  if (options.blob) return (await res.blob()) as T;
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
