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

const issued = (v: string | number | null) => (v === null ? {} : { issuedAt: Number(v) });

/** Tables `profile_codes` and `follows` (migrations 010, 012). Ids that are not UUIDs find nothing. */
export class PgFollowsRepository implements FollowsRepository {
  constructor(private readonly db: Db) {}

  async findCode(accountId: string) {
    const { rows } = await this.db.query<{ code: string; issued_at: string | number | null }>('select code, issued_at from profile_codes where account_id=$1', [accountId]);
    return rows[0] && { code: rows[0].code, ...issued(rows[0].issued_at) };
  }
  async findAccountByCode(code: string) {
    const { rows } = await this.db.query<{ account_id: string; issued_at: string | number | null }>('select account_id, issued_at from profile_codes where code=$1', [code]);
    return rows[0] && { accountId: rows[0].account_id, ...issued(rows[0].issued_at) };
  }
  async setCode(accountId: string, code: string, issuedAt: number) {
    await this.db.query(
      'insert into profile_codes (account_id, code, issued_at) values ($1, $2, $3) on conflict (account_id) do update set code=excluded.code, issued_at=excluded.issued_at',
      [accountId, code, issuedAt],
    );
  }
  async find(followerId: string, followeeId: string) {
    if (!UUID.test(followerId) || !UUID.test(followeeId)) return undefined;
    const { rows } = await this.db.query<Row>('select * from follows where follower_id=$1 and followee_id=$2', [followerId, followeeId]);
    return rows[0] && toRecord(rows[0]);
  }
  async saveFriendship(a: string, b: string, at: number) {
    if (!UUID.test(a) || !UUID.test(b)) return;
    // One statement for both rows: never half a friendship.
    await this.db.query(
      `insert into follows (follower_id, followee_id, status, created_at, accepted_at) values ($1, $2, 'ACCEPTED', $3, $3), ($2, $1, 'ACCEPTED', $3, $3)
       on conflict (follower_id, followee_id) do update set status='ACCEPTED', accepted_at=coalesce(follows.accepted_at, excluded.accepted_at)`,
      [a, b, at],
    );
  }
  async removeFriendship(a: string, b: string) {
    if (!UUID.test(a) || !UUID.test(b)) return;
    await this.db.query('delete from follows where (follower_id=$1 and followee_id=$2) or (follower_id=$2 and followee_id=$1)', [a, b]);
  }
  async listByFollower(id: string) {
    if (!UUID.test(id)) return [];
    return (await this.db.query<Row>('select * from follows where follower_id=$1', [id])).rows.map(toRecord);
  }
  async deleteAllOf(id: string) {
    // Foreign keys cascade when the account row goes; this also covers deleting the data alone.
    await this.db.query('delete from follows where follower_id=$1 or followee_id=$1', [id]);
    await this.db.query('delete from profile_codes where account_id=$1', [id]);
  }
}
