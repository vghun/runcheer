import type { Db } from '../db/db.js';
import type { ShareLinkRecord, ShareLinkRepository } from './types.js';

interface Row {
  id: string;
  runner_id: string;
  scope_kind: 'SESSION' | 'ALL_SESSIONS' | 'RACE';
  scope_session_id: string | null;
  scope_race_id: string | null;
  token_hash: string;
  created_at: string | number;
  revoked_at: string | number | null;
}

function toRecord(r: Row): ShareLinkRecord {
  const record: ShareLinkRecord = {
    id: r.id,
    runnerId: r.runner_id,
    scope:
      r.scope_kind === 'SESSION'
        ? { kind: 'SESSION', sessionId: r.scope_session_id as string }
        : r.scope_kind === 'RACE'
          ? { kind: 'RACE', raceId: r.scope_race_id as string }
          : { kind: 'ALL_SESSIONS' },
    tokenHash: r.token_hash,
    createdAt: Number(r.created_at),
  };
  if (r.revoked_at !== null) record.revokedAt = Number(r.revoked_at);
  return record;
}

/** Share links in Postgres. Only the token hash is stored. */
export class PgShareLinkRepository implements ShareLinkRepository {
  constructor(private readonly db: Db) {}

  async insert(r: ShareLinkRecord): Promise<void> {
    await this.db.query(
      'insert into share_links (id, runner_id, scope_kind, scope_session_id, scope_race_id, token_hash, created_at, revoked_at) values ($1,$2,$3,$4,$5,$6,$7,$8)',
      [r.id, r.runnerId, r.scope.kind, r.scope.kind === 'SESSION' ? r.scope.sessionId : null, r.scope.kind === 'RACE' ? r.scope.raceId : null, r.tokenHash, r.createdAt, r.revokedAt ?? null],
    );
  }

  /** Only `revokedAt` ever changes after creation. */
  async update(r: ShareLinkRecord): Promise<void> {
    await this.db.query('update share_links set revoked_at=$2 where id=$1', [r.id, r.revokedAt ?? null]);
  }

  async findById(id: string): Promise<ShareLinkRecord | undefined> {
    const { rows } = await this.db.query<Row>('select * from share_links where id=$1', [id]);
    return rows[0] && toRecord(rows[0]);
  }

  async findByTokenHash(tokenHash: string): Promise<ShareLinkRecord | undefined> {
    const { rows } = await this.db.query<Row>('select * from share_links where token_hash=$1', [tokenHash]);
    return rows[0] && toRecord(rows[0]);
  }

  async delete(id: string): Promise<void> {
    await this.db.query('delete from share_links where id=$1', [id]);
  }

  async listByRunner(runnerId: string): Promise<ShareLinkRecord[]> {
    const { rows } = await this.db.query<Row>('select * from share_links where runner_id=$1 order by created_at', [runnerId]);
    return rows.map(toRecord);
  }
}
