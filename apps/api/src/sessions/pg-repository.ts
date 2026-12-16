import type { Db } from '../db/db.js';
import type { MetricData, SampleData, SessionRecord, SessionRepository } from './types.js';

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
  started_by: 'AUTO_GPS' | 'MANUAL' | 'IMPORT' | null;
  source: 'APP' | 'FILE' | 'GPS' | null;
  import: SessionRecord['import'] | null;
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
  if (r.source) rec.source = r.source;
  if (r.import) rec.import = r.import;
  return rec;
}

/** Run sessions and their progress samples in Postgres. */
export class PgSessionRepository implements SessionRepository {
  constructor(private readonly db: Db) {}

  async insert(r: SessionRecord): Promise<void> {
    await this.db.query(
      `insert into run_sessions (id, runner_id, race_name, route, checkpoints, started_at, ended_at, match, last_fix, gps_lost_since_ms, last_update_at, race_id, started_by, source, import)
       values ($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8::jsonb,$9::jsonb,$10,$11,$12,$13,$14,$15::jsonb)`,
      [r.id, r.runnerId, r.raceName ?? null, JSON.stringify(r.route), JSON.stringify(r.checkpoints), r.startedAt, r.endedAt ?? null, json(r.match), json(r.lastFix), r.gpsLostSinceMs ?? null, r.lastUpdateAt, r.raceId ?? null, r.startedBy ?? null, r.source ?? 'APP', json(r.import)],
    );
    await this.appendSamples(r.id, r.samples);
    if (r.metrics?.length) {
      await this.db.query(
        'insert into session_metrics (session_id, time, heart_rate, cadence) select $1, t, h, c from unnest($2::bigint[], $3::smallint[], $4::smallint[]) as x(t, h, c)',
        [r.id, r.metrics.map((m) => m.time), r.metrics.map((m) => m.heartRate ?? null), r.metrics.map((m) => m.cadence ?? null)],
      );
    }
  }

  /** Saves the scalar fields and the checkpoints (their confirmations change). Samples are added with `appendSamples`. */
  async update(r: SessionRecord): Promise<void> {
    await this.db.query(
      'update run_sessions set ended_at=$2, match=$3::jsonb, last_fix=$4::jsonb, gps_lost_since_ms=$5, last_update_at=$6, checkpoints=$7::jsonb, import=$8::jsonb where id=$1',
      [r.id, r.endedAt ?? null, json(r.match), json(r.lastFix), r.gpsLostSinceMs ?? null, r.lastUpdateAt, JSON.stringify(r.checkpoints), json(r.import && { ...r.import, routeDistances: r.source === 'GPS' ? [] : r.import.routeDistances })],
    );
  }

  /**
   * One statement, so a failure leaves the run as it was: old samples/metrics not in the file are deleted, the
   * file's are written (a time already there is overwritten), and the run's fields change.
   */
  async replaceRun(r: SessionRecord): Promise<void> {
    const metrics = r.metrics ?? [];
    await this.db.query(
      `with new_s(t, p) as (select * from unnest($2::bigint[], $3::float8[])),
            new_m(t, h, c) as (select * from unnest($4::bigint[], $5::smallint[], $6::smallint[])),
            del_s as (delete from session_samples where session_id = $1 and not (time = any($2::bigint[]))),
            ins_s as (insert into session_samples (session_id, time, progress_meters) select $1, t, p from new_s
                      on conflict (session_id, time) do update set progress_meters = excluded.progress_meters),
            del_m as (delete from session_metrics where session_id = $1 and not (time = any($4::bigint[]))),
            ins_m as (insert into session_metrics (session_id, time, heart_rate, cadence) select $1, t, h, c from new_m
                      on conflict (session_id, time) do update set heart_rate = excluded.heart_rate, cadence = excluded.cadence)
       update run_sessions set route=$7::jsonb, checkpoints=$8::jsonb, started_at=$9, ended_at=$10, match=null, last_fix=null,
              gps_lost_since_ms=null, last_update_at=$11, started_by=$12, source=$13, import=$14::jsonb where id=$1`,
      [
        r.id,
        r.samples.map((s) => s.time),
        r.samples.map((s) => s.progressMeters),
        metrics.map((m) => m.time),
        metrics.map((m) => m.heartRate ?? null),
        metrics.map((m) => m.cadence ?? null),
        JSON.stringify(r.route),
        JSON.stringify(r.checkpoints),
        r.startedAt,
        r.endedAt ?? null,
        r.lastUpdateAt,
        r.startedBy ?? null,
        r.source ?? 'APP',
        json(r.import),
      ],
    );
  }

  async appendSamples(sessionId: string, samples: SampleData[]): Promise<void> {
    if (samples.length === 0) return;
    await this.db.query(
      'insert into session_samples (session_id, time, progress_meters, lat, lon) select $1, t, p, la, lo from unnest($2::bigint[], $3::float8[], $4::float8[], $5::float8[]) as x(t, p, la, lo)',
      [sessionId, samples.map((s) => s.time), samples.map((s) => s.progressMeters), samples.map((s) => s.lat ?? null), samples.map((s) => s.lon ?? null)],
    );
  }

  async findById(id: string): Promise<SessionRecord | undefined> {
    const { rows } = await this.db.query<Row>('select * from run_sessions where id=$1', [id]);
    const row = rows[0];
    if (!row) return undefined;
    const rec = toRecord(row, await this.samplesOf(id));
    if (rec.source === 'FILE') rec.metrics = await this.metricsOf(id);
    return rec;
  }

  /** Without samples (they can be many): use `findById` when they are needed. */
  async listByRunner(runnerId: string): Promise<SessionRecord[]> {
    const { rows } = await this.db.query<Row>('select * from run_sessions where runner_id=$1 order by started_at', [runnerId]);
    return rows.map((r) => toRecord(r, []));
  }

  /** session_samples and session_metrics go with it (on delete cascade). */
  async delete(id: string): Promise<void> {
    await this.db.query('delete from run_sessions where id=$1', [id]);
  }

  async deleteByRunner(runnerId: string): Promise<void> {
    await this.db.query('delete from run_sessions where runner_id=$1', [runnerId]);
  }

  private async metricsOf(id: string): Promise<MetricData[]> {
    const { rows } = await this.db.query<{ time: string | number; heart_rate: number | null; cadence: number | null }>(
      'select time, heart_rate, cadence from session_metrics where session_id=$1 order by time',
      [id],
    );
    return rows.map((r) => ({ time: Number(r.time), ...(r.heart_rate !== null ? { heartRate: r.heart_rate } : {}), ...(r.cadence !== null ? { cadence: r.cadence } : {}) }));
  }

  private async samplesOf(id: string): Promise<SampleData[]> {
    const { rows } = await this.db.query<{ time: string | number; progress_meters: number; lat: number | null; lon: number | null }>(
      'select time, progress_meters, lat, lon from session_samples where session_id=$1 order by time',
      [id],
    );
    return rows.map((r) => ({ time: Number(r.time), progressMeters: Number(r.progress_meters), ...(r.lat !== null && r.lon !== null ? { lat: Number(r.lat), lon: Number(r.lon) } : {}) }));
  }
}

const json = (v: unknown): string | null => (v === undefined || v === null ? null : JSON.stringify(v));
