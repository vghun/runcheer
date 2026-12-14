import type { Db } from '../db/db.js';
import type { CertificateKind, CertificateRecord, CertificateRepository, EffortKey } from './types.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Row {
  id: string;
  runner_id: string;
  session_id: string;
  kind: CertificateKind;
  effort_key: EffortKey | null;
  with_signatures: boolean;
  route_from: number | null;
  route_to: number | null;
  token_hash: string;
  created_at: string | number;
  revoked_at: string | number | null;
}

const toRecord = (r: Row): CertificateRecord => ({
  id: r.id,
  runnerId: r.runner_id,
  sessionId: r.session_id,
  kind: r.kind,
  ...(r.effort_key !== null ? { effortKey: r.effort_key } : {}),
  withSignatures: r.with_signatures,
  ...(r.route_from !== null && r.route_to !== null ? { routeFrom: Number(r.route_from), routeTo: Number(r.route_to) } : {}),
  tokenHash: r.token_hash,
  createdAt: Number(r.created_at),
  ...(r.revoked_at !== null ? { revokedAt: Number(r.revoked_at) } : {}),
});

const values = (c: CertificateRecord) => [
  c.id, c.runnerId, c.sessionId, c.kind, c.effortKey ?? null, c.withSignatures, c.routeFrom ?? null, c.routeTo ?? null, c.tokenHash, c.createdAt, c.revokedAt ?? null,
];

/** Table `certificates` (migration 013). Ids that are not UUIDs find nothing. */
export class PgCertificateRepository implements CertificateRepository {
  constructor(private readonly db: Db) {}
  async insert(c: CertificateRecord) {
    await this.db.query(
      `insert into certificates (id, runner_id, session_id, kind, effort_key, with_signatures, route_from, route_to, token_hash, created_at, revoked_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      values(c),
    );
  }
  async update(c: CertificateRecord) {
    await this.db.query(
      `update certificates set runner_id=$2, session_id=$3, kind=$4, effort_key=$5, with_signatures=$6, route_from=$7, route_to=$8, token_hash=$9, created_at=$10, revoked_at=$11 where id=$1`,
      values(c),
    );
  }
  async findById(id: string) {
    if (!UUID.test(id)) return undefined;
    const { rows } = await this.db.query<Row>('select * from certificates where id=$1', [id]);
    return rows[0] && toRecord(rows[0]);
  }
  async findByTokenHash(hash: string) {
    const { rows } = await this.db.query<Row>('select * from certificates where token_hash=$1', [hash]);
    return rows[0] && toRecord(rows[0]);
  }
  async listByRunner(id: string) {
    if (!UUID.test(id)) return [];
    return (await this.db.query<Row>('select * from certificates where runner_id=$1 order by created_at desc', [id])).rows.map(toRecord);
  }
  async delete(id: string) {
    if (UUID.test(id)) await this.db.query('delete from certificates where id=$1', [id]);
  }
  async deleteBySession(id: string) {
    if (UUID.test(id)) await this.db.query('delete from certificates where session_id=$1', [id]);
  }
  async deleteByRunner(id: string) {
    if (UUID.test(id)) await this.db.query('delete from certificates where runner_id=$1', [id]);
  }
}
