import { createHash } from 'node:crypto';
import type { RaceRecord } from '../races/types.js';
import type { SpectatorTarget } from '../spectator/spectator.service.js';
import { WISH_FONT_IDS, type RunnerSignature, type SignatureRecord, type SignatureRepository, type SignaturesLimits, type Stroke, type WishCard, type WishFont } from './types.js';

export const DEFAULT_SIGNATURES_LIMITS: SignaturesLimits = {
  maxStrokes: 40,
  maxPoints: 3000,
  maxBytes: 30_000,
  maxPerHour: 10,
  maxPerRace: 200,
  maxText: 80,
};

export type SignatureError = 'INVALID_INPUT' | 'NOT_FOUND' | 'CLOSED' | 'LIMIT' | 'TOO_SOON';
export type SignatureResult<T> = ({ ok: true } & T) | { ok: false; error: SignatureError; message: string };

/** What the cheer page needs for the signing box. */
export interface SpectatorSignatureView {
  /** The link belongs to a race ("Giải chạy"): its award can be signed. */
  canSign: boolean;
  /** This browser's signature, when it signed already. */
  mine?: WishCard & { updatedAt: number };
  limits: { maxStrokes: number; maxPoints: number; maxText: number };
}

export interface AttemptCounter {
  record(key: string, at: number): Promise<void>;
  since(key: string, since: number): Promise<number[]>;
}

const HOUR = 3_600_000;
const KEY = /^[A-Za-z0-9_-]{32,128}$/;
const NOT_ACCESSIBLE = 'Liên kết không còn hiệu lực hoặc không hợp lệ.';
const NOT_FOUND = { ok: false, error: 'NOT_FOUND', message: 'Không tìm thấy chữ ký.' } as const;
const invalid = (message: string) => ({ ok: false, error: 'INVALID_INPUT', message }) as const;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const hashKey = (key: string) => createHash('sha256').update(`runcheer-signature:${key}`).digest('hex');
const inBox = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

const cardOf = (r: SignatureRecord): WishCard => ({ strokes: r.strokes, ...(r.text ? { text: r.text, font: r.font ?? 'DANCING' } : {}) });

/** One line, no control characters, spaces collapsed (geo-core `cleanWishText`). */
const cleanText = (text: string) =>
  text
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const forRunner = (r: SignatureRecord): RunnerSignature => ({
  id: r.id,
  ...cardOf(r),
  hidden: r.hidden,
  position: r.position,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});

/**
 * Handwritten signatures on the award (owner's decision 14/12/2026). Supporters sign in the cheer link, no sign-in:
 * the link is the permission and a random key kept in their browser says which signature is theirs (only its hash
 * is stored). Only for a race the Runner called a race ("Giải chạy"); signing stays open as long as the link does
 * (before, during and until 24 h after the run). The Runner hides signatures and orders them on the award.
 */
export class SignaturesService {
  private readonly limits: SignaturesLimits;

  constructor(
    private readonly repo: SignatureRepository,
    private readonly target: (token: string, now: number) => Promise<SpectatorTarget>,
    private readonly races: { getRecord(raceId: string): Promise<RaceRecord | undefined> },
    private readonly attempts: AttemptCounter,
    private readonly newId: () => string,
    limits: Partial<SignaturesLimits> = {},
  ) {
    this.limits = { ...DEFAULT_SIGNATURES_LIMITS, ...limits };
  }

  // ---- Supporters (share link + browser key) ----

  async viewForSpectator(token: string, key: unknown, now: number): Promise<SignatureResult<{ view: SpectatorSignatureView }>> {
    const ctx = await this.context(token, key, now);
    if (!ctx.ok) return ctx;
    const limits = { maxStrokes: this.limits.maxStrokes, maxPoints: this.limits.maxPoints, maxText: this.limits.maxText };
    if (!ctx.race) return { ok: true, view: { canSign: false, limits } };
    const mine = await this.mine(ctx.race.id, ctx.keyHash);
    return { ok: true, view: { canSign: true, ...(mine ? { mine: { ...cardOf(mine), updatedAt: mine.updatedAt } } : {}), limits } };
  }

