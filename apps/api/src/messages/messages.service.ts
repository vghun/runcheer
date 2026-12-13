import { createHash } from 'node:crypto';
import type { RaceRecord } from '../races/types.js';
import type { SessionRecord } from '../sessions/types.js';
import type { SpectatorTarget } from '../spectator/spectator.service.js';
import type { MessageAudio, MessageRecord, MessageRepository, MessagesLimits, MessageTrigger, RunnerMessage, SpectatorMessage } from './types.js';
import { readWav, type VoiceStorage } from './voice-storage.js';

export const DEFAULT_MESSAGES_LIMITS: MessagesLimits = {
  maxTextLength: 200,
  maxAuthorNameLength: 40,
  maxScheduledPerBrowser: 10,
  instantIntervalMs: 30_000,
  maxInstantPerSession: 500,
  maxKmMeters: 1_000_000,
  maxElapsedMs: 48 * 3_600_000,
  maxVoiceMs: 20_000,
  maxVoiceBytes: 1_000_000,
  voiceUrlTtlSec: 3600,
};

export type MessageError = 'INVALID_INPUT' | 'NOT_FOUND' | 'CLOSED' | 'LIMIT' | 'TOO_SOON';
export type MessageResult<T> = ({ ok: true } & T) | { ok: false; error: MessageError; message: string };

/** What the spectator page needs to draw the message box. */
export interface SpectatorMessagesView {
  /** Scheduled messages can be written (a race link, race not started). */
  canSchedule: boolean;
  /** Instant messages can be sent (the run is live). */
  canSendNow: boolean;
  /** Messages this browser wrote, newest first. */
  mine: SpectatorMessage[];
  limits: { maxTextLength: number; maxAuthorNameLength: number; maxScheduledPerBrowser: number; instantIntervalMs: number; maxVoiceMs: number };
  /** Scheduled messages this browser may still add. */
  scheduledLeft: number;
}

const NOT_ACCESSIBLE = 'Liên kết không còn hiệu lực hoặc không hợp lệ.';
const NOT_FOUND = { ok: false, error: 'NOT_FOUND', message: 'Không tìm thấy lời nhắn.' } as const;
const KEY = /^[A-Za-z0-9_-]{32,128}$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const invalid = (message: string) => ({ ok: false, error: 'INVALID_INPUT', message }) as const;
const hashKey = (key: string) => createHash('sha256').update(`runcheer-message:${key}`).digest('hex');

const live = (s: SessionRecord | undefined): s is SessionRecord => s !== undefined && s.endedAt === undefined;

/**
 * FR-064 (scheduled) and FR-066 (instant) messages, text only. No sign-in for spectators: the share link is the
 * permission, and a random key kept in their browser identifies "their" messages (only its hash is stored).
 * The server decides nothing about when a message shows: the phone does that offline (FR-065, geo-core).
 */
export class MessagesService {
  private readonly limits: MessagesLimits;

  constructor(
    private readonly repo: MessageRepository,
    private readonly target: (token: string, now: number) => Promise<SpectatorTarget>,
    private readonly races: { getRecord(raceId: string): Promise<RaceRecord | undefined> },
    private readonly sessions: { getRecord(sessionId: string): Promise<SessionRecord | undefined> },
    private readonly newId: () => string,
    private readonly voices: VoiceStorage,
    limits: Partial<MessagesLimits> = {},
  ) {
    this.limits = { ...DEFAULT_MESSAGES_LIMITS, ...limits };
  }

  // ---- Spectators (share link + browser key) ----

  async viewForSpectator(token: string, key: unknown, now: number): Promise<MessageResult<{ view: SpectatorMessagesView }>> {
    const ctx = await this.context(token, key, now);
    if (!ctx.ok) return ctx;
    const mine = await this.mine(ctx);
    const scheduledCount = mine.filter((m) => m.kind === 'SCHEDULED').length;
    const { maxTextLength, maxAuthorNameLength, maxScheduledPerBrowser, instantIntervalMs, maxVoiceMs } = this.limits;
    const sorted = mine.sort((a, b) => b.createdAt - a.createdAt);
    const urls = await this.sign(sorted, now);
    return {
      ok: true,
      view: {
        canSchedule: ctx.canSchedule,
        canSendNow: ctx.canSendNow,
        mine: sorted.map((m) => this.forSpectator(m, ctx.canSchedule, urls)),
        limits: { maxTextLength, maxAuthorNameLength, maxScheduledPerBrowser, instantIntervalMs, maxVoiceMs },
        scheduledLeft: Math.max(0, maxScheduledPerBrowser - scheduledCount),
      },
    };
  }

