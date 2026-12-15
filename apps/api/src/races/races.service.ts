import type { SessionsService } from '../sessions/sessions.service.js';
import type { SessionRecord, SessionsConfig, StartedBy } from '../sessions/types.js';
import { DEFAULT_SESSIONS_CONFIG } from '../sessions/sessions.service.js';
import { parseStartInput } from '../sessions/validate.js';
import type { ShareLinksService } from '../share-links/share-links.service.js';
import type { RaceDirectory } from '../share-links/types.js';
import type { EventDistance, RaceDetail, RaceKindInfo, RaceRecord, RaceRepository, RacesConfig, RaceStatus, RaceSummary } from './types.js';

export const DEFAULT_RACES_CONFIG: RacesConfig = {
  clockSkewMs: 60_000,
  maxStartDelayMs: 24 * 3_600_000,
  maxScheduledInPastMs: 24 * 3_600_000,
  maxScheduledAheadMs: 2 * 365 * 24 * 3_600_000,
};

export type RaceError = 'INVALID_INPUT' | 'NOT_FOUND' | 'STARTED' | 'LIVE' | 'ALREADY_LIVE';
export type RaceResult<T> = ({ ok: true } & T) | { ok: false; error: RaceError; message: string };

const NOT_FOUND = { ok: false, error: 'NOT_FOUND', message: 'Không tìm thấy race.' } as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const invalid = (message: string) => ({ ok: false, error: 'INVALID_INPUT', message }) as const;

const KIND_KEYS = ['kind', 'eventDistance', 'eventMeters', 'bib'] as const;
const EVENT_DISTANCES: readonly EventDistance[] = ['5K', '10K', 'HALF', 'FULL', 'OTHER'];
/** Proposed limits. */
const MAX_BIB_LENGTH = 20;
const OTHER_METERS = { min: 100, max: 300_000 };

/**
 * `{ kind, eventDistance?, eventMeters?, bib? }`: a race ("Giải chạy") has a registered distance (OTHER with its own
 * meters) and maybe a bib; a training run has none of these. Undefined: nothing about the kind was sent.
 */
export function parseKindInfo(raw: Record<string, unknown>): { ok: true; value?: RaceKindInfo } | { ok: false; error: 'INVALID_INPUT'; message: string } {
  if (!KIND_KEYS.some((k) => raw[k] !== undefined)) return { ok: true };
  const kind = raw['kind'];
  if (kind === 'TRAINING') return { ok: true, value: { kind } };
  if (kind !== 'EVENT') return invalid('Chọn "Giải chạy" hoặc "Buổi tập có người theo dõi".');
  const distance = raw['eventDistance'];
  if (typeof distance !== 'string' || !EVENT_DISTANCES.includes(distance as EventDistance)) return invalid('Chọn cự ly đăng ký của giải.');
  const value: RaceKindInfo = { kind, eventDistance: distance as EventDistance };
  if (distance === 'OTHER') {
    const m = raw['eventMeters'];
    if (!isNum(m) || m < OTHER_METERS.min || m > OTHER_METERS.max) return invalid('Cự ly đăng ký cần từ 0,1 đến 300 km.');
    value.eventMeters = Math.round(m);
  }
  const bib = raw['bib'];
  if (bib !== undefined && bib !== null && bib !== '') {
    if (typeof bib !== 'string' || bib.trim().length === 0 || bib.trim().length > MAX_BIB_LENGTH) return invalid(`Số BIB tối đa ${MAX_BIB_LENGTH} ký tự.`);
    value.bib = bib.trim();
  }
  return { ok: true, value };
}

const setKindInfo = (record: RaceRecord, info: RaceKindInfo) => {
  for (const k of KIND_KEYS) delete record[k];
  Object.assign(record, info);
};

/**
 * FR-063 races. A race is planned ahead (name, scheduled time, route); the phone downloads it and starts it,
 * by hand or on its own from GPS ("Sẵn sàng"). The phone picks the run's id and start time, so a start made
 * offline can be sent later, and sending it twice is safe. The server does no route math (CLAUDE.md rule 6).
 */
