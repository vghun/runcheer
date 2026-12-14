import { daysBetween, isIsoDate, isObj } from './validate.js';
import type { WorkoutStatus } from './types.js';

/**
 * Personal plan (owner request 14/12/2026): days the Runner pasted for themself, written like a coach's plan
 * (geo-core `parsePlan` on web and app). Same shape as geo-core `PersonalPlanDay`.
 */
export interface PlanDayRecord {
  id: string;
  runnerId: string;
  /** YYYY-MM-DD, the Runner's calendar day. */
  date: string;
  title: string;
  detail: string;
  plannedKm?: number;
  status: WorkoutStatus;
  createdAt: number;
  updatedAt: number;
}
export type PersonalPlanDay = Omit<PlanDayRecord, 'runnerId'>;

export interface PlanDaysRepository {
  insertMany(records: PlanDayRecord[]): Promise<void>;
  update(record: PlanDayRecord): Promise<void>;
  findById(id: string): Promise<PlanDayRecord | undefined>;
  /** Days from..to inclusive, by date then creation. */
  listByRunner(runnerId: string, from: string, to: string): Promise<PlanDayRecord[]>;
  countByRunner(runnerId: string): Promise<number>;
  delete(id: string): Promise<void>;
  /** "Thay các ngày đã dán trước": the Runner's pasted days on these dates. */
  deleteOnDates(runnerId: string, dates: string[]): Promise<void>;
  deleteByRunner(runnerId: string): Promise<void>;
}

/** Proposed limits, not approved by the owner; title, detail, km and days per paste match geo-core `DEFAULT_PLAN_LIMITS`. */
export interface PlanDaysConfig {
  maxTitleLength: number;
  maxDetailLength: number;
  maxPlannedKm: number;
  maxDaysPerPaste: number;
  maxRangeDays: number;
  maxDaysPerRunner: number;
}
export const DEFAULT_PLAN_DAYS_CONFIG: PlanDaysConfig = {
  maxTitleLength: 40,
  maxDetailLength: 1000,
  maxPlannedKm: 200,
  maxDaysPerPaste: 62,
  maxRangeDays: 62,
  maxDaysPerRunner: 3000,
};

export type PlanDaysError = 'INVALID_INPUT' | 'NOT_FOUND' | 'LIMIT';
export type PlanDaysResult<T> = ({ ok: true } & T) | { ok: false; error: PlanDaysError; message: string };

const NOT_FOUND = { ok: false, error: 'NOT_FOUND', message: 'Không tìm thấy bài tập.' } as const;
const invalid = (message: string) => ({ ok: false, error: 'INVALID_INPUT', message }) as const;
const STATUSES: readonly WorkoutStatus[] = ['PLANNED', 'DONE', 'SKIPPED'];
const view = ({ runnerId: _owner, ...d }: PlanDayRecord): PersonalPlanDay => d;

/** Every call is scoped to the signed-in Runner: another Runner's day answers "not found". */
export class PlanDaysService {
  private readonly config: PlanDaysConfig;
  constructor(
    private readonly repo: PlanDaysRepository,
    private readonly newId: () => string,
    config: Partial<PlanDaysConfig> = {},
  ) {
    this.config = { ...DEFAULT_PLAN_DAYS_CONFIG, ...config };
  }

  async list(runnerId: string, from: string, to: string): Promise<PersonalPlanDay[]> {
    if (!isIsoDate(from) || !isIsoDate(to)) return [];
    const span = daysBetween(from, to);
    if (span < 0 || span > this.config.maxRangeDays) return [];
    return (await this.repo.listByRunner(runnerId, from, to)).map(view);
  }

  /** Adds the pasted days. With `replace`, the days pasted before on the same dates go first. */
  async add(runnerId: string, raw: unknown, now: number): Promise<PlanDaysResult<{ days: PersonalPlanDay[] }>> {
    if (!isObj(raw) || !Array.isArray(raw['days'])) return invalid('Cần danh sách ngày.');
    const list = raw['days'] as unknown[];
    if (list.length === 0) return invalid('Chưa có ngày nào.');
    if (list.length > this.config.maxDaysPerPaste) return invalid(`Mỗi lần tối đa ${this.config.maxDaysPerPaste} ngày.`);
    const days: Array<Omit<PlanDayRecord, 'id' | 'runnerId' | 'status' | 'createdAt' | 'updatedAt'>> = [];
    for (const [i, d] of list.entries()) {
      const r = this.readDay(d);
      if (typeof r === 'string') return invalid(`Ngày thứ ${i + 1}: ${r}`);
      days.push(r);
    }
    if (new Set(days.map((d) => d.date)).size !== days.length) return invalid('Có hai ngày trùng nhau.');
    const replace = raw['replace'] === true;
    if (replace) await this.repo.deleteOnDates(runnerId, days.map((d) => d.date));
    if ((await this.repo.countByRunner(runnerId)) + days.length > this.config.maxDaysPerRunner)
      return { ok: false, error: 'LIMIT', message: `Tối đa ${this.config.maxDaysPerRunner} ngày tự đặt.` };
    const records = days.map((d, i): PlanDayRecord => ({ ...d, id: this.newId(), runnerId, status: 'PLANNED', createdAt: now + i, updatedAt: now + i }));
    await this.repo.insertMany(records);
    return { ok: true, days: records.map(view) };
  }

