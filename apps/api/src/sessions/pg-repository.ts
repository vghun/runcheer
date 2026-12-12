import type { Db } from '../db/db.js';
import type { SampleData, SessionRecord, SessionRepository } from './types.js';

interface Row {
  id: string;
  runner_id: string;
  race_name: string | null;
  route: SessionRecord['route'];
  checkpoints: SessionRecord['checkpoints'];
  started_at: string | number;
  ended_at: string | number | null;
  match: SessionRecord['match'] | null;
  last_fix: SessionRecord['lastFix'] | null;
  gps_lost_since_ms: string | number | null;
  last_update_at: string | number;
  race_id: string | null;
  started_by: 'AUTO_GPS' | 'MANUAL' | null;
}

function toRecord(r: Row, samples: SampleData[]): SessionRecord {
  const rec: SessionRecord = {
    id: r.id,
    runnerId: r.runner_id,
    route: r.route,
    checkpoints: r.checkpoints,
    startedAt: Number(r.started_at),
    samples,
    lastUpdateAt: Number(r.last_update_at),
  };
  if (r.race_name) rec.raceName = r.race_name;
  if (r.race_id) rec.raceId = r.race_id;
  if (r.started_by) rec.startedBy = r.started_by;
  if (r.ended_at !== null) rec.endedAt = Number(r.ended_at);
  if (r.match) rec.match = r.match;
  if (r.last_fix) rec.lastFix = r.last_fix;
  if (r.gps_lost_since_ms !== null) rec.gpsLostSinceMs = Number(r.gps_lost_since_ms);
  return rec;
}

/** Run sessions and their progress samples in Postgres. */
export class PgSessionRepository implements SessionRepository {
  constructor(private readonly db: Db) {}

  async insert(r: SessionRecord): Promise<void> {
    await this.db.query(
      `insert into run_sessions (id, runner_id, race_name, route, checkpoints, started_at, ended_at, match, last_fix, gps_lost_since_ms, last_update_at, race_id, started_by)
       values ($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8::jsonb,$9::jsonb,$10,$11,$12,$13)`,
      [r.id, r.runnerId, r.raceName ?? null, JSON.stringify(r.route), JSON.stringify(r.checkpoints), r.startedAt, r.endedAt ?? null, json(r.match), json(r.lastFix), r.gpsLostSinceMs ?? null, r.lastUpdateAt, r.raceId ?? null, r.startedBy ?? null],
    );
    await this.appendSamples(r.id, r.samples);
  }

  /** Saves the scalar fields and the checkpoints (their confirmations change). Samples are added with `appendSamples`. */
  async update(r: SessionRecord): Promise<void> {
    await this.db.query(
      'update run_sessions set ended_at=$2, match=$3::jsonb, last_fix=$4::jsonb, gps_lost_since_ms=$5, last_update_at=$6, checkpoints=$7::jsonb where id=$1',
      [r.id, r.endedAt ?? null, json(r.match), json(r.lastFix), r.gpsLostSinceMs ?? null, r.lastUpdateAt, JSON.stringify(r.checkpoints)],
    );
  }

  async appendSamples(sessionId: string, samples: SampleData[]): Promise<void> {
    if (samples.length === 0) return;
    await this.db.query(
      'insert into session_samples (session_id, time, progress_meters) select $1, t, p from unnest($2::bigint[], $3::float8[]) as x(t, p)',
      [sessionId, samples.map((s) => s.time), samples.map((s) => s.progressMeters)],
    );
  }

  async findById(id: string): Promise<SessionRecord | undefined> {
    const { rows } = await this.db.query<Row>('select * from run_sessions where id=$1', [id]);
    const row = rows[0];
    return row && toRecord(row, await this.samplesOf(id));
  }

  /** Without samples (they can be many): use `findById` when they are needed. */
  async listByRunner(runnerId: string): Promise<SessionRecord[]> {
    const { rows } = await this.db.query<Row>('select * from run_sessions where runner_id=$1 order by started_at', [runnerId]);
    return rows.map((r) => toRecord(r, []));
  }

  /** session_samples go with it (on delete cascade). */
  async delete(id: string): Promise<void> {
    await this.db.query('delete from run_sessions where id=$1', [id]);
  }

  async deleteByRunner(runnerId: string): Promise<void> {
    await this.db.query('delete from run_sessions where runner_id=$1', [runnerId]);
  }

  private async samplesOf(id: string): Promise<SampleData[]> {
    const { rows } = await this.db.query<{ time: string | number; progress_meters: number }>('select time, progress_meters from session_samples where session_id=$1 order by time', [id]);
    return rows.map((r) => ({ time: Number(r.time), progressMeters: Number(r.progress_meters) }));
  }
}

const json = (v: unknown): string | null => (v === undefined || v === null ? null : JSON.stringify(v));