export class RacesService implements RaceDirectory {
  private readonly deleteListeners: Array<(id: string, runnerId: string) => Promise<void>> = [];
  private readonly config: RacesConfig;
  private readonly limits: SessionsConfig;

  constructor(
    private readonly repo: RaceRepository,
    private readonly sessions: SessionsService,
    private readonly links: ShareLinksService,
    private readonly newId: () => string,
    config: Partial<RacesConfig> = {},
    limits: Partial<SessionsConfig> = {},
  ) {
    this.config = { ...DEFAULT_RACES_CONFIG, ...config };
    this.limits = { ...DEFAULT_SESSIONS_CONFIG, ...limits };
  }

  async create(runnerId: string, raw: unknown, now: number): Promise<RaceResult<{ race: RaceDetail }>> {
    if (!isObj(raw)) return invalid('Dữ liệu không hợp lệ.');
    const name = this.parseName(raw['name']);
    if (!name) return invalid('Tên race cần từ 1 đến 200 ký tự.');
    const scheduled = this.parseScheduled(raw['scheduledStartAt'], now);
    if (!scheduled.ok) return scheduled;
    const route = parseStartInput({ route: raw['route'], checkpoints: raw['checkpoints'] }, this.limits);
    if (!route.ok) return invalid(route.message);
    // Without a kind (an app built before 14/12/2026): an unclassified race, asked about later.
    const kind = parseKindInfo(raw);
    if (!kind.ok) return kind;
    const record: RaceRecord = {
      id: this.newId(),
      runnerId,
      name,
      scheduledStartAt: scheduled.value,
      route: route.value.route,
      checkpoints: route.value.checkpoints,
      createdAt: now,
      updatedAt: now,
      ...(kind.value ?? {}),
    };
    await this.repo.insert(record);
    return { ok: true, race: await this.detail(record) };
  }

  /**
   * Name, time, route and kind can change until the race starts. Route and checkpoints are sent together.
   * One exception: a race made before kinds existed may be given its kind once, even after it was run.
   */
  async update(runnerId: string, raceId: string, raw: unknown, now: number): Promise<RaceResult<{ race: RaceDetail }>> {
    const record = await this.owned(runnerId, raceId);
    if (!record) return NOT_FOUND;
    if (!isObj(raw)) return invalid('Dữ liệu không hợp lệ.');
    const kind = parseKindInfo(raw);
    if (!kind.ok) return kind;
    if (await this.sessions.findByRace(runnerId, raceId)) {
      const onlyKind = kind.value !== undefined && Object.keys(raw).every((k) => (KIND_KEYS as readonly string[]).includes(k));
      if (!onlyKind || record.kind !== undefined) return { ok: false, error: 'STARTED', message: 'Race đã bắt đầu, không sửa được nữa.' };
      setKindInfo(record, kind.value!);
      record.updatedAt = now;
      await this.repo.update(record);
      return { ok: true, race: await this.detail(record) };
    }
    if (kind.value) setKindInfo(record, kind.value);
    if (raw['name'] !== undefined) {
      const name = this.parseName(raw['name']);
      if (!name) return invalid('Tên race cần từ 1 đến 200 ký tự.');
      record.name = name;
    }
    if (raw['scheduledStartAt'] !== undefined) {
      const scheduled = this.parseScheduled(raw['scheduledStartAt'], now);
      if (!scheduled.ok) return scheduled;
      record.scheduledStartAt = scheduled.value;
    }
    if (raw['route'] !== undefined) {
      const route = parseStartInput({ route: raw['route'], checkpoints: raw['checkpoints'] }, this.limits);
      if (!route.ok) return invalid(route.message);
      record.route = route.value.route;
      record.checkpoints = route.value.checkpoints;
    }
    record.updatedAt = now;
    await this.repo.update(record);
    return { ok: true, race: await this.detail(record) };
  }