  /**
   * Body: `{ text, authorName?, trigger?, audio?: { wav: <base64> } }`. With a trigger: scheduled (race not started);
   * without: instant (run live). With a voice recording the text may be empty.
   */
  async postFromSpectator(token: string, key: unknown, raw: unknown, now: number): Promise<MessageResult<{ message: SpectatorMessage }>> {
    const ctx = await this.context(token, key, now);
    if (!ctx.ok) return ctx;
    if (!isObj(raw)) return invalid('Dữ liệu không hợp lệ.');
    const voice = this.parseVoice(raw['audio']);
    if (!voice.ok) return voice;
    const text = this.parseText(raw['text'], voice.value !== undefined);
    if (!text.ok) return text;
    const author = this.parseAuthor(raw['authorName']);
    if (!author.ok) return author;
    const id = this.newId();

    if (raw['trigger'] !== undefined) {
      if (!ctx.canSchedule || !ctx.race) return { ok: false, error: 'CLOSED', message: 'Chỉ gửi lời nhắn hẹn trước được khi race chưa bắt đầu.' };
      const trigger = this.parseTrigger(raw['trigger'], ctx.race);
      if (!trigger.ok) return trigger;
      const mine = (await this.repo.listByRace(ctx.race.id)).filter((m) => m.authorKeyHash === ctx.keyHash);
      if (mine.length >= this.limits.maxScheduledPerBrowser) {
        return { ok: false, error: 'LIMIT', message: `Mỗi trình duyệt gửi tối đa ${this.limits.maxScheduledPerBrowser} lời nhắn hẹn trước cho một race.` };
      }
      const record: MessageRecord = {
        id,
        runnerId: ctx.runnerId,
        kind: 'SCHEDULED',
        raceId: ctx.race.id,
        text: text.value,
        ...(author.value ? { authorName: author.value } : {}),
        trigger: trigger.value,
        authorKeyHash: ctx.keyHash,
        hidden: false,
        createdAt: now,
        updatedAt: now,
      };
      await this.store(record, voice.value, `${ctx.runnerId}/race-${ctx.race.id}/${id}.wav`);
      return { ok: true, message: this.forSpectator(record, true, await this.sign([record], now)) };
    }

    if (!ctx.canSendNow || !ctx.session) return { ok: false, error: 'CLOSED', message: 'Chỉ gửi lời nhắn tức thời được khi Runner đang chạy.' };
    const sent = await this.repo.listBySession(ctx.session.id);
    if (sent.length >= this.limits.maxInstantPerSession) return { ok: false, error: 'LIMIT', message: 'Buổi chạy này đã nhận đủ lời nhắn.' };
    const last = sent.filter((m) => m.authorKeyHash === ctx.keyHash).at(-1);
    if (last && now - last.createdAt < this.limits.instantIntervalMs) {
      const wait = Math.ceil((this.limits.instantIntervalMs - (now - last.createdAt)) / 1000);
      return { ok: false, error: 'TOO_SOON', message: `Chờ ${wait} giây rồi gửi tiếp.` };
    }
    const record: MessageRecord = {
      id,
      runnerId: ctx.runnerId,
      kind: 'INSTANT',
      sessionId: ctx.session.id,
      text: text.value,
      ...(author.value ? { authorName: author.value } : {}),
      authorKeyHash: ctx.keyHash,
      hidden: false,
      createdAt: now,
      updatedAt: now,
    };
    await this.store(record, voice.value, `${ctx.runnerId}/session-${ctx.session.id}/${id}.wav`);
    return { ok: true, message: this.forSpectator(record, false, await this.sign([record], now)) };
  }

