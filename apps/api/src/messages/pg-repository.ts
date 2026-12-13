import type { Db } from '../db/db.js';
import type { MessageRecord, MessageRepository } from './types.js';

interface Row {
  id: string;
  runner_id: string;
  kind: MessageRecord['kind'];
  race_id: string | null;
  session_id: string | null;
  body: string;
  author_name: string | null;
  trigger: MessageRecord['trigger'] | null;
  author_key_hash: string;
  hidden: boolean;
  audio_key: string | null;
  audio_ms: number | null;
  created_at: string | number;
  updated_at: string | number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const toRecord = (r: Row): MessageRecord => ({
  id: r.id,
  runnerId: r.runner_id,
  kind: r.kind,
  ...(r.race_id ? { raceId: r.race_id } : {}),
  ...(r.session_id ? { sessionId: r.session_id } : {}),
  text: r.body,
  ...(r.author_name ? { authorName: r.author_name } : {}),
  ...(r.trigger ? { trigger: r.trigger } : {}),
  authorKeyHash: r.author_key_hash,
  ...(r.audio_key ? { audio: { key: r.audio_key, durationMs: Number(r.audio_ms ?? 0) } } : {}),
  hidden: r.hidden,
  createdAt: Number(r.created_at),
  updatedAt: Number(r.updated_at),
});

/** Messages in Postgres (table `messages`, migration 003). Deleting a race, run or account cascades here. */
export class PgMessageRepository implements MessageRepository {
  constructor(private readonly db: Db) {}

  async insert(m: MessageRecord): Promise<void> {
    await this.db.query(
      `insert into messages (id, runner_id, kind, race_id, session_id, body, author_name, trigger, author_key_hash, hidden, created_at, updated_at, audio_key, audio_ms)
       values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13,$14)`,
      [
        m.id, m.runnerId, m.kind, m.raceId ?? null, m.sessionId ?? null, m.text, m.authorName ?? null, m.trigger ? JSON.stringify(m.trigger) : null,
        m.authorKeyHash, m.hidden, m.createdAt, m.updatedAt, m.audio?.key ?? null, m.audio?.durationMs ?? null,
      ],
    );
  }

  async update(m: MessageRecord): Promise<void> {
    await this.db.query('update messages set body=$2, author_name=$3, trigger=$4::jsonb, hidden=$5, updated_at=$6 where id=$1', [
      m.id,
      m.text,
      m.authorName ?? null,
      m.trigger ? JSON.stringify(m.trigger) : null,
      m.hidden,
      m.updatedAt,
    ]);
  }

  async findById(id: string): Promise<MessageRecord | undefined> {
    if (!UUID.test(id)) return undefined;
    const { rows } = await this.db.query<Row>('select * from messages where id=$1', [id]);
    return rows[0] && toRecord(rows[0]);
  }

  async listByRace(raceId: string): Promise<MessageRecord[]> {
    if (!UUID.test(raceId)) return [];
    const { rows } = await this.db.query<Row>('select * from messages where race_id=$1 order by created_at', [raceId]);
    return rows.map(toRecord);
  }

  async listBySession(sessionId: string, after?: number): Promise<MessageRecord[]> {
    if (!UUID.test(sessionId)) return [];
    const { rows } = await this.db.query<Row>('select * from messages where session_id=$1 and created_at > $2 order by created_at', [sessionId, after ?? -1]);
    return rows.map(toRecord);
  }

  async delete(id: string): Promise<void> {
    if (UUID.test(id)) await this.db.query('delete from messages where id=$1', [id]);
  }

  async deleteByRace(raceId: string): Promise<void> {
    if (UUID.test(raceId)) await this.db.query('delete from messages where race_id=$1', [raceId]);
  }

  async deleteBySession(sessionId: string): Promise<void> {
    if (UUID.test(sessionId)) await this.db.query('delete from messages where session_id=$1', [sessionId]);
  }

  async deleteByRunner(runnerId: string): Promise<void> {
    await this.db.query('delete from messages where runner_id=$1', [runnerId]);
  }
}