  async list(runnerId: string): Promise<RaceSummary[]> {
    const races = await this.repo.listByRunner(runnerId);
    const runs = await this.sessions.listForRunner(runnerId);
    const live = await this.liveRaceLinks(runnerId);
    return races.map((r) => {
      const run = runs.find((s) => s.raceId === r.id);
      return this.summary(r, run, live.has(r.id));
    });
  }

  async get(runnerId: string, raceId: string): Promise<RaceResult<{ race: RaceDetail }>> {
    const record = await this.owned(runnerId, raceId);
    return record ? { ok: true, race: await this.detail(record) } : NOT_FOUND;
  }

  /**
   * FR-067 (part): delete a race with everything about it: its links, and its run (positions, pace), as the
   * owner decided (12/12/2026). A race whose run is live cannot be deleted: end the run first.
   */
  async delete(runnerId: string, raceId: string, _now: number): Promise<RaceResult<object>> {
    const record = await this.owned(runnerId, raceId);
    if (!record) return NOT_FOUND;
    const run = await this.sessions.findByRace(runnerId, raceId);
    if (run && run.endedAt === undefined) return { ok: false, error: 'LIVE', message: 'Race đang chạy. Hãy kết thúc buổi chạy trước khi xoá.' };
    await this.links.deleteLinksFor(runnerId, { raceId });
    if (run) {
      await this.links.deleteLinksFor(runnerId, { sessionId: run.id });
      await this.sessions.deleteSession(runnerId, run.id);
    }
    await this.repo.delete(raceId);
    for (const listener of this.deleteListeners) await listener(raceId, runnerId);
    return { ok: true };
  }

  /**
   * The race becomes a live run. Body: `{ sessionId, startedAt, startedBy }` chosen on the phone.
   * Sending the same start again (a retry after a lost reply) returns the same run.
   */
  async start(runnerId: string, raceId: string, raw: unknown, now: number): Promise<RaceResult<{ race: RaceDetail }>> {
    const record = await this.owned(runnerId, raceId);
    if (!record) return NOT_FOUND;
    if (!isObj(raw)) return invalid('Dữ liệu không hợp lệ.');
    const sessionId = raw['sessionId'];
    const startedAt = raw['startedAt'];
    const startedBy = raw['startedBy'];
    if (typeof sessionId !== 'string' || !UUID.test(sessionId)) return invalid('Mã buổi chạy không hợp lệ.');
    if (startedBy !== 'AUTO_GPS' && startedBy !== 'MANUAL') return invalid('Cách bắt đầu không hợp lệ.');
    if (!isNum(startedAt) || startedAt > now + this.config.clockSkewMs || startedAt < now - this.config.maxStartDelayMs) {
      return invalid('Thời điểm bắt đầu không hợp lệ.');
    }

    const existing = await this.sessions.findByRace(runnerId, raceId);
    if (existing) {
      if (existing.id === sessionId) return { ok: true, race: await this.detail(record, existing) };
      return { ok: false, error: 'STARTED', message: 'Race đã bắt đầu trên một thiết bị khác.' };
    }
    if (await this.sessions.getSession(sessionId)) return invalid('Mã buổi chạy đã được dùng.');

    const started = await this.sessions.start(
      runnerId,
      { raceName: record.name, route: record.route, checkpoints: record.checkpoints },
      now,
      { id: sessionId, startedAt: Math.round(startedAt), raceId, startedBy: startedBy as StartedBy },
    );
    if (!started.ok) {
      return started.error === 'ALREADY_LIVE' ? { ok: false, error: 'ALREADY_LIVE', message: started.message } : invalid(started.message);
    }
    return { ok: true, race: await this.detail(record) };
  }