  /** Text, name or trigger of a scheduled message, from the browser that wrote it, until the race starts. */
  async editFromSpectator(token: string, key: unknown, messageId: string, raw: unknown, now: number): Promise<MessageResult<{ message: SpectatorMessage }>> {
    const ctx = await this.context(token, key, now);
    if (!ctx.ok) return ctx;
    const record = await this.ownScheduled(ctx, messageId);
    if (!record) return NOT_FOUND;
    if (!ctx.canSchedule || !ctx.race) return { ok: false, error: 'CLOSED', message: 'Race đã bắt đầu: lời nhắn hẹn trước đã khoá.' };
    if (!isObj(raw)) return invalid('Dữ liệu không hợp lệ.');
    if (raw['text'] !== undefined) {
      const text = this.parseText(raw['text'], record.audio !== undefined);
      if (!text.ok) return text;
      record.text = text.value;
    }
    if (raw['authorName'] !== undefined) {
      const author = this.parseAuthor(raw['authorName']);
      if (!author.ok) return author;
      if (author.value) record.authorName = author.value;
      else delete record.authorName;
    }
    if (raw['trigger'] !== undefined) {
      const trigger = this.parseTrigger(raw['trigger'], ctx.race);
      if (!trigger.ok) return trigger;
      record.trigger = trigger.value;
    }
    record.updatedAt = now;
    await this.repo.update(record);
    return { ok: true, message: this.forSpectator(record, true, await this.sign([record], now)) };
  }

  async deleteFromSpectator(token: string, key: unknown, messageId: string, now: number): Promise<MessageResult<object>> {
    const ctx = await this.context(token, key, now);
    if (!ctx.ok) return ctx;
    const record = await this.ownScheduled(ctx, messageId);
    if (!record) return NOT_FOUND;
    if (!ctx.canSchedule) return { ok: false, error: 'CLOSED', message: 'Race đã bắt đầu: lời nhắn hẹn trước đã khoá.' };
    await this.repo.delete(record.id);
    if (record.audio) await this.voices.remove(record.audio.key).catch(() => undefined);
    return { ok: true };
  }

  // ---- The Runner (signed in) ----

  /** Every scheduled message of the Runner's race, hidden ones included (FR-064: reviewed before the start). */
  async listForRace(runnerId: string, raceId: string): Promise<MessageResult<{ messages: RunnerMessage[] }>> {
    const race = await this.races.getRecord(raceId);
    if (!race || race.runnerId !== runnerId) return { ok: false, error: 'NOT_FOUND', message: 'Không tìm thấy race.' };
    const list = await this.repo.listByRace(raceId);
    const urls = await this.sign(list, Date.now());
    return { ok: true, messages: list.map((m) => forRunner(m, urls)) };
  }

  /** Hide (or show again) a message. Works on scheduled and instant messages of the Runner. */
  async setHidden(runnerId: string, messageId: string, raw: unknown, now: number): Promise<MessageResult<{ message: RunnerMessage }>> {
    const record = await this.repo.findById(messageId);
    if (!record || record.runnerId !== runnerId) return NOT_FOUND;
    if (!isObj(raw) || typeof raw['hidden'] !== 'boolean') return invalid('Dữ liệu không hợp lệ.');
    record.hidden = raw['hidden'];
    record.updatedAt = now;
    await this.repo.update(record);
    return { ok: true, message: forRunner(record, await this.sign([record], now)) };
  }

  /** Instant messages of a run, for the phone: only those after `after` (epoch ms of the last one it has). */
  async instantForSession(runnerId: string, sessionId: string, after: unknown): Promise<MessageResult<{ messages: RunnerMessage[] }>> {
    const session = await this.sessions.getRecord(sessionId);
    if (!session || session.runnerId !== runnerId) return { ok: false, error: 'NOT_FOUND', message: 'Không tìm thấy buổi chạy.' };
    const since = typeof after === 'string' && /^\d{1,15}$/.test(after) ? Number(after) : undefined;
    const list = (await this.repo.listBySession(sessionId, since)).filter((m) => !m.hidden);
    const urls = await this.sign(list, Date.now());
    return { ok: true, messages: list.map((m) => forRunner(m, urls)) };
  }

  // ---- Clean-up (FR-067, rule 8) ----