  /**
   * Body `{ strokes?, text?, font? }`: a drawn signature, a typed wish, or both. Signing again replaces this
   * browser's signature (it keeps its place on the award).
   */
  async signFromSpectator(token: string, key: unknown, raw: unknown, now: number): Promise<SignatureResult<{ signature: WishCard & { updatedAt: number } }>> {
    const ctx = await this.context(token, key, now);
    if (!ctx.ok) return ctx;
    if (!ctx.race) return { ok: false, error: 'CLOSED', message: 'Chỉ ký được cho giải chạy.' };
    const card = this.parseCard(raw);
    if (!card.ok) return card;
    const attemptKey = `signature:${ctx.keyHash}`;
    if ((await this.attempts.since(attemptKey, now - HOUR)).length >= this.limits.maxPerHour) {
      return { ok: false, error: 'TOO_SOON', message: 'Bạn đã ký lại nhiều lần. Thử lại sau ít phút.' };
    }
    const all = await this.repo.listByRace(ctx.race.id);
    const existing = all.find((s) => s.authorKeyHash === ctx.keyHash);
    if (existing) {
      existing.strokes = card.value.strokes;
      if (card.value.text) {
        existing.text = card.value.text;
        existing.font = card.value.font;
      } else {
        delete existing.text;
        delete existing.font;
      }
      existing.updatedAt = now;
      await this.repo.update(existing);
    } else {
      if (all.length >= this.limits.maxPerRace) return { ok: false, error: 'LIMIT', message: 'Giải này đã nhận đủ chữ ký.' };
      await this.repo.insert({
        id: this.newId(),
        raceId: ctx.race.id,
        runnerId: ctx.race.runnerId,
        authorKeyHash: ctx.keyHash,
        ...card.value,
        hidden: false,
        position: all.reduce((m, s) => Math.max(m, s.position + 1), 0),
        createdAt: now,
        updatedAt: now,
      });
    }
    await this.attempts.record(attemptKey, now);
    return { ok: true, signature: { ...card.value, updatedAt: now } };
  }

  async deleteFromSpectator(token: string, key: unknown, now: number): Promise<SignatureResult<object>> {
    const ctx = await this.context(token, key, now);
    if (!ctx.ok) return ctx;
    const mine = ctx.race && (await this.mine(ctx.race.id, ctx.keyHash));
    if (!mine) return NOT_FOUND;
    await this.repo.delete(mine.id);
    return { ok: true };
  }

  // ---- The Runner ----

  async listForRace(runnerId: string, raceId: string): Promise<SignatureResult<{ signatures: RunnerSignature[] }>> {
    const race = await this.races.getRecord(raceId);
    if (!race || race.runnerId !== runnerId) return { ok: false, error: 'NOT_FOUND', message: 'Không tìm thấy race.' };
    return { ok: true, signatures: (await this.repo.listByRace(raceId)).map(forRunner) };
  }

  /** Body `{ hidden }`. */
  async setHidden(runnerId: string, signatureId: string, raw: unknown, now: number): Promise<SignatureResult<{ signature: RunnerSignature }>> {
    const record = await this.repo.findById(signatureId);
    if (!record || record.runnerId !== runnerId) return NOT_FOUND;
    const hidden = isObj(raw) ? raw['hidden'] : undefined;
    if (typeof hidden !== 'boolean') return invalid('Dữ liệu không hợp lệ.');
    record.hidden = hidden;
    record.updatedAt = Math.max(record.updatedAt, now);
    await this.repo.update(record);
    return { ok: true, signature: forRunner(record) };
  }

  /** Body `{ ids }`: every signature of the race, in the order wanted on the award. */
  async reorder(runnerId: string, raceId: string, raw: unknown): Promise<SignatureResult<{ signatures: RunnerSignature[] }>> {
    const race = await this.races.getRecord(raceId);
    if (!race || race.runnerId !== runnerId) return { ok: false, error: 'NOT_FOUND', message: 'Không tìm thấy race.' };
    const ids = isObj(raw) ? raw['ids'] : undefined;
    const all = await this.repo.listByRace(raceId);
    if (!Array.isArray(ids) || ids.length !== all.length || new Set(ids).size !== ids.length || !ids.every((id) => all.some((s) => s.id === id))) {
      return invalid('Danh sách chữ ký đã thay đổi. Tải lại rồi xếp lại.');
    }
    const byId = new Map(all.map((s) => [s.id, s]));
    const ordered: SignatureRecord[] = [];
    for (const [position, id] of (ids as string[]).entries()) {
      const s = byId.get(id)!;
      if (s.position !== position) {
        s.position = position;
        await this.repo.update(s);
      }
      ordered.push(s);
    }
    return { ok: true, signatures: ordered.map(forRunner) };
  }

