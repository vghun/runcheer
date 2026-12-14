import type { Db } from '../db/db.js';
import type { PlanDayRecord, PlanDaysRepository } from './plan-days.js';

interface Row {
  id: string;
  runner_id: string;
  date: string;
  title: string;
  detail: string;
  planned_km: string | number | null;
  status: PlanDayRecord['status'];
  created_at: string | number;
  updated_at: string | number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const toRecord = (r: Row): PlanDayRecord => ({
  id: r.id,
  runnerId: r.runner_id,
  date: r.date,
  title: r.title,
  detail: r.detail,
  ...(r.planned_km !== null ? { plannedKm: Number(r.planned_km) } : {}),
  status: r.status,
  createdAt: Number(r.created_at),
  updatedAt: Number(r.updated_at),
});

/** Pasted personal plan days in Postgres (table `personal_plan_days`, migration 011). */
export class PgPlanDaysRepository implements PlanDaysRepository {
  constructor(private readonly db: Db) {}

  async insertMany(records: PlanDayRecord[]): Promise<void> {
    if (records.length === 0) return;
    const params: unknown[] = [];
    const rows = records.map((r, i) => {
      params.push(r.id, r.runnerId, r.date, r.title, r.detail, r.plannedKm ?? null, r.status, r.createdAt, r.updatedAt);
      const b = i * 9;
      return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9})`;
    });
    await this.db.query(
      `insert into personal_plan_days (id, runner_id, date, title, detail, planned_km, status, created_at, updated_at) values ${rows.join(',')}`,
      params,
    );
  }

  async update(r: PlanDayRecord): Promise<void> {
    await this.db.query(
      'update personal_plan_days set date=$3, title=$4, detail=$5, planned_km=$6, status=$7, updated_at=$8 where id=$1 and runner_id=$2',
      [r.id, r.runnerId, r.date, r.title, r.detail, r.plannedKm ?? null, r.status, r.updatedAt],
    );
  }

  async findById(id: string): Promise<PlanDayRecord | undefined> {
    if (!UUID.test(id)) return undefined;
    const { rows } = await this.db.query<Row>('select * from personal_plan_days where id=$1', [id]);
    return rows[0] && toRecord(rows[0]);
  }

  async listByRunner(runnerId: string, from: string, to: string): Promise<PlanDayRecord[]> {
    const { rows } = await this.db.query<Row>('select * from personal_plan_days where runner_id=$1 and date between $2 and $3 order by date, created_at', [runnerId, from, to]);
    return rows.map(toRecord);
  }

  async countByRunner(runnerId: string): Promise<number> {
    const { rows } = await this.db.query<{ n: string | number }>('select count(*) as n from personal_plan_days where runner_id=$1', [runnerId]);
    return Number(rows[0]?.n ?? 0);
  }

  async delete(id: string): Promise<void> {
    if (UUID.test(id)) await this.db.query('delete from personal_plan_days where id=$1', [id]);
  }

  async deleteOnDates(runnerId: string, dates: string[]): Promise<void> {
    if (dates.length) await this.db.query('delete from personal_plan_days where runner_id=$1 and date = any($2::text[])', [runnerId, dates]);
  }

  async deleteByRunner(runnerId: string): Promise<void> {
    await this.db.query('delete from personal_plan_days where runner_id=$1', [runnerId]);
  }
}
