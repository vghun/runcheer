import { shareNearRoute } from '../award/geo.js';
import type { SessionDirectory, SessionInfo } from '../share-links/types.js';
import { parseFreeStart, parseImportInput, parseStartInput, parseUpdateInput } from './validate.js';
import type { CheckpointData, ImportInfo, MetricData, RouteData, SampleData, SessionRecord, SessionRepository, SessionsConfig, SessionSource, StartedBy, StartOptions } from './types.js';

export const DEFAULT_SESSIONS_CONFIG: SessionsConfig = {
  maxRoutePoints: 50_000,
  maxCheckpoints: 200,
  maxSamplesPerUpdate: 500,
  maxSamplesStored: 20_000,
  maxImportPoints: 5000,
  maxImportMeters: 300_000,
  duplicateWindowMs: 60_000,
};

/** A confirmation time sent from the phone may be a little ahead of the server clock; more than this is refused. */
const CONFIRM_CLOCK_SKEW_MS = 60_000;

export type SessionError = 'INVALID_INPUT' | 'NOT_FOUND' | 'ALREADY_LIVE' | 'ENDED' | 'LIVE' | 'DUPLICATE' | 'NOT_APP_RUN' | 'NOT_SAME_DAY' | 'NO_POSITIONS' | 'OFF_ROUTE';

/**
 * A watch file replacing an app run must be the same run: the same day (Vietnam time; the watch may have been
 * started late) and along the run's route. Proposed values, the same as geo-core `DEFAULT_FILE_MATCH_CONFIG`.
 */
export const FILE_MATCH = { nearMeters: 50, minShare: 0.9, minPoints: 10, timeZone: 'Asia/Ho_Chi_Minh' } as const;