  /** The signatures printed on the award: not hidden, in the Runner's order. */
  async forAward(raceId: string): Promise<WishCard[]> {
    return (await this.repo.listByRace(raceId)).filter((s) => !s.hidden).map(cardOf);
  }

  async deleteForRace(raceId: string): Promise<void> {
    await this.repo.deleteByRace(raceId);
  }

  async deleteAllOf(runnerId: string): Promise<void> {
    await this.repo.deleteByRunner(runnerId);
  }

  private async mine(raceId: string, keyHash: string): Promise<SignatureRecord | undefined> {
    return (await this.repo.listByRace(raceId)).find((s) => s.authorKeyHash === keyHash);
  }

  /** The link's race, only when it is a race ("Giải chạy") of the link's Runner. */
  private async context(
    token: string,
    key: unknown,
    now: number,
  ): Promise<{ ok: true; race?: RaceRecord; keyHash: string } | { ok: false; error: SignatureError; message: string }> {
    if (typeof key !== 'string' || !KEY.test(key)) return invalid('Thiếu mã trình duyệt. Tải lại trang rồi thử lại.');
    const target = await this.target(token, now);
    if (!target.ok) return { ok: false, error: 'NOT_FOUND', message: NOT_ACCESSIBLE };
    const raceId = target.race?.id ?? target.session?.raceId;
    const race = target.race ?? (raceId ? await this.races.getRecord(raceId) : undefined);
    const keyHash = hashKey(key);
    if (!race || race.runnerId !== target.runnerId || race.kind !== 'EVENT') return { ok: true, keyHash };
    return { ok: true, race, keyHash };
  }

  private parseCard(raw: unknown): { ok: true; value: WishCard } | { ok: false; error: 'INVALID_INPUT'; message: string } {
    if (!isObj(raw)) return invalid('Bạn chưa viết gì. Gõ lời chúc hoặc ký tên.');
    const rawText = raw['text'];
    if (rawText !== undefined && rawText !== null && typeof rawText !== 'string') return invalid('Lời chúc không hợp lệ.');
    const text = typeof rawText === 'string' ? cleanText(rawText) : '';
    if ([...text].length > this.limits.maxText) return invalid(`Lời chúc tối đa ${this.limits.maxText} ký tự.`);
    const font = raw['font'];
    if (font !== undefined && font !== null && !WISH_FONT_IDS.includes(font as WishFont)) return invalid('Kiểu chữ không hợp lệ.');
    const rawStrokes = raw['strokes'];
    const noStrokes = rawStrokes === undefined || rawStrokes === null || (Array.isArray(rawStrokes) && rawStrokes.length === 0);
    if (noStrokes) {
      if (!text) return invalid('Bạn chưa viết gì. Gõ lời chúc hoặc ký tên.');
      return { ok: true, value: { strokes: [], text, font: (font as WishFont | undefined) ?? 'DANCING' } };
    }
    const strokes = this.parseStrokes(rawStrokes);
    if (!strokes.ok) return strokes;
    return { ok: true, value: { strokes: strokes.value, ...(text ? { text, font: (font as WishFont | undefined) ?? 'DANCING' } : {}) } };
  }

  private parseStrokes(v: unknown): { ok: true; value: Stroke[] } | { ok: false; error: 'INVALID_INPUT'; message: string } {
    if (!Array.isArray(v) || v.length === 0) return invalid('Bạn chưa viết gì.');
    if (v.length > this.limits.maxStrokes) return invalid(`Tối đa ${this.limits.maxStrokes} nét.`);
    let points = 0;
    const out: Stroke[] = [];
    for (const stroke of v) {
      if (!Array.isArray(stroke) || stroke.length === 0) return invalid('Nét vẽ không hợp lệ.');
      const s: Stroke = [];
      for (const p of stroke) {
        if (!Array.isArray(p) || p.length !== 2 || !inBox(p[0]) || !inBox(p[1])) return invalid('Nét vẽ không hợp lệ.');
        s.push([Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]);
      }
      points += s.length;
      out.push(s);
    }
    if (points > this.limits.maxPoints || JSON.stringify(out).length > this.limits.maxBytes) return invalid('Chữ ký quá dài. Vẽ lại gọn hơn.');
    return { ok: true, value: out };
  }
}
