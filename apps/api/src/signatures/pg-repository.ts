import type { Db } from '../db/db.js';
import { WISH_FONT_IDS, type SignatureRecord, type SignatureRepository, type Stroke, type WishFont } from './types.js';

interface Row {
  id: string;
  race_id: string;
  runner_id: string;
  author_key_hash: string;
  /** A bare stroke list, or `{ strokes, text, font }` when a wish is typed (17/12/2026, no new column). */
  strokes: Stroke[] | { strokes?: Stroke[]; text?: string; font?: string };
  hidden: boolean;
  position: number;
  created_at: string | number;
  updated_at: string | number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const cardOf = (v: Row['strokes']): Pick<SignatureRecord, 'strokes' | 'text' | 'font'> => {
  if (Array.isArray(v)) return { strokes: v };
  const strokes = Array.isArray(v?.strokes) ? v.strokes : [];
  const text = typeof v?.text === 'string' && v.text ? v.text : undefined;
  if (!text) return { strokes };
  const font = WISH_FONT_IDS.includes(v.font as WishFont) ? (v.font as WishFont) : 'DANCING';
  return { strokes, text, font };
};

/** What goes in the `strokes` column: the bare list as before when nothing is typed. */
const stored = (r: SignatureRecord) => JSON.stringify(r.text ? { strokes: r.strokes, text: r.text, font: r.font ?? 'DANCING' } : r.strokes);

const toRecord = (r: Row): SignatureRecord => ({
  id: r.id,
  raceId: r.race_id,
  runnerId: r.runner_id,
  authorKeyHash: r.author_key_hash,
  ...cardOf(r.strokes),
  hidden: r.hidden,
  position: Number(r.position),
  createdAt: Number(r.created_at),
  updatedAt: Number(r.updated_at),
});

/** Handwritten signatures in Postgres (table `signatures`, migration 014). */
export class PgSignatureRepository implements SignatureRepository {
  constructor(private readonly db: Db) {}

  async insert(r: SignatureRecord): Promise<void> {
    await this.db.query(
      'insert into signatures (id, race_id, runner_id, author_key_hash, strokes, hidden, position, created_at, updated_at) values ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9)',
      [r.id, r.raceId, r.runnerId, r.authorKeyHash, stored(r), r.hidden, r.position, r.createdAt, r.updatedAt],
    );
  }

  async update(r: SignatureRecord): Promise<void> {
    await this.db.query('update signatures set strokes=$2::jsonb, hidden=$3, position=$4, updated_at=$5 where id=$1', [
      r.id,
      stored(r),
      r.hidden,
      r.position,
      r.updatedAt,
    ]);
  }

  async findById(id: string): Promise<SignatureRecord | undefined> {
    if (!UUID.test(id)) return undefined;
    const { rows } = await this.db.query<Row>('select * from signatures where id=$1', [id]);
    return rows[0] && toRecord(rows[0]);
  }

  async listByRace(raceId: string): Promise<SignatureRecord[]> {
    if (!UUID.test(raceId)) return [];
    const { rows } = await this.db.query<Row>('select * from signatures where race_id=$1 order by position, created_at', [raceId]);
    return rows.map(toRecord);
  }

  async delete(id: string): Promise<void> {
    if (UUID.test(id)) await this.db.query('delete from signatures where id=$1', [id]);
  }

  async deleteByRace(raceId: string): Promise<void> {
    if (UUID.test(raceId)) await this.db.query('delete from signatures where race_id=$1', [raceId]);
  }

  async deleteByRunner(runnerId: string): Promise<void> {
    await this.db.query('delete from signatures where runner_id=$1', [runnerId]);
  }
}