  /** Change the day, name, description or km, or mark done / skipped (`{status}`). */
  async update(runnerId: string, id: string, raw: unknown, now: number): Promise<PlanDaysResult<{ day: PersonalPlanDay }>> {
    const found = await this.owned(runnerId, id);
    if (!found) return NOT_FOUND;
    if (!isObj(raw)) return invalid('Dữ liệu không hợp lệ.');
    if ('status' in raw && !STATUSES.includes(raw['status'] as WorkoutStatus)) return invalid('Trạng thái không hợp lệ.');
    const merged = this.readDay({
      date: 'date' in raw ? raw['date'] : found.date,
      title: 'title' in raw ? raw['title'] : found.title,
      detail: 'detail' in raw ? raw['detail'] : found.detail,
      plannedKm: 'plannedKm' in raw ? raw['plannedKm'] : found.plannedKm,
    });
    if (typeof merged === 'string') return invalid(merged);
    const next: PlanDayRecord = {
      id: found.id,
      runnerId,
      ...merged,
      status: 'status' in raw ? (raw['status'] as WorkoutStatus) : found.status,
      createdAt: found.createdAt,
      updatedAt: now,
    };
    await this.repo.update(next);
    return { ok: true, day: view(next) };
  }

  async delete(runnerId: string, id: string): Promise<PlanDaysResult<object>> {
    if (!(await this.owned(runnerId, id))) return NOT_FOUND;
    await this.repo.delete(id);
    return { ok: true };
  }

  async deleteAllOf(runnerId: string): Promise<void> {
    await this.repo.deleteByRunner(runnerId);
  }

  private async owned(runnerId: string, id: string): Promise<PlanDayRecord | undefined> {
    const r = await this.repo.findById(id);
    return r && r.runnerId === runnerId ? r : undefined;
  }

  /** Same checks as geo-core `validatePlanDay` (and the coach's plan). Returns the message when a day is not valid. */
  private readDay(raw: unknown): Omit<PlanDayRecord, 'id' | 'runnerId' | 'status' | 'createdAt' | 'updatedAt'> | string {
    if (!isObj(raw)) return 'Dữ liệu ngày không hợp lệ.';
    const { date, title, detail, plannedKm } = raw;
    if (!isIsoDate(date)) return 'Ngày không hợp lệ.';
    const t = typeof title === 'string' ? title.trim() : '';
    if (!t) return 'Thiếu tên bài.';
    if (t.length > this.config.maxTitleLength) return `Tên bài dài quá ${this.config.maxTitleLength} ký tự.`;
    if (detail !== undefined && detail !== null && typeof detail !== 'string') return 'Mô tả không hợp lệ.';
    const d = typeof detail === 'string' ? detail.trim() : '';
    if (d.length > this.config.maxDetailLength) return `Mô tả dài quá ${this.config.maxDetailLength} ký tự.`;
    if (plannedKm !== undefined && plannedKm !== null) {
      if (typeof plannedKm !== 'number' || !Number.isFinite(plannedKm) || plannedKm < 0) return 'Số km không hợp lệ.';
      if (plannedKm > this.config.maxPlannedKm) return `Số km lớn quá ${this.config.maxPlannedKm}.`;
    }
    return { date, title: t, detail: d, ...(typeof plannedKm === 'number' ? { plannedKm: Math.round(plannedKm * 100) / 100 } : {}) };
  }
}

const copy = (r: PlanDayRecord): PlanDayRecord => structuredClone(r);

/** For tests and local runs. */
export class InMemoryPlanDaysRepository implements PlanDaysRepository {
  private readonly byId = new Map<string, PlanDayRecord>();
  async insertMany(records: PlanDayRecord[]) { for (const r of records) this.byId.set(r.id, copy(r)); }
  async update(r: PlanDayRecord) { if (this.byId.has(r.id)) this.byId.set(r.id, copy(r)); }
  async findById(id: string) { const r = this.byId.get(id); return r && copy(r); }
  async listByRunner(runnerId: string, from: string, to: string) {
    return [...this.byId.values()]
      .filter((r) => r.runnerId === runnerId && r.date >= from && r.date <= to)
      .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
      .map(copy);
  }
  async countByRunner(runnerId: string) { return [...this.byId.values()].filter((r) => r.runnerId === runnerId).length; }
  async delete(id: string) { this.byId.delete(id); }
  async deleteOnDates(runnerId: string, dates: string[]) {
    for (const [id, r] of this.byId) if (r.runnerId === runnerId && dates.includes(r.date)) this.byId.delete(id);
  }
  async deleteByRunner(runnerId: string) {
    for (const [id, r] of this.byId) if (r.runnerId === runnerId) this.byId.delete(id);
  }
}
