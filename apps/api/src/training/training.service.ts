import type { TrainingConfig, TrainingRepository, Workout, WorkoutRecord } from './types.js';
import { daysBetween, isIsoDate, parseWorkout } from './validate.js';

/** Proposed limits, not approved by the owner. */
export const DEFAULT_TRAINING_CONFIG: TrainingConfig = {
  maxDistanceMeters: 300_000,
  maxDurationSeconds: 24 * 3600,
  minPaceSecondsPerKm: 120,
  maxPaceSecondsPerKm: 20 * 60,
  maxNotesLength: 500,
  maxReps: 50,
  maxRepMeters: 10_000,
  maxRestSeconds: 30 * 60,
  maxRangeDays: 62,
  maxWorkoutsPerRunner: 3000,
};

export type TrainingError = 'INVALID_INPUT' | 'NOT_FOUND' | 'LIMIT';
export type TrainingResult<T> = ({ ok: true } & T) | { ok: false; error: TrainingError; message: string };

const NOT_FOUND = { ok: false, error: 'NOT_FOUND', message: 'Không tìm thấy buổi tập.' } as const;
const invalid = (message: string) => ({ ok: false, error: 'INVALID_INPUT', message }) as const;

const view = ({ runnerId: _owner, ...w }: WorkoutRecord): Workout => w;

/**
 * The Runner's own training plan. Every call is scoped to the signed-in Runner: another Runner's workout
 * answers "not found". The stored status is what the Runner set; a past PLANNED day is shown as missed by
 * the screens (geo-core `displayStatus`), never rewritten here.
 */
export class TrainingService {
  private readonly config: TrainingConfig;
  constructor(
    private readonly repo: TrainingRepository,
    private readonly newId: () => string,
    config: Partial<TrainingConfig> = {},
  ) {
    this.config = { ...DEFAULT_TRAINING_CONFIG, ...config };
  }

  async list(runnerId: string, from: unknown, to: unknown): Promise<TrainingResult<{ workouts: Workout[] }>> {
    if (!isIsoDate(from) || !isIsoDate(to)) return invalid('Cần khoảng ngày from và to dạng YYYY-MM-DD.');
    const span = daysBetween(from, to);
    if (span < 0 || span > this.config.maxRangeDays) return invalid(`Khoảng ngày tối đa ${this.config.maxRangeDays} ngày.`);
    return { ok: true, workouts: (await this.repo.listByRunner(runnerId, from, to)).map(view) };
  }

  async create(runnerId: string, raw: unknown, now: number): Promise<TrainingResult<{ workout: Workout }>> {
    const parsed = parseWorkout(raw, this.config);
    if (!parsed.ok) return invalid(parsed.message);
    if ((await this.repo.countByRunner(runnerId)) >= this.config.maxWorkoutsPerRunner)
      return { ok: false, error: 'LIMIT', message: `Tối đa ${this.config.maxWorkoutsPerRunner} buổi tập.` };
    const record: WorkoutRecord = { ...parsed.value, id: this.newId(), runnerId, createdAt: now, updatedAt: now };
    await this.repo.insert(record);
    return { ok: true, workout: view(record) };
  }

  /** Change any field, mark done or skipped (`{status}`), or move to another day. */
  async update(runnerId: string, id: string, raw: unknown, now: number): Promise<TrainingResult<{ workout: Workout }>> {
    const record = await this.owned(runnerId, id);
    if (!record) return NOT_FOUND;
    const parsed = parseWorkout(raw, this.config, record);
    if (!parsed.ok) return invalid(parsed.message);
    const next: WorkoutRecord = { id: record.id, runnerId, createdAt: record.createdAt, ...parsed.value, updatedAt: now };
    await this.repo.update(next);
    return { ok: true, workout: view(next) };
  }

  async delete(runnerId: string, id: string): Promise<TrainingResult<object>> {
    if (!(await this.owned(runnerId, id))) return NOT_FOUND;
    await this.repo.delete(id);
    return { ok: true };
  }

  async deleteAllOf(runnerId: string): Promise<void> {
    await this.repo.deleteByRunner(runnerId);
  }

  private async owned(runnerId: string, id: string): Promise<WorkoutRecord | undefined> {
    const record = await this.repo.findById(id);
    return record && record.runnerId === runnerId ? record : undefined;
  }
}
