import type { AssignedWorkout, PersonalPlanDay, PlanDay, Workout, WorkoutStatus } from '@runcheer/geo-core';
import type { Checkpoint, UpdatePayload } from '@runcheer/geo-core';
import type { FetchOutcome, RemoteMessage, RunInfo, StartOp, UploadOutcome, Uploader } from './engine/types';
import { bytesToBase64 } from './base64';
import { currentServerUrl } from './server-url';
import { DEFAULT_SERVER_URL, readServerUrl, readToken } from './storage';

/** A run started before the API moved still carries the old host: send to the current one. */
const host = (url: string) => currentServerUrl(url, DEFAULT_SERVER_URL);

const TIMEOUT_MS = 15_000;
/** Sign-in and sign-up wait longer than other calls: a server that slept (Vercel cold start, or a computer on the Wi-Fi) can be slow to answer. */
const WAKE_TIMEOUT_MS = 70_000;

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
    return new ApiError(res.status, typeof data.message === 'string' ? data.message : 'Có lỗi xảy ra.', typeof data.error === 'string' ? data.error : undefined, data as Record<string, unknown>);
  } catch {
    return new ApiError(res.status, 'Có lỗi xảy ra.');
  }
}

/** For screens: throws ApiError (server said no) or a plain Error (no connection). */
async function call<T>(server: string, path: string, init: { method: string; token?: string; json?: unknown; timeoutMs?: number }): Promise<T> {
  const serverUrl = host(server);
  let res: Response;
  try {
    res = await request(`${serverUrl}${path}`, init);
  } catch {
    throw new Error('Không kết nối được máy chủ. Kiểm tra mạng và địa chỉ máy chủ.');
  }
  if (!res.ok) throw await errorOf(res);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export interface Profile {
  id: string;
  email: string;
  displayName: string;
  hasAvatar: boolean;
  /** Own cover photo of the home screen; absent or false: the default photo. */
  hasCover?: boolean;
  /** Changes with each new cover. */
  coverUpdatedAt?: number;
  role?: 'RUNNER';
}

export interface LoginResult {
  token: string;
  expiresAt: number;
  profile: Profile;
}

/** After a code was sent (or would have been: the answer is the same whether or not the email has an account). */
export interface CodeSent {
  message: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
}

export type CodePurpose = 'REGISTER' | 'RESET';

export const login = (serverUrl: string, email: string, password: string) =>
  call<LoginResult>(serverUrl, '/auth/login', { method: 'POST', json: { email, password, client: 'app' }, timeoutMs: WAKE_TIMEOUT_MS });

/** Step 1: the server emails a 6-digit code; the account is active only once the code is entered. */
export const register = (serverUrl: string, body: { email: string; password: string; passwordConfirm: string }) =>
  call<CodeSent>(serverUrl, '/auth/register', { method: 'POST', json: body, timeoutMs: WAKE_TIMEOUT_MS });

/** Step 2: the right code activates the account and signs in. */
export const verifyRegistration = (serverUrl: string, email: string, code: string) =>
  call<LoginResult>(serverUrl, '/auth/verify', { method: 'POST', json: { email, code, client: 'app' }, timeoutMs: WAKE_TIMEOUT_MS });

export const resendCode = (serverUrl: string, email: string, purpose: CodePurpose) =>
  call<CodeSent>(serverUrl, '/auth/resend', { method: 'POST', json: { email, purpose }, timeoutMs: WAKE_TIMEOUT_MS });

export const forgotPassword = (serverUrl: string, email: string) =>
  call<CodeSent>(serverUrl, '/auth/forgot-password', { method: 'POST', json: { email }, timeoutMs: WAKE_TIMEOUT_MS });

export const resetPassword = (serverUrl: string, body: { email: string; code: string; password: string; passwordConfirm: string }) =>
  call<object>(serverUrl, '/auth/reset-password', { method: 'POST', json: body, timeoutMs: WAKE_TIMEOUT_MS });

export type ShareScope = { kind: 'ALL_SESSIONS' } | { kind: 'SESSION'; sessionId: string } | { kind: 'RACE'; raceId: string };
export interface ShareLink {
  id: string;
  scope: ShareScope;
  createdAt: number;
  revokedAt?: number;
  status: 'ACTIVE' | 'REVOKED';
}

/** The share-link calls need the saved sign-in; a missing token is the same as an expired one. */
async function authed<T>(path: string, init: { method: string; json?: unknown; timeoutMs?: number }): Promise<T> {
  const token = await readToken();
  if (!token) throw new ApiError(401, 'Bạn cần đăng nhập.', 'NOT_SIGNED_IN');
  return call<T>(await readServerUrl(), path, { ...init, token });
}

/** A run as the server lists it. */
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

export const listSessions = () => authed<{ sessions: SessionSummary[] }>('/sessions', { method: 'GET' });
/** A finished run and everything recorded in it; its links go too. */
export const deleteSession = (id: string) => authed<{ ok: true }>(`/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
/** One own run with its progress samples; pace per km is worked out on the phone by geo-core (ESTIMATED). */
export const getRunResult = (id: string) => authed<RunResultBody>(`/sessions/${encodeURIComponent(id)}/result`, { method: 'GET' });

export interface RunResultBody {
    session: SessionSummary;
    routeName?: string;
    samples: Array<{ time: number; progressMeters: number }>;
    /** Sent by API versions from 13/12/2026 on. */
    route?: { points: Array<{ lat: number; lon: number }> };
    checkpoints?: Array<{ name: string; lat: number; lon: number; type?: string }>;
    /** A run imported from a watch file (label FILE). */
    import?: { source: 'GARMIN' | 'STRAVA' | 'OTHER' | 'PHONE'; device?: string; timerSeconds?: number; distanceMeters: number; routeDistances: number[] };
    /** Heart rate / cadence: only ever sent to the owner. */
    metrics?: Array<{ time: number; heartRate?: number; cadence?: number }>;
    /** The planned route of the race an imported run belongs to. */
    raceRoute?: { points: Array<{ lat: number; lon: number }> };
    /** The run's race, with what the Runner said it is (API from 15/12/2026). */
    race?: RaceKindInfo & { id: string; name: string; createdAt: number };
    /** The award, worked out by the server each time (own runs only). */
    award?: AwardView;
}

export type AwardReason = 'NOT_EVENT' | 'NOT_ENDED' | 'RACE_TOO_LATE' | 'INCOMPLETE';
export type AwardView =
  | { eligible: true; race: { name: string; eventDistance: EventDistance; eventMeters?: number; bib?: string }; signatures: Stroke[][]; cards?: WishCard[] }
  | { eligible: false; reason: AwardReason };

/**
 * A finished run read from a watch file on the phone (thinned by geo-core; never the file itself).
 * 409 with `data.duplicate` when the history already has a run starting at the same moment.
 */
export const importSession = (body: { activity: unknown; raceId?: string; name?: string; replaceSessionId?: string }) =>
  authed<{ session: SessionSummary }>('/sessions/import', { method: 'POST', json: body, timeoutMs: WAKE_TIMEOUT_MS });

/** Training calendar: the Runner's own plan (days YYYY-MM-DD). */
/** Own workouts, plus (API from 13/12/2026) workouts from coaches' groups with the Runner's own status. */
export const listWorkouts = (from: string, to: string) =>
  authed<{ workouts: Workout[]; assigned?: AssignedWorkout[]; personal?: PersonalPlanDay[] }>(`/training?from=${from}&to=${to}`, { method: 'GET' });
/** The Runner's own pasted plan (written like a coach's; API from 14/12/2026). `replace`: the days pasted before on those dates go. */
export const addPlanDays = (days: PlanDay[], replace: boolean) => authed<{ days: PersonalPlanDay[] }>('/training/plan', { method: 'POST', json: { days, replace } });
export const updatePlanDay = (id: string, body: Partial<Omit<PlanDay, 'plannedKm'>> & { status?: WorkoutStatus; plannedKm?: number | null }) =>
  authed<{ day: PersonalPlanDay }>(`/training/plan/${encodeURIComponent(id)}`, { method: 'PATCH', json: body });
export const deletePlanDay = (id: string) => authed<{ ok: true }>(`/training/plan/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const createWorkout = (body: Record<string, unknown>) => authed<{ workout: Workout }>('/training', { method: 'POST', json: body });
export const updateWorkout = (id: string, body: Record<string, unknown>) => authed<{ workout: Workout }>(`/training/${encodeURIComponent(id)}`, { method: 'PATCH', json: body });
export const deleteWorkout = (id: string) => authed<{ ok: true }>(`/training/${encodeURIComponent(id)}`, { method: 'DELETE' });

/** Coach groups. A member changes only the status and feedback of their own copy. */
export interface JoinedGroup { id: string; name: string; coachName: string; joinedAt: number }
export interface CoachGroup { id: string; name: string; inviteCode: string; memberCount: number; createdAt: number }
export interface CoachMember { runnerId: string; displayName: string; joinedAt: number }
export interface CoachAssignment {
  id: string;
  date: string;
  title: string;
  detail: string;
  plannedKm?: number;
  audience: 'GROUP' | 'SELECTED';
  targets: Array<{ runnerId: string; status: WorkoutStatus; feedback?: string; statusAt?: number }>;
  createdAt: number;
  updatedAt: number;
}
const enc = encodeURIComponent;
export const updateMyAssignment = (id: string, body: { status?: WorkoutStatus; feedback?: string | null }) =>
  authed<{ status: WorkoutStatus; feedback?: string }>(`/assignments/${enc(id)}/me`, { method: 'PATCH', json: body });
export const myGroups = () => authed<{ groups: JoinedGroup[] }>('/groups', { method: 'GET' });
export const previewInvite = (code: string) =>
  authed<{ group: { name: string; coachName: string; memberCount: number; joined: boolean; isCoach: boolean } }>(`/groups/join/${enc(code)}`, { method: 'GET' });
export const joinGroup = (code: string) => authed<{ group: JoinedGroup }>('/groups/join', { method: 'POST', json: { code } });
export const leaveGroup = (id: string) => authed<{ ok: true }>(`/groups/${enc(id)}/membership`, { method: 'DELETE' });
/** Members' replies newer than `after` (ms) in the coach's groups, oldest first (API from 16/12/2026). */
export const coachFeedback = (after: number) =>
  authed<{ items: import('./coach-feedback-plan').CoachFeedbackItem[]; now: number }>(`/coach/feedback?after=${after}`, { method: 'GET' });
export const coachGroups = () => authed<{ groups: CoachGroup[] }>('/coach/groups', { method: 'GET' });
export const createCoachGroup = (name: string) => authed<{ group: CoachGroup }>('/coach/groups', { method: 'POST', json: { name } });
export const renameCoachGroup = (id: string, name: string) => authed<{ group: CoachGroup }>(`/coach/groups/${enc(id)}`, { method: 'PATCH', json: { name } });
export const deleteCoachGroup = (id: string) => authed<{ ok: true }>(`/coach/groups/${enc(id)}`, { method: 'DELETE' });
export const renewInvite = (id: string) => authed<{ group: CoachGroup }>(`/coach/groups/${enc(id)}/code`, { method: 'POST' });
export const coachGroupDetail = (id: string, from: string, to: string) =>
  authed<{ group: CoachGroup; members: CoachMember[]; assignments: CoachAssignment[] }>(`/coach/groups/${enc(id)}?from=${from}&to=${to}`, { method: 'GET' });
export const removeMember = (id: string, runnerId: string) => authed<{ ok: true }>(`/coach/groups/${enc(id)}/members/${enc(runnerId)}`, { method: 'DELETE' });
export const assignPlan = (id: string, body: { days: PlanDay[]; runnerIds?: string[]; replace?: boolean }) =>
  authed<{ assignments: CoachAssignment[] }>(`/coach/groups/${enc(id)}/plan`, { method: 'POST', json: body });
export const copyWeek = (id: string, fromMonday: string, toMonday: string) =>
  authed<{ assignments: CoachAssignment[] }>(`/coach/groups/${enc(id)}/copy-week`, { method: 'POST', json: { fromMonday, toMonday } });
export const updateAssignment = (id: string, body: Record<string, unknown>) => authed<{ assignment: CoachAssignment }>(`/coach/assignments/${enc(id)}`, { method: 'PATCH', json: body });
export const deleteAssignment = (id: string) => authed<{ ok: true }>(`/coach/assignments/${enc(id)}`, { method: 'DELETE' });

/** Profile (own account only: the server reads who from the token). */
export const getMe = () => authed<{ profile: Profile }>('/me', { method: 'GET' });
export const renameMe = (displayName: string) => authed<{ profile: Profile }>('/me', { method: 'PATCH', json: { displayName } });
export const removeAvatar = () => authed<{ profile: Profile }>('/me/avatar', { method: 'DELETE' });
export const deleteAccount = (password: string) => authed<undefined>('/me', { method: 'DELETE', json: { password } });

export const removeCover = () => authed<{ profile: Profile }>('/me/cover', { method: 'DELETE' });

/** Raw image bytes; the server checks the type from the bytes (PNG, JPEG, WebP, at most 2 MB). */
export const uploadAvatar = (bytes: Uint8Array) => uploadImage('/me/avatar', bytes);
/** Cover photo, already shrunk on the phone (same checks on the server as the avatar). */
export const uploadCover = (bytes: Uint8Array) => uploadImage('/me/cover', bytes);

async function uploadImage(path: '/me/avatar' | '/me/cover', bytes: Uint8Array): Promise<{ profile: Profile }> {
  const token = await readToken();
  if (!token) throw new ApiError(401, 'Bạn cần đăng nhập.', 'NOT_SIGNED_IN');
  let res: Response;
  try {
    res = await fetch(`${await readServerUrl()}${path}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream', Authorization: `Bearer ${token}` },
      body: bytes.buffer as ArrayBuffer,
    });
  } catch {
    throw new Error('Không kết nối được máy chủ. Kiểm tra mạng.');
  }
  if (!res.ok) throw await errorOf(res);
  return (await res.json()) as { profile: Profile };
}

/** Where `<Image>` loads the own cover from (private, with the sign-in header). */
export async function coverSource(version: number): Promise<{ uri: string; headers: Record<string, string> } | undefined> {
  const token = await readToken();
  if (!token) return undefined;
  return { uri: `${await readServerUrl()}/me/cover?v=${version}`, headers: { Authorization: `Bearer ${token}` } };
}

/** Where `<Image>` loads the avatar from, with the sign-in header (the file is private). */
export async function avatarSource(version: number): Promise<{ uri: string; headers: Record<string, string> } | undefined> {
  const token = await readToken();
  if (!token) return undefined;
  return { uri: `${await readServerUrl()}/me/avatar?v=${version}`, headers: { Authorization: `Bearer ${token}` } };
}

/**
 * The own avatar as a data: URL, for the certificate drawn in a web page (the file is private: the page cannot load
 * it with the sign-in itself). Undefined when there is none or it cannot be fetched.
 */
export async function avatarDataUrl(): Promise<string | undefined> {
  const token = await readToken();
  if (!token) return undefined;
  try {
    const res = await fetch(`${await readServerUrl()}/me/avatar?v=${Date.now()}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return undefined;
    const type = res.headers.get('content-type') ?? 'image/jpeg';
    return `data:${type.split(';')[0]};base64,${bytesToBase64(new Uint8Array(await res.arrayBuffer()))}`;
  } catch {
    return undefined;
  }
}

/** Friends (kết bạn qua link): a person seen by others shows only the display name and photos, never the email. */
export interface PersonCard {
  id: string;
  displayName: string;
  hasAvatar: boolean;
}
export type Relation = 'SELF' | 'NONE' | 'FRIEND';
export interface PersonProfile extends PersonCard {
  hasCover: boolean;
  coverUpdatedAt?: number;
  friendCount: number;
}
export interface Invite {
  code: string;
  url: string;
  expiresAt: number;
}
export type Friend = PersonCard & { since: number };
export interface FeedPage {
  items: Array<{ person: PersonCard; session: SessionSummary }>;
  next?: number;
}

/** The invite link while it works (7 days, proposed); a new one once it has expired. */
export const myFriendLink = () => authed<Invite>('/me/profile-code', { method: 'GET' });
/** A new link: the old one stops working; friends stay friends. */
export const renewFriendLink = () => authed<Invite>('/me/profile-code', { method: 'POST' });
export const previewPerson = (code: string) => authed<{ person: PersonCard; relation: Relation }>(`/people/code/${enc(code)}`, { method: 'GET' });
/** Becomes friends with the owner of the link at once, both ways. */
export const joinFriend = (code: string) => authed<{ person: PersonCard; relation: Relation }>('/friends', { method: 'POST', json: { code } });
export const listFriends = () => authed<{ friends: Friend[] }>('/friends', { method: 'GET' });
/** Ends the friendship: both lose access at once. */
export const removeFriend = (userId: string) => authed<{ ok: true }>(`/friends/${enc(userId)}`, { method: 'DELETE' });
/** Finished runs of friends, newest first; `before` (a start time) pages back. */
export const getFeed = (before?: number) => authed<FeedPage>(`/feed${before !== undefined ? `?before=${before}` : ''}`, { method: 'GET' });
/** Only for oneself or a friend; anyone else gets 404. Finished runs only, newest first. */
export const getPerson = (id: string) => authed<{ person: PersonProfile; sessions: SessionSummary[] }>(`/people/${enc(id)}`, { method: 'GET' });
/** Same as the own result, without heart rate and cadence (the server never sends them to friends). */
export const getPersonRun = (id: string, sessionId: string) =>
  authed<RunResultBody>(`/people/${enc(id)}/sessions/${enc(sessionId)}/result`, { method: 'GET' });
/** Where `<Image>` loads another person's avatar or cover from (private, with the sign-in header). */
export async function personImageSource(id: string, kind: 'avatar' | 'cover', version: number): Promise<{ uri: string; headers: Record<string, string> } | undefined> {
  const token = await readToken();
  if (!token) return undefined;
  return { uri: `${await readServerUrl()}/people/${enc(id)}/${kind}?v=${version}`, headers: { Authorization: `Bearer ${token}` } };
}

export const listShareLinks =() => authed<{ links: ShareLink[] }>('/share-links', { method: 'GET' });
/** `url` comes back only now: the server keeps just a hash, so it can never show it again. */
export const createShareLink = (scope: ShareScope) => authed<{ link: ShareLink; url: string }>('/share-links', { method: 'POST', json: { scope } });
export const revokeShareLink = (id: string) => authed<{ link: ShareLink }>(`/share-links/${id}/revoke`, { method: 'POST', json: {} });
export const deleteShareLink = (id: string) => authed<{ ok: true }>(`/share-links/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const regenerateShareLink = (id: string) => authed<{ link: ShareLink; url: string }>(`/share-links/${id}/regenerate`, { method: 'POST', json: {} });

/** "Giải chạy" or "Buổi tập có người theo dõi" (owner's decision 14/12/2026); absent: an old race not classified yet. */
export type RaceKind = 'EVENT' | 'TRAINING';
export type EventDistance = '5K' | '10K' | 'HALF' | 'FULL' | 'OTHER';
export interface RaceKindInfo {
  kind?: RaceKind;
  /** A race ("Giải chạy") only: the registered distance; OTHER comes with `eventMeters`. */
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
}

/** What the phone downloads before race day: route points without distances (geo-core adds them) and checkpoints. */
export interface RaceDetail extends RaceSummary {
  route: { name?: string; points: Array<{ lat: number; lon: number; ele?: number }>; elevationSource: 'GPX' | 'DEM' | 'NONE'; elevationProvider?: string };
  checkpoints: Checkpoint[];
}

export const listRaces = () => authed<{ races: RaceSummary[] }>('/races', { method: 'GET' });
/** Deletes the race with its run (positions, pace), links and messages. Refused while the race is LIVE. */
export const deleteRace = (id: string) => authed<{ ok: true }>(`/races/${encodeURIComponent(id)}`, { method: 'DELETE' });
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
    return post(`${host(info.serverUrl)}/sessions/${info.sessionId}/updates`, payload);
  },
  async confirmCheckpoint(info: Pick<RunInfo, 'sessionId' | 'serverUrl'>, checkpointId: string, confirmed: boolean, at: number): Promise<UploadOutcome> {
    const url = `${host(info.serverUrl)}/sessions/${info.sessionId}/checkpoints/${encodeURIComponent(checkpointId)}/confirm`;
    // 404 here means "no such checkpoint" as often as "no such session": refuse this tap, the next update finds a gone session.
    return post(url, confirmed ? { confirmedAt: at } : undefined, confirmed ? 'POST' : 'DELETE', true);
  },
  async endSession(info: Pick<RunInfo, 'sessionId' | 'serverUrl'>): Promise<UploadOutcome> {
    return post(`${host(info.serverUrl)}/sessions/${info.sessionId}/end`, undefined);
  },
  async startFree(info: Pick<RunInfo, 'sessionId' | 'serverUrl' | 'raceName'>, op: StartOp): Promise<UploadOutcome> {
    // 409 (another run is live) and 404 (the id is someone else's) will never change: say why.
    return post(`${host(info.serverUrl)}/sessions/free`, { id: info.sessionId, startedAt: op.startedAt, ...(info.raceName ? { name: info.raceName } : {}) }, 'POST', false, true);
  },
  async startRace(info: Pick<RunInfo, 'sessionId' | 'serverUrl'> & { raceId: string }, op: StartOp): Promise<UploadOutcome> {
    const url = `${host(info.serverUrl)}/races/${encodeURIComponent(info.raceId)}/start`;
    // 404 (race deleted) and 409 (started on another phone, or another run is live) will never change: say why.
    return post(url, { sessionId: info.sessionId, startedAt: op.startedAt, startedBy: op.startedBy }, 'POST', true, true);
  },
  async fetchRaceMessages(info: Pick<RunInfo, 'serverUrl'> & { raceId: string }): Promise<FetchOutcome> {
    return getMessages(`${host(info.serverUrl)}/races/${encodeURIComponent(info.raceId)}/messages`);
  },
  async fetchInstantMessages(info: Pick<RunInfo, 'sessionId' | 'serverUrl'>, after: number | undefined): Promise<FetchOutcome> {
    return getMessages(`${host(info.serverUrl)}/sessions/${info.sessionId}/messages${after !== undefined ? `?after=${Math.floor(after)}` : ''}`);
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
  if (res.status === 404 && conflictIsRejected) return { kind: 'REJECTED', message: url.endsWith('/sessions/free') ? 'Máy chủ không nhận buổi chạy này.' : 'Race không còn trên máy chủ.' };
  if (res.status === 404 && notFoundIsRejected) return { kind: 'REJECTED', message: 'Máy chủ không nhận xác nhận checkpoint này.' };
  if (res.status === 404 || res.status === 409) return { kind: 'SESSION_CLOSED' };
  if (res.status === 400) return { kind: 'REJECTED', message: (await errorOf(res)).message };
  // 5xx, 429...: the server may recover, keep the data and retry.
  return { kind: 'OFFLINE', message: 'Máy chủ đang bận. Dữ liệu vẫn lưu trên máy và sẽ gửi lại.' };
}

// Handwritten signatures on a race's award (owner's decision 14/12/2026): drawn by supporters in the cheer link.
/** Pen strokes, points [x, y] in 0..1 of the signing box (geo-core `Stroke`). */
export type Stroke = Array<[number, number]>;
/** Handwriting font of a typed wish (geo-core `WISH_FONTS`). */
export type WishFont = 'DANCING' | 'VIBES' | 'HAND';
/** A supporter's card (17/12/2026): typed wish and/or drawn signature (geo-core `WishCard`). */
export interface WishCard {
  strokes: Stroke[];
  text?: string;
  font?: WishFont;
}
export interface RunnerSignature {
  id: string;
  strokes: Stroke[];
  text?: string;
  font?: WishFont;
  hidden: boolean;
  /** Order on the award (0 first). */
  position: number;
  createdAt: number;
  updatedAt: number;
}
/** In award order. */
export const listRaceSignatures = (raceId: string) => authed<{ signatures: RunnerSignature[] }>(`/races/${enc(raceId)}/signatures`, { method: 'GET' });
/** Every signature id of the race, in the new order. */
export const orderRaceSignatures = (raceId: string, ids: string[]) =>
  authed<{ signatures: RunnerSignature[] }>(`/races/${enc(raceId)}/signatures/order`, { method: 'PUT', json: { ids } });
export const setSignatureHidden = (id: string, hidden: boolean) => authed<{ signature: RunnerSignature }>(`/signatures/${enc(id)}`, { method: 'PATCH', json: { hidden } });

/**
 * "Thay bằng file đồng hồ": a finished run recorded by the app takes the watch file's numbers (same day, same
 * route). The run keeps its id, so cheers, signatures and links stay. No way back to the app's numbers.
 */
export const replaceWithFile = (sessionId: string, activity: unknown) =>
  authed<{ session: SessionSummary }>(`/sessions/${enc(sessionId)}/replace-with-file`, { method: 'POST', json: { activity }, timeoutMs: WAKE_TIMEOUT_MS });