  /**
   * Which race an imported run (from a watch file) goes to, checked before the sessions module stores it: the Runner's
   * own race, already past its start, without a run yet (or whose run is the one being replaced). No `raceId`: none.
   */
  async raceForImport(runnerId: string, raw: unknown, now: number): Promise<RaceResult<{ race?: { id: string; name: string } }>> {
    if (!isObj(raw)) return invalid('Dữ liệu không hợp lệ.');
    const raceId = raw['raceId'];
    if (raceId === undefined || raceId === null) return { ok: true };
    if (typeof raceId !== 'string' || !UUID.test(raceId)) return NOT_FOUND;
    const record = await this.owned(runnerId, raceId);
    if (!record) return NOT_FOUND;
    if (record.scheduledStartAt > now) return invalid('Race này chưa tới giờ xuất phát.');
    const existing = await this.sessions.findByRace(runnerId, raceId);
    if (existing && existing.id !== raw['replaceSessionId']) return { ok: false, error: 'STARTED', message: 'Race này đã có buổi chạy.' };
    return { ok: true, race: { id: record.id, name: record.name } };
  }

  /** For share links: who owns a race. */
  async getRaceOwner(raceId: string): Promise<string | undefined> {
    return (await this.repo.findById(raceId))?.runnerId;
  }

  /** Other modules (messages) clean up after a delete here; Postgres also cascades, memory does not. */
  onDelete(listener: (id: string, runnerId: string) => Promise<void>): void {
    this.deleteListeners.push(listener);
  }

  async getRecord(raceId: string): Promise<RaceRecord | undefined> {
    return this.repo.findById(raceId);
  }

  async deleteAllOf(runnerId: string): Promise<void> {
    await this.repo.deleteByRunner(runnerId);
  }

  private parseName(v: unknown): string | undefined {
    return typeof v === 'string' && v.trim().length > 0 && v.trim().length <= 200 ? v.trim() : undefined;
  }

  private parseScheduled(v: unknown, now: number): { ok: true; value: number } | { ok: false; error: 'INVALID_INPUT'; message: string } {
    if (!isNum(v) || v < now - this.config.maxScheduledInPastMs || v > now + this.config.maxScheduledAheadMs) {
      return invalid('Giờ xuất phát không hợp lệ.');
    }
    return { ok: true, value: Math.round(v) };
  }

  private async liveRaceLinks(runnerId: string): Promise<Set<string>> {
    const ids = new Set<string>();
    for (const l of await this.links.listLinks(runnerId)) if (l.status === 'ACTIVE' && l.scope.kind === 'RACE') ids.add(l.scope.raceId);
    return ids;
  }

  private summary(r: RaceRecord, run: { id: string; startedAt: number; endedAt?: number; startedBy?: StartedBy } | undefined, shared: boolean): RaceSummary {
    const status: RaceStatus = run ? (run.endedAt === undefined ? 'LIVE' : 'FINISHED') : shared ? 'SHARED' : 'DRAFT';
    return {
      id: r.id,
      name: r.name,
      scheduledStartAt: r.scheduledStartAt,
      status,
      ...(run ? { sessionId: run.id, startedAt: run.startedAt, ...(run.startedBy ? { startedBy: run.startedBy } : {}) } : {}),
      createdAt: r.createdAt,
      ...(r.kind ? { kind: r.kind } : {}),
      ...(r.eventDistance ? { eventDistance: r.eventDistance } : {}),
      ...(r.eventMeters !== undefined ? { eventMeters: r.eventMeters } : {}),
      ...(r.bib ? { bib: r.bib } : {}),
    };
  }

  private async detail(r: RaceRecord, knownRun?: SessionRecord): Promise<RaceDetail> {
    const run = knownRun ?? (await this.sessions.findByRace(r.runnerId, r.id));
    const shared = (await this.liveRaceLinks(r.runnerId)).has(r.id);
    return { ...this.summary(r, run, shared), route: r.route, checkpoints: r.checkpoints };
  }

  private async owned(runnerId: string, raceId: string): Promise<RaceRecord | undefined> {
    const r = await this.repo.findById(raceId);
    return r && r.runnerId === runnerId ? r : undefined;
  }
}
