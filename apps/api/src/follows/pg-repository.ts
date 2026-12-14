import type { Db } from '../db/db.js';
import type { FollowRecord, FollowsRepository } from './types.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Row {
  follower_id: string;
  followee_id: string;
  status: FollowRecord['status'];
  created_at: string | number;
  accepted_at: string | number | null;
}

const toRecord = (r: Row): FollowRecord => ({
  followerId: r.follower_id,
  followeeId: r.followee_id,
  status: r.status,
  createdAt: Number(r.created_at),
  ...(r.accepted_at !== null ? { acceptedAt: Number(r.accepted_at) } : {}),
});

/** Tables `profile_codes` and `follows` (migration 010). Ids that are not UUIDs find nothing. */
export class PgFollowsRepository implements FollowsRepository {
  constructor(private readonly db: Db) {}

  async findCode(accountId: string) {
    const { rows } = await this.db.query<{ code: string }>('select code from profile_codes where account_id=$1', [accountId]);
    return rows[0]?.code;
  }
  async findAccountByCode(code: string) {
    const { rows } = await this.db.query<{ account_id: string }>('select account_id from profile_codes where code=$1', [code]);
    return rows[0]?.account_id;
  }
  async setCode(accountId: string, code: string) {
    await this.db.query('insert into profile_codes (account_id, code) values ($1, $2) on conflict (account_id) do update set code=excluded.code', [accountId, code]);
  }
  async find(followerId: string, followeeId: string) {
    if (!UUID.test(followerId) || !UUID.test(followeeId)) return undefined;
    const { rows } = await this.db.query<Row>('select * from follows where follower_id=$1 and followee_id=$2', [followerId, followeeId]);
    return rows[0] && toRecord(rows[0]);
  }
  async save(r: FollowRecord) {
    await this.db.query(
      `insert into follows (follower_id, followee_id, status, created_at, accepted_at) values ($1, $2, $3, $4, $5)
       on conflict (follower_id, followee_id) do update set status=excluded.status, accepted_at=excluded.accepted_at`,
      [r.followerId, r.followeeId, r.status, r.createdAt, r.acceptedAt ?? null],
    );
  }
  async remove(followerId: string, followeeId: string) {
    if (!UUID.test(followerId) || !UUID.test(followeeId)) return;
    await this.db.query('delete from follows where follower_id=$1 and followee_id=$2', [followerId, followeeId]);
  }
  async listByFollower(id: string) {
    if (!UUID.test(id)) return [];
    return (await this.db.query<Row>('select * from follows where follower_id=$1', [id])).rows.map(toRecord);
  }
  async listByFollowee(id: string) {
    if (!UUID.test(id)) return [];
    return (await this.db.query<Row>('select * from follows where followee_id=$1', [id])).rows.map(toRecord);
  }
  async deleteAllOf(id: string) {
    // Foreign keys cascade when the account row goes; this also covers deleting the data alone.
    await this.db.query('delete from follows where follower_id=$1 or followee_id=$1', [id]);
    await this.db.query('delete from profile_codes where account_id=$1', [id]);
  }
}