  // Files go by folder: Postgres may already have removed the rows (cascade) when these run.
  async deleteForRace(raceId: string, runnerId: string): Promise<void> {
    await this.repo.deleteByRace(raceId);
    await this.voices.removePrefix(`${runnerId}/race-${raceId}/`);
  }

  async deleteForSession(sessionId: string, runnerId: string): Promise<void> {
    await this.repo.deleteBySession(sessionId);
    await this.voices.removePrefix(`${runnerId}/session-${sessionId}/`);
  }

  async deleteAllOf(runnerId: string): Promise<void> {
    await this.repo.deleteByRunner(runnerId);
    await this.voices.removePrefix(`${runnerId}/`);
  }

  // ---- helpers ----

  private async context(
    token: string,
    key: unknown,
    now: number,
  ): Promise<
    | { ok: true; runnerId: string; race?: RaceRecord; session?: SessionRecord; keyHash: string; canSchedule: boolean; canSendNow: boolean }
    | { ok: false; error: MessageError; message: string }
  > {
    if (typeof key !== 'string' || !KEY.test(key)) return invalid('Thiếu mã trình duyệt. Tải lại trang rồi thử lại.');
    const target = await this.target(token, now);
    if (!target.ok) return { ok: false, error: 'NOT_FOUND', message: NOT_ACCESSIBLE };
    const canSchedule = target.race !== undefined && target.session === undefined;
    return {
      ok: true,
      runnerId: target.runnerId,
      ...(target.race ? { race: target.race } : {}),
      ...(target.session ? { session: target.session } : {}),
      keyHash: hashKey(key),
      canSchedule,
      canSendNow: live(target.session),
    };
  }

  private async mine(ctx: { race?: RaceRecord; session?: SessionRecord; keyHash: string }): Promise<MessageRecord[]> {
    const own = (m: MessageRecord) => m.authorKeyHash === ctx.keyHash;
    const scheduled = ctx.race ? (await this.repo.listByRace(ctx.race.id)).filter(own) : [];
    const instant = ctx.session ? (await this.repo.listBySession(ctx.session.id)).filter(own) : [];
    return [...scheduled, ...instant];
  }

  private async ownScheduled(ctx: { race?: RaceRecord; keyHash: string }, messageId: string): Promise<MessageRecord | undefined> {
    const record = await this.repo.findById(messageId);
    if (!record || record.kind !== 'SCHEDULED' || record.authorKeyHash !== ctx.keyHash || !ctx.race || record.raceId !== ctx.race.id) return undefined;
    return record;
  }

  /** The file first, then the row: a row never points at a file that is not there. */
  private async store(record: MessageRecord, voice: { bytes: Uint8Array; durationMs: number } | undefined, key: string): Promise<void> {
    if (voice) {
      await this.voices.put(key, voice.bytes, 'audio/wav');
      record.audio = { key, durationMs: voice.durationMs };
    }
    try {
      await this.repo.insert(record);
    } catch (e) {
      if (voice) await this.voices.remove(key).catch(() => undefined);
      throw e;
    }
  }

  /** Signed addresses for the voice files among `records`; a signing failure leaves `url` out instead of failing the list. */
  private async sign(records: readonly MessageRecord[], now: number): Promise<Signed> {
    const keys = records.flatMap((m) => (m.audio ? [m.audio.key] : []));
    if (keys.length === 0) return { urls: new Map(), expiresAt: now };
    const ttl = this.limits.voiceUrlTtlSec;
    const urls = await this.voices.signedUrls(keys, ttl).catch(() => new Map<string, string>());
    return { urls, expiresAt: now + ttl * 1000 };
  }

  private parseVoice(v: unknown): { ok: true; value?: { bytes: Uint8Array; durationMs: number } } | { ok: false; error: 'INVALID_INPUT'; message: string } {
    if (v === undefined || v === null) return { ok: true };
    if (!isObj(v) || typeof v['wav'] !== 'string') return invalid('File ghi âm không hợp lệ. Hãy ghi lại.');
    const b64 = v['wav'];
    if (b64.length > Math.ceil((this.limits.maxVoiceBytes * 4) / 3) + 8) return invalid(`Ghi âm tối đa ${this.limits.maxVoiceMs / 1000} giây.`);
    const bytes = new Uint8Array(Buffer.from(b64, 'base64'));
    const wav = readWav(bytes);
    if (!wav.ok) return invalid(wav.message);
    if (wav.durationMs < 500) return invalid('Ghi âm quá ngắn.');
    if (wav.durationMs > this.limits.maxVoiceMs + 500) return invalid(`Ghi âm tối đa ${this.limits.maxVoiceMs / 1000} giây.`);
    return { ok: true, value: { bytes, durationMs: wav.durationMs } };
  }