const dayIn = (ms: number, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
export type SessionResult<T> = ({ ok: true } & T) | { ok: false; error: SessionError; message: string };

/** What the Runner sees in a list: no route, no samples. */
export interface SessionSummary {
  id: string;
  raceName?: string;
  raceId?: string;
  startedBy?: StartedBy;
  startedAt: number;
  endedAt?: number;
  status: 'LIVE' | 'ENDED';
  source: SessionSource;
  /** Imported runs: the watch's total distance and running time (label FILE). Free runs: the phone's (label GPS). */
  imported?: { source: ImportInfo['source']; device?: string; distanceMeters: number; timerSeconds?: number };
}

/** A run already in the history that starts at the same moment as the one being imported. */
export interface DuplicateRun {
  id: string;
  startedAt: number;
  raceName?: string;
  raceId?: string;
}

const NOT_FOUND = { ok: false, error: 'NOT_FOUND', message: 'Không tìm thấy buổi chạy.' } as const;

/**
 * A free run's path is its samples' positions: kept once (in the samples), not twice. On reading, the route becomes
 * that path and `import.routeDistances` the GPS distance at each point, so every page draws it like a watch file.
 */
export function withFreePath(r: SessionRecord): SessionRecord {
  if (r.source !== 'GPS') return r;
  const points: RouteData['points'] = [];
  const routeDistances: number[] = [];
  for (const s of r.samples) {
    if (s.lat === undefined || s.lon === undefined) continue;
    points.push({ lat: s.lat, lon: s.lon });
    routeDistances.push(s.progressMeters);
  }
  const info: ImportInfo = r.import ?? { source: 'PHONE', format: 'LIVE', distanceMeters: r.samples.at(-1)?.progressMeters ?? 0, distanceFromPositions: true, routeDistances: [] };
  return { ...r, route: { ...r.route, points }, import: { ...info, routeDistances } };
}

const freeInfo = (moving: { seconds: number; distanceMeters: number }): ImportInfo => ({
  source: 'PHONE',
  format: 'LIVE',
  distanceMeters: moving.distanceMeters,
  timerSeconds: moving.seconds,
  distanceFromPositions: true,
  routeDistances: [],
});

const CHECKPOINT_NOT_FOUND = { ok: false, error: 'NOT_FOUND', message: 'Không tìm thấy checkpoint.' } as const;

const summary = (r: SessionRecord): SessionSummary => ({
  id: r.id,
  ...(r.raceName ? { raceName: r.raceName } : {}),
  ...(r.raceId ? { raceId: r.raceId } : {}),
  ...(r.startedBy ? { startedBy: r.startedBy } : {}),
  startedAt: r.startedAt,
  ...(r.endedAt !== undefined ? { endedAt: r.endedAt } : {}),
  status: r.endedAt === undefined ? 'LIVE' : 'ENDED',
  source: r.source ?? 'APP',
  ...(r.import && (r.source !== 'GPS' || r.import.distanceMeters > 0 || r.endedAt !== undefined)
    ? {
        imported: {
          source: r.import.source,
          ...(r.import.device ? { device: r.import.device } : {}),
          distanceMeters: r.import.distanceMeters,
          ...(r.import.timerSeconds !== undefined ? { timerSeconds: r.import.timerSeconds } : {}),
        },
      }
    : {}),
});

/**
 * Sessions as the server sees them. Route matching runs on the Runner's phone (CLAUDE.md rule 6), so the
 * phone sends the matched progress and the server only validates and keeps it. The server does no route math
 * and never changes what the phone sent: progress that goes backwards is refused, not corrected.
 * Times are epoch ms passed in by the caller. Owner checks use `runnerId`; "not yours" looks like "not found".
 */
export class SessionsService implements SessionDirectory {
  private readonly deleteListeners: Array<(id: string, runnerId: string) => Promise<void>> = [];
  private readonly config: SessionsConfig;

  constructor(
    private readonly repo: SessionRepository,
    private readonly newId: () => string,
    config: Partial<SessionsConfig> = {},
  ) {
    this.config = { ...DEFAULT_SESSIONS_CONFIG, ...config };
  }

  /** `options` only from the races module (FR-063); a plain start uses a new id and the server's time. */
  async start(runnerId: string, rawInput: unknown, now: number, options?: StartOptions): Promise<SessionResult<{ session: SessionSummary }>> {
    const parsed = parseStartInput(rawInput, this.config);
    if (!parsed.ok) return { ok: false, error: 'INVALID_INPUT', message: parsed.message };
    // One live session per Runner. The Runner must end the old one: nothing is closed behind their back.
    if ((await this.repo.listByRunner(runnerId)).some((s) => s.endedAt === undefined)) {
      return { ok: false, error: 'ALREADY_LIVE', message: 'Bạn đang có một buổi chạy chưa kết thúc.' };
    }
    const startedAt = options?.startedAt ?? now;
    const record: SessionRecord = {
      id: options?.id ?? this.newId(),
      runnerId,
      ...(parsed.value.raceName ? { raceName: parsed.value.raceName } : {}),
      route: parsed.value.route,
      checkpoints: parsed.value.checkpoints,
      startedAt,
      ...(options ? { raceId: options.raceId, startedBy: options.startedBy } : {}),
      samples: [],
      lastUpdateAt: startedAt,
    };
    await this.repo.insert(record);
    return { ok: true, session: summary(record) };
  }

  /**
   * "Chạy ngay": a free run with no route (owner's decision 16/12/2026). The phone chose the id and the start time,
   * because it may start with no network and tell the server later. Sending it again is safe.
   */
  async startFree(runnerId: string, rawInput: unknown, now: number): Promise<SessionResult<{ session: SessionSummary }>> {
    const parsed = parseFreeStart(rawInput, now);
    if (!parsed.ok) return { ok: false, error: 'INVALID_INPUT', message: parsed.message };
    const input = parsed.value;
    const existing = await this.repo.findById(input.id);
    if (existing) return existing.runnerId === runnerId && existing.source === 'GPS' ? { ok: true, session: summary(existing) } : NOT_FOUND;
    if ((await this.repo.listByRunner(runnerId)).some((s) => s.endedAt === undefined)) {
      return { ok: false, error: 'ALREADY_LIVE', message: 'Bạn đang có một buổi chạy chưa kết thúc.' };
    }
    const record: SessionRecord = {
      id: input.id,
      runnerId,
      ...(input.name ? { raceName: input.name } : {}),
      route: { points: [], elevationSource: 'NONE' },
      checkpoints: [],
      startedAt: input.startedAt,
      startedBy: 'MANUAL',
      samples: [],
      lastUpdateAt: input.startedAt,
      source: 'GPS',
      import: freeInfo({ seconds: 0, distanceMeters: 0 }),
    };
    await this.repo.insert(record);
    return { ok: true, session: summary(record) };
  }

  /**
   * The phone's latest state. `samples` are appended (oldest first). `match`, `lastFix` and `gpsLostSinceMs`
   * describe "now", so what is missing from this call is cleared: GPS back means no `gpsLostSinceMs`.
   */
  async update(runnerId: string, sessionId: string, rawInput: unknown, now: number): Promise<SessionResult<{ session: SessionSummary }>> {
    const record = await this.owned(runnerId, sessionId);
    if (!record) return NOT_FOUND;
    if (record.endedAt !== undefined) return { ok: false, error: 'ENDED', message: 'Buổi chạy đã kết thúc.' };
    const parsed = parseUpdateInput(rawInput, this.config);
    if (!parsed.ok) return { ok: false, error: 'INVALID_INPUT', message: parsed.message };

    // A retry after a lost reply sends samples the server already has: those are skipped, so sending again is safe.
    // Among the new ones, time moves forward and progress never goes back (CLAUDE.md rule 3); a violation means
    // a bug in the sender, and the whole upload is refused so nothing is stored half-way.
    const storedTime = record.samples.at(-1)?.time ?? Number.NEGATIVE_INFINITY;
    let lastTime = Number.NEGATIVE_INFINITY;
    let lastProgress = record.samples.at(-1)?.progressMeters ?? 0;
    const fresh: typeof parsed.value.samples = [];
    for (const s of parsed.value.samples) {
      if (s.time <= lastTime) return { ok: false, error: 'INVALID_INPUT', message: 'Mẫu tiến độ phải theo thứ tự thời gian.' };
      lastTime = s.time;
      if (s.time <= storedTime) continue;
      if (s.progressMeters < lastProgress) return { ok: false, error: 'INVALID_INPUT', message: 'Tiến độ không được lùi.' };
      lastProgress = s.progressMeters;
      fresh.push(s);
    }
    if (record.samples.length + fresh.length > this.config.maxSamplesStored) {
      return { ok: false, error: 'INVALID_INPUT', message: 'Buổi chạy đã đạt giới hạn mẫu tiến độ.' };
    }

    delete record.match;
    delete record.lastFix;
    delete record.gpsLostSinceMs;
    if (parsed.value.match) record.match = parsed.value.match;
    if (parsed.value.lastFix) record.lastFix = parsed.value.lastFix;
    if (parsed.value.gpsLostSinceMs !== undefined) record.gpsLostSinceMs = parsed.value.gpsLostSinceMs;
    if (record.source === 'GPS') {
      // A free run's samples carry their GPS point; a route run's never do (its path is the planned route).
      if (fresh.some((x) => x.lat === undefined)) return { ok: false, error: 'INVALID_INPUT', message: 'Mẫu của buổi chạy tự do cần tọa độ.' };
      if (parsed.value.moving) record.import = freeInfo(parsed.value.moving);
    } else {
      for (const x of fresh) {
        delete x.lat;
        delete x.lon;
      }
    }
    record.lastUpdateAt = now;
    await this.repo.appendSamples(record.id, fresh);
    await this.repo.update(record);
    return { ok: true, session: summary(record) };
  }

  /** Ending twice is fine: the first end time stays. */
  async end(runnerId: string, sessionId: string, now: number): Promise<SessionResult<{ session: SessionSummary }>> {
    const record = await this.owned(runnerId, sessionId);
    if (!record) return NOT_FOUND;
    if (record.endedAt === undefined) {
      record.endedAt = now;
      record.lastUpdateAt = now;
      await this.repo.update(record);
    }
    return { ok: true, session: summary(record) };
  }

  /**
   * CLAUDE.md rule 2: only the Runner's own confirmation makes a checkpoint "Đã qua" (CONFIRMED). The phone may
   * confirm offline and send later, so it can pass `confirmedAt`; without it the server's time is used.
   * Confirming twice is safe and keeps the first time (a retry after a lost reply changes nothing).
   */
  async confirmCheckpoint(runnerId: string, sessionId: string, checkpointId: string, rawInput: unknown, now: number): Promise<SessionResult<{ checkpoint: CheckpointData }>> {
    const record = await this.owned(runnerId, sessionId);
    if (!record) return NOT_FOUND;
    if (record.endedAt !== undefined) return { ok: false, error: 'ENDED', message: 'Buổi chạy đã kết thúc.' };
    const checkpoint = record.checkpoints.find((c) => c.id === checkpointId);
    if (!checkpoint) return CHECKPOINT_NOT_FOUND;
    let at = now;
    const sent = rawInput && typeof rawInput === 'object' ? (rawInput as Record<string, unknown>)['confirmedAt'] : undefined;
    if (sent !== undefined) {
      if (typeof sent !== 'number' || !Number.isFinite(sent) || sent < record.startedAt || sent > now + CONFIRM_CLOCK_SKEW_MS) {
        return { ok: false, error: 'INVALID_INPUT', message: 'Thời điểm xác nhận không hợp lệ.' };
      }
      at = Math.round(sent); // whole milliseconds (bigint column)
    }
    if (!checkpoint.confirmed) {
      checkpoint.confirmed = true;
      checkpoint.confirmedAt = at;
      // `lastUpdateAt` stays: it tells spectators how fresh the GPS data is, and a tap on a button is not GPS data.
      await this.repo.update(record);
    }
    return { ok: true, checkpoint };
  }

  /** Undo a confirmation made by mistake. Not confirmed already: nothing to do, still ok. */
  async clearCheckpointConfirmation(runnerId: string, sessionId: string, checkpointId: string, now: number): Promise<SessionResult<{ checkpoint: CheckpointData }>> {
    const record = await this.owned(runnerId, sessionId);
    if (!record) return NOT_FOUND;
    if (record.endedAt !== undefined) return { ok: false, error: 'ENDED', message: 'Buổi chạy đã kết thúc.' };
    const checkpoint = record.checkpoints.find((c) => c.id === checkpointId);
    if (!checkpoint) return CHECKPOINT_NOT_FOUND;
    if (checkpoint.confirmed) {
      delete checkpoint.confirmed;
      delete checkpoint.confirmedAt;
      // `lastUpdateAt` stays: it tells spectators how fresh the GPS data is, and a tap on a button is not GPS data.
      await this.repo.update(record);
    }
    return { ok: true, checkpoint };
  }

  /** One of the Runner's own runs with its progress samples, to look back on it (pace per km is worked out by geo-core on the page). */
  /** One own run for the result page: its samples, and the route and checkpoints so the phone or web can draw it. */
  async getResult(
    runnerId: string,
    sessionId: string,
  ): Promise<
    SessionResult<{ session: SessionSummary; routeName?: string; samples: SampleData[]; route: RouteData; checkpoints: CheckpointData[]; import?: ImportInfo; metrics?: MetricData[] }>
  > {
    const record = await this.owned(runnerId, sessionId);
    if (!record) return NOT_FOUND;
    return {
      ok: true,
      session: summary(record),
      ...(record.route.name ? { routeName: record.route.name } : {}),
      samples: record.samples,
      route: record.route,
      checkpoints: record.checkpoints,
      // Heart rate and cadence: the owner's own result only (this method is owner-only).
      ...(record.import ? { import: record.import, metrics: record.metrics ?? [] } : {}),
    };
  }

  /**
   * A finished run added afterwards from a watch file (label FILE). Never twice: a run of the Runner's starting within
   * `duplicateWindowMs` is the same run, reported as DUPLICATE, unless `replaceSessionId` names it (then it is
   * replaced). `race` (already checked by the races module) links the run to a race that had none.
   */
  async importRun(
    runnerId: string,
    raw: unknown,
    now: number,
    race?: { id: string; name: string },
  ): Promise<SessionResult<{ session: SessionSummary }> | { ok: false; error: 'DUPLICATE'; message: string; duplicate: DuplicateRun }> {
    const parsed = parseImportInput(raw, this.config, now);
    if (!parsed.ok) return { ok: false, error: 'INVALID_INPUT', message: parsed.message };
    const input = parsed.value;
    const replaceId = typeof (raw as Record<string, unknown>)['replaceSessionId'] === 'string' ? ((raw as Record<string, unknown>)['replaceSessionId'] as string) : undefined;
    const same = (await this.repo.listByRunner(runnerId)).filter((s) => Math.abs(s.startedAt - input.startedAt) <= this.config.duplicateWindowMs);
    for (const dup of same) {
      if (dup.id !== replaceId) {
        return {
          ok: false,
          error: 'DUPLICATE',
          message: 'Buổi chạy này đã có trong Lịch sử.',
          duplicate: { id: dup.id, startedAt: dup.startedAt, ...(dup.raceName ? { raceName: dup.raceName } : {}), ...(dup.raceId ? { raceId: dup.raceId } : {}) },
        };
      }
    }
    if (replaceId && same.some((s) => s.id === replaceId)) {
      const removed = await this.deleteSession(runnerId, replaceId);
      if (!removed.ok) return removed;
    }
    const last = input.samples[input.samples.length - 1]!;
    const raceName = race?.name ?? input.name;
    const record: SessionRecord = {
      id: this.newId(),
      runnerId,
      ...(raceName ? { raceName } : {}),
      route: input.route,
      checkpoints: [],
      startedAt: input.startedAt,
      endedAt: last.time,
      ...(race ? { raceId: race.id } : {}),
      startedBy: 'IMPORT',
      samples: input.samples,
      lastUpdateAt: last.time,
      source: 'FILE',
      import: input.info,
      metrics: input.metrics,
    };
    await this.repo.insert(record);
    return { ok: true, session: summary(record) };
  }

  /**
   * The app measured badly (pace off, GPS lost): the Runner puts the watch's numbers in its place (owner's decision
   * 14/12/2026). The run keeps its id, so its race, cheers, signatures and links stay; its numbers become the file's
   * (label FILE). Only an app run that ended, and only a file of the same day along the same route.
   */
  async replaceWithFile(runnerId: string, sessionId: string, raw: unknown, now: number): Promise<SessionResult<{ session: SessionSummary }>> {
    const record = await this.owned(runnerId, sessionId);
    if (!record) return NOT_FOUND;
    if (record.endedAt === undefined) return { ok: false, error: 'LIVE', message: 'Buổi chạy đang diễn ra. Hãy kết thúc trước.' };
    if (record.source === 'GPS') return { ok: false, error: 'NOT_APP_RUN', message: 'Buổi chạy tự do không có tuyến để so với file. Hãy thêm file như một buổi đã chạy: máy sẽ hỏi thay buổi này.' };
    if ((record.source ?? 'APP') !== 'APP') return { ok: false, error: 'NOT_APP_RUN', message: 'Buổi này đã lấy số liệu từ file.' };
    const parsed = parseImportInput(raw, this.config, now);
    if (!parsed.ok) return { ok: false, error: 'INVALID_INPUT', message: parsed.message };
    const input = parsed.value;
    if (dayIn(input.startedAt, FILE_MATCH.timeZone) !== dayIn(record.startedAt, FILE_MATCH.timeZone)) {
      return { ok: false, error: 'NOT_SAME_DAY', message: 'File này không cùng ngày với buổi chạy.' };
    }
    if (input.route.points.length < FILE_MATCH.minPoints) {
      return { ok: false, error: 'NO_POSITIONS', message: 'File này không có vị trí GPS, nên không kiểm được tuyến.' };
    }
    if (shareNearRoute(input.route.points, record.route.points, FILE_MATCH.nearMeters) < FILE_MATCH.minShare) {
      return { ok: false, error: 'OFF_ROUTE', message: 'File này không chạy theo tuyến của buổi chạy.' };
    }
    const last = input.samples[input.samples.length - 1]!;
    const next: SessionRecord = {
      id: record.id,
      runnerId,
      ...(record.raceName ? { raceName: record.raceName } : {}),
      route: { ...input.route, ...(record.route.name ? { name: record.route.name } : {}) },
      checkpoints: [],
      startedAt: input.startedAt,
      endedAt: last.time,
      ...(record.raceId ? { raceId: record.raceId } : {}),
      startedBy: 'IMPORT',
      samples: input.samples,
      lastUpdateAt: last.time,
      source: 'FILE',
      import: input.info,
      metrics: input.metrics,
    };
    await this.repo.replaceRun(next);
    return { ok: true, session: summary(next) };
  }

  /** Whether the Runner's race already has a run (a race holds one run at most). */
  async hasRunForRace(runnerId: string, raceId: string): Promise<boolean> {
    return (await this.repo.listByRunner(runnerId)).some((s) => s.raceId === raceId);
  }

  async listForRunner(runnerId: string): Promise<SessionSummary[]> {
    return (await this.repo.listByRunner(runnerId)).map(summary);
  }

  /** For share links: who owns the session and when it ended. */
  async getSession(sessionId: string): Promise<SessionInfo | undefined> {
    const r = await this.find(sessionId);
    return r && { id: r.id, runnerId: r.runnerId, ...(r.raceId ? { raceId: r.raceId } : {}), ...(r.endedAt !== undefined ? { endedAt: r.endedAt } : {}) };
  }

  /** The run a race became, with its samples; undefined while the race has not started. */
  async findByRace(runnerId: string, raceId: string): Promise<SessionRecord | undefined> {
    const found = (await this.repo.listByRunner(runnerId)).find((s) => s.raceId === raceId);
    return found && this.find(found.id);
  }

  /** The Runner's live session, else the one that ended last. Used by "all sessions" links. */
  async currentOrLatestOf(runnerId: string): Promise<SessionRecord | undefined> {
    const all = await this.repo.listByRunner(runnerId);
    const current = all.find((s) => s.endedAt === undefined) ?? all.at(-1);
    // The list may leave samples out; the full record has them.
    return current && this.find(current.id);
  }

  /** Other modules (messages) clean up after a delete here; Postgres also cascades, memory does not. */
  onDelete(listener: (id: string, runnerId: string) => Promise<void>): void {
    this.deleteListeners.push(listener);
  }

  async getRecord(sessionId: string): Promise<SessionRecord | undefined> {
    return this.find(sessionId);
  }

  /** A run the Runner no longer wants: gone with its samples. A live run must be ended first. */
  async deleteSession(runnerId: string, sessionId: string): Promise<SessionResult<object>> {
    const record = await this.owned(runnerId, sessionId);
    if (!record) return NOT_FOUND;
    if (record.endedAt === undefined) return { ok: false, error: 'LIVE', message: 'Buổi chạy đang diễn ra. Hãy kết thúc trước khi xoá.' };
    await this.repo.delete(sessionId);
    for (const listener of this.deleteListeners) await listener(sessionId, runnerId);
    return { ok: true };
  }

  async deleteAllOf(runnerId: string): Promise<void> {
    await this.repo.deleteByRunner(runnerId);
  }

  private async find(id: string): Promise<SessionRecord | undefined> {
    const r = await this.repo.findById(id);
    return r && withFreePath(r);
  }

  private async owned(runnerId: string, sessionId: string): Promise<SessionRecord | undefined> {
    const r = await this.find(sessionId);
    return r && r.runnerId === runnerId ? r : undefined;
  }
}
