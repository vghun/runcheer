import type { Db } from '../db/db.js';
import type { IntervalSet, TrainingRepository, WorkoutRecord } from './types.js';

interface Row {
  id: string;
  runner_id: string;
  date: string;
  type: WorkoutRecord['type'];
  distance_m: number | null;
  duration_s: number | null;
  target_pace_s: number | null;
  notes: string | null;
  status: WorkoutRecord['status'];
  intervals: IntervalSet | null;
  created_at: string | number;
  updated_at: string | number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const toRecord = (r: Row): WorkoutRecord => ({
  id: r.id,
  runnerId: r.runner_id,
  date: r.date,
  type: r.type,
  ...(r.distance_m !== null ? { distanceMeters: r.distance_m } : {}),
  ...(r.duration_s !== null ? { durationSeconds: r.duration_s } : {}),
  ...(r.target_pace_s !== null ? { targetPaceSecondsPerKm: r.target_pace_s } : {}),
  ...(r.notes !== null ? { notes: r.notes } : {}),
  status: r.status,
  ...(r.intervals ? { intervals: r.intervals } : {}),
  createdAt: Number(r.created_at),
  updatedAt: Number(r.updated_at),
});

const values = (r: WorkoutRecord) => [
  r.id,
  r.runnerId,
  r.date,
  r.type,
  r.distanceMeters ?? null,
  r.durationSeconds ?? null,
  r.targetPaceSecondsPerKm ?? null,
  r.notes ?? null,
  r.status,
  r.intervals ? JSON.stringify(r.intervals) : null,
  r.createdAt,
  r.updatedAt,
];

/** Workouts in Postgres (table `training_workouts`, migration 006). The date is kept as text YYYY-MM-DD. */
export class PgTrainingRepository implements TrainingRepository {
  constructor(private readonly db: Db) {}

  async insert(r: WorkoutRecord): Promise<void> {
    await this.db.query(
      `insert into training_workouts (id, runner_id, date, type, distance_m, duration_s, target_pace_s, notes, status, intervals, created_at, updated_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12)`,
      values(r),
    );
  }

  async update(r: WorkoutRecord): Promise<void> {
    await this.db.query(
      `update training_workouts set date=$3, type=$4, distance_m=$5, duration_s=$6, target_pace_s=$7, notes=$8, status=$9, intervals=$10::jsonb, updated_at=$11
       where id=$1 and runner_id=$2`,
      [...values(r).slice(0, 10), r.updatedAt],
    );
  }

  async findById(id: string): Promise<WorkoutRecord | undefined> {
    if (!UUID.test(id)) return undefined;
    const { rows } = await this.db.query<Row>('select * from training_workouts where id=$1', [id]);
    return rows[0] && toRecord(rows[0]);
  }

  async listByRunner(runnerId: string, from: string, to: string): Promise<WorkoutRecord[]> {
    const { rows } = await this.db.query<Row>(
      'select * from training_workouts where runner_id=$1 and date between $2 and $3 order by date, created_at',
      [runnerId, from, to],
    );
    return rows.map(toRecord);
  }

  async countByRunner(runnerId: string): Promise<number> {
    const { rows } = await this.db.query<{ n: string | number }>('select count(*) as n from training_workouts where runner_id=$1', [runnerId]);
    return Number(rows[0]?.n ?? 0);
  }

  async delete(id: string): Promise<void> {
    if (UUID.test(id)) await this.db.query('delete from training_workouts where id=$1', [id]);
  }

  async deleteByRunner(runnerId: string): Promise<void> {
    await this.db.query('delete from training_workouts where runner_id=$1', [runnerId]);
  }
}