  private forSpectator(m: MessageRecord, canSchedule: boolean, signed: Signed): SpectatorMessage {
    return {
      id: m.id,
      kind: m.kind,
      text: m.text,
      ...(m.authorName ? { authorName: m.authorName } : {}),
      ...(m.trigger ? { trigger: m.trigger } : {}),
      ...audioOf(m, signed),
      createdAt: m.createdAt,
      editable: m.kind === 'SCHEDULED' && canSchedule,
    };
  }

  private parseText(v: unknown, hasVoice = false): { ok: true; value: string } | { ok: false; error: 'INVALID_INPUT'; message: string } {
    const text = typeof v === 'string' ? v.trim() : '';
    if (!text && !hasVoice) return invalid('Hãy viết lời nhắn hoặc ghi âm.');
    if ([...text].length > this.limits.maxTextLength) return invalid(`Lời nhắn tối đa ${this.limits.maxTextLength} ký tự.`);
    return { ok: true, value: text };
  }

  private parseAuthor(v: unknown): { ok: true; value?: string } | { ok: false; error: 'INVALID_INPUT'; message: string } {
    if (v === undefined || v === null || v === '') return { ok: true };
    if (typeof v !== 'string') return invalid('Tên người gửi không hợp lệ.');
    const name = v.trim();
    if ([...name].length > this.limits.maxAuthorNameLength) return invalid(`Tên người gửi tối đa ${this.limits.maxAuthorNameLength} ký tự.`);
    return name ? { ok: true, value: name } : { ok: true };
  }

  private parseTrigger(v: unknown, race: RaceRecord): { ok: true; value: MessageTrigger } | { ok: false; error: 'INVALID_INPUT'; message: string } {
    if (!isObj(v)) return invalid('Hãy chọn lúc hiện lời nhắn.');
    if (v['kind'] === 'KM') {
      const m = v['meters'];
      if (!isNum(m) || m <= 0 || m > this.limits.maxKmMeters) return invalid('Km không hợp lệ.');
      return { ok: true, value: { kind: 'KM', meters: Math.round(m) } };
    }
    if (v['kind'] === 'CHECKPOINT') {
      const id = v['checkpointId'];
      if (typeof id !== 'string' || !race.checkpoints.some((c) => c.id === id)) return invalid('Checkpoint không có trong tuyến.');
      return { ok: true, value: { kind: 'CHECKPOINT', checkpointId: id } };
    }
    if (v['kind'] === 'ELAPSED') {
      const ms = v['ms'];
      if (!isNum(ms) || ms < 60_000 || ms > this.limits.maxElapsedMs) return invalid('Thời gian chạy không hợp lệ.');
      return { ok: true, value: { kind: 'ELAPSED', ms: Math.round(ms) } };
    }
    return invalid('Hãy chọn lúc hiện lời nhắn.');
  }
}

interface Signed {
  urls: Map<string, string>;
  expiresAt: number;
}

function audioOf(m: MessageRecord, signed: Signed): { audio?: MessageAudio } {
  if (!m.audio) return {};
  const url = signed.urls.get(m.audio.key);
  return { audio: { durationMs: m.audio.durationMs, ...(url ? { url, urlExpiresAt: signed.expiresAt } : {}) } };
}

function forRunner(m: MessageRecord, signed: Signed): RunnerMessage {
  return {
    id: m.id,
    kind: m.kind,
    text: m.text,
    ...(m.authorName ? { authorName: m.authorName } : {}),
    ...(m.trigger ? { trigger: m.trigger } : {}),
    ...audioOf(m, signed),
    hidden: m.hidden,
    createdAt: m.createdAt,
  };
}
