import type { Db } from '../db/db.js';
import type { RaceRecord, RaceRepository } from './types.js';

interface Row {
  id: string;
  runner_id: string;
  name: string;
  scheduled_start_at: string | number;
  route: RaceRecord['route'];
  checkpoints: RaceRecord['checkpoints'];
  created_at: string | number;
  updated_at: string | number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const toRecord = (r: Row): RaceRecord => ({
  id: r.id,
  runnerId: r.runner_id,
  name: r.name,
  scheduledStartAt: Number(r.scheduled_start_at),
  route: r.route,
  checkpoints: r.checkpoints,
  createdAt: Number(r.created_at),
  updatedAt: Number(r.updated_at),
});

/** Races in Postgres (table `races`, migration 002). */
export class PgRaceRepository implements RaceRepository {
  constructor(private readonly db: Db) {}

  async insert(r: RaceRecord): Promise<void> {
    await this.db.query(
      'insert into races (id, runner_id, name, scheduled_start_at, route, checkpoints, created_at, updated_at) values ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8)',
      [r.id, r.runnerId, r.name, r.scheduledStartAt, JSON.stringify(r.route), JSON.stringify(r.checkpoints), r.createdAt, r.updatedAt],
    );
  }

  async update(r: RaceRecord): Promise<void> {
    await this.db.query(
      'update races set name=$2, scheduled_start_at=$3, route=$4::jsonb, checkpoints=$5::jsonb, updated_at=$6 where id=$1',
      [r.id, r.name, r.scheduledStartAt, JSON.stringify(r.route), JSON.stringify(r.checkpoints), r.updatedAt],
    );
  }

  /** An id that is not a UUID (a mistyped link) finds nothing instead of failing in Postgres. */
  async findById(id: string): Promise<RaceRecord | undefined> {
    if (!UUID.test(id)) return undefined;
    const { rows } = await this.db.query<Row>('select * from races where id=$1', [id]);
    return rows[0] && toRecord(rows[0]);
  }

  async listByRunner(runnerId: string): Promise<RaceRecord[]> {
    const { rows } = await this.db.query<Row>('select * from races where runner_id=$1 order by scheduled_start_at', [runnerId]);
    return rows.map(toRecord);
  }

  async delete(id: string): Promise<void> {
    if (UUID.test(id)) await this.db.query('delete from races where id=$1', [id]);
  }

  async deleteByRunner(runnerId: string): Promise<void> {
    await this.db.query('delete from races where runner_id=$1', [runnerId]);
  }
}
