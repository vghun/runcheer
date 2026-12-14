import { randomInt } from 'node:crypto';
import type { AttemptCounter, FollowsConfig, FollowsRepository, PersonLookup } from './types.js';

/** Proposed limits, not approved by the owner. */
export const DEFAULT_FOLLOWS_CONFIG: FollowsConfig = {
  maxFriends: 1000,
  inviteTtlMs: 7 * 24 * 3_600_000,
  maxCodeTriesPerHour: 20,
  feedPageSize: 10,
  feedMaxPageSize: 30,
};

export type FollowsError = 'INVALID_INPUT' | 'NOT_FOUND' | 'LIMIT' | 'TOO_MANY_TRIES';
export type FollowsResult<T> = ({ ok: true } & T) | { ok: false; error: FollowsError; message: string };

/** SELF: the link is the Runner's own. NONE: not friends yet. */
export type Relation = 'SELF' | 'NONE' | 'FRIEND';

/** A person in a list: the display name and whether there is an avatar. Never the email. */
export interface PersonCard {
  id: string;
  displayName: string;
  hasAvatar: boolean;
}

export interface PersonProfile extends PersonCard {
  hasCover: boolean;
  coverUpdatedAt?: number;
  friendCount: number;
}

/** What the feed needs of a run: when it started and whether it has finished. */
export interface FeedRun {
  id: string;
  startedAt: number;
  status: 'LIVE' | 'ENDED';
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const HOUR = 3_600_000;

const NO_PERSON = { ok: false, error: 'NOT_FOUND', message: 'Không tìm thấy người này.' } as const;
const NO_CODE = { ok: false, error: 'NOT_FOUND', message: 'Link kết bạn không đúng hoặc đã hết hạn.' } as const;

/** Upper case, no spaces or dashes: what people type from a message (same rule as the coach invite code). */
const normalizeCode = (raw: unknown) => (typeof raw === 'string' ? raw.toUpperCase().replace(/[\s-]/g, '') : '');

/**
 * Friends (owner's decision 14/12/2026, replaces following one way with approval): a Runner sends their invite link;
 * whoever opens it and taps "Kết bạn" becomes a friend at once, both ways, because sending the link was the consent.
 * The link works for a limited time and can be replaced. Either friend removes the friendship at any time and both
 * lose access at once. Friends see each other's name, photos and finished runs; anyone else gets "not found", the
 * same answer as for an account that does not exist.
 */
export class FollowsService {
  private readonly config: FollowsConfig;
  constructor(
    private readonly repo: FollowsRepository,
    private readonly people: PersonLookup,
    private readonly attempts: AttemptCounter,
    config: Partial<FollowsConfig> = {},
    private readonly newCode: () => string = () => Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join(''),
  ) {
    this.config = { ...DEFAULT_FOLLOWS_CONFIG, ...config };
  }

  /** The Runner's invite code while it still works; otherwise a new one. */
  async myCode(me: string, now: number): Promise<FollowsResult<{ code: string; expiresAt: number }>> {
    const existing = await this.repo.findCode(me);
    if (existing?.issuedAt !== undefined && now < existing.issuedAt + this.config.inviteTtlMs)
      return { ok: true, code: existing.code, expiresAt: existing.issuedAt + this.config.inviteTtlMs };
    return this.renewCode(me, now);
  }

  /** A new code: the old link stops working. Friends stay friends. */
  async renewCode(me: string, now: number): Promise<FollowsResult<{ code: string; expiresAt: number }>> {
    const code = await this.freshCode();
    await this.repo.setCode(me, code, now);
    return { ok: true, code, expiresAt: now + this.config.inviteTtlMs };
  }

  /** Who a link belongs to (name and avatar only), before becoming friends. */
  async previewCode(me: string, rawCode: unknown, now: number): Promise<FollowsResult<{ person: PersonCard; relation: Relation }>> {
    const owner = await this.byCode(me, rawCode, now);
    if (typeof owner !== 'string') return owner;
    const card = await this.card(owner);
    if (!card) return NO_CODE;
    return { ok: true, person: card, relation: await this.relation(me, owner) };
  }

  /** Body `{ code }`: becomes friends with the owner of the link at once. Asking again is harmless. */
  async join(me: string, body: unknown, now: number): Promise<FollowsResult<{ person: PersonCard; relation: Relation }>> {
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>)['code'] : undefined;
    const owner = await this.byCode(me, raw, now);
    if (typeof owner !== 'string') return owner;
    const card = await this.card(owner);
    if (!card) return NO_CODE;
    if (owner === me) return { ok: false, error: 'INVALID_INPUT', message: 'Đây là link kết bạn của chính bạn.' };
    if (await this.areFriends(me, owner)) return { ok: true, person: card, relation: 'FRIEND' };
    const max = this.config.maxFriends;
    if ((await this.friendIds(me)).length >= max) return { ok: false, error: 'LIMIT', message: `Bạn đã có tối đa ${max} bạn.` };
    if ((await this.friendIds(owner)).length >= max) return { ok: false, error: 'LIMIT', message: `${card.displayName} đã có tối đa ${max} bạn.` };
    await this.repo.saveFriendship(me, owner, now);
    return { ok: true, person: card, relation: 'FRIEND' };
  }

  /** Ends the friendship: both lose access at once. */
  async removeFriend(me: string, otherId: string): Promise<FollowsResult<object>> {
    if (me === otherId || !(await this.areFriends(me, otherId))) return NO_PERSON;
    await this.repo.removeFriendship(me, otherId);
    return { ok: true };
  }

  /** The Runner's friends, newest friendship first. */
  async friends(me: string): Promise<FollowsResult<{ friends: Array<PersonCard & { since: number }> }>> {
    const rows = (await this.repo.listByFollower(me)).filter((f) => f.status === 'ACCEPTED');
    const checked = await Promise.all(
      rows.map(async (f) => {
        if (!(await this.areFriends(me, f.followeeId))) return undefined;
        const card = await this.card(f.followeeId);
        return card && { ...card, since: f.acceptedAt ?? f.createdAt };
      }),
    );
    return { ok: true, friends: checked.filter((x): x is NonNullable<typeof x> => x !== undefined).sort((a, b) => b.since - a.since) };
  }

  /**
   * Finished runs of the Runner's friends, newest first: `before` (a start time) pages back, `next` is where the next
   * page starts. `runsOf` lists one Runner's runs (the sessions module); only ENDED ones are shown.
   */
  async feed<R extends FeedRun>(
    me: string,
    query: { before?: unknown; limit?: unknown },
    runsOf: (runnerId: string) => Promise<R[]>,
  ): Promise<FollowsResult<{ items: Array<{ person: PersonCard; session: R }>; next?: number }>> {
    const before = query.before === undefined || query.before === '' ? Infinity : Number(query.before);
    const limit = query.limit === undefined || query.limit === '' ? this.config.feedPageSize : Number(query.limit);
    if (!(before > 0) || !Number.isInteger(limit) || limit < 1 || limit > this.config.feedMaxPageSize)
      return { ok: false, error: 'INVALID_INPUT', message: 'Tham số bảng tin không hợp lệ.' };
    const { friends } = (await this.friends(me)) as { friends: Array<PersonCard & { since: number }> };
    const all = (
      await Promise.all(friends.map(async ({ since: _since, ...person }) => (await runsOf(person.id)).filter((s) => s.status === 'ENDED' && s.startedAt < before).map((session) => ({ person, session }))))
    ).flat();
    all.sort((a, b) => b.session.startedAt - a.session.startedAt || a.session.id.localeCompare(b.session.id));
    const items = all.slice(0, limit);
    const last = items.at(-1);
    return { ok: true, items, ...(all.length > limit && last ? { next: last.session.startedAt } : {}) };
  }

  /** The one rule for every "/people/:id" read: oneself, or friends. */
  async canView(viewer: string, ownerId: string): Promise<boolean> {
    if (viewer === ownerId) return true;
    return this.areFriends(viewer, ownerId);
  }

  async profile(viewer: string, ownerId: string): Promise<FollowsResult<{ person: PersonProfile }>> {
    if (!(await this.canView(viewer, ownerId))) return NO_PERSON;
    const info = await this.people(ownerId);
    if (!info) return NO_PERSON;
    return {
      ok: true,
      person: {
        id: ownerId,
        displayName: info.displayName,
        hasAvatar: info.hasAvatar,
        hasCover: info.hasCover,
        ...(info.coverUpdatedAt !== undefined ? { coverUpdatedAt: info.coverUpdatedAt } : {}),
        friendCount: (await this.friendIds(ownerId)).length,
      },
    };
  }

  async deleteAllOf(accountId: string): Promise<void> {
    await this.repo.deleteAllOf(accountId);
  }

  /** Both rows ACCEPTED (a single row left from the old one-way follows does not count). */
  private async areFriends(a: string, b: string): Promise<boolean> {
    const [ab, ba] = await Promise.all([this.repo.find(a, b), this.repo.find(b, a)]);
    return ab?.status === 'ACCEPTED' && ba?.status === 'ACCEPTED';
  }

  private async friendIds(id: string): Promise<string[]> {
    const rows = (await this.repo.listByFollower(id)).filter((f) => f.status === 'ACCEPTED');
    const ok = await Promise.all(rows.map(async (f) => ((await this.repo.find(f.followeeId, id))?.status === 'ACCEPTED' ? f.followeeId : undefined)));
    return ok.filter((x): x is string => x !== undefined);
  }

  private async relation(me: string, other: string): Promise<Relation> {
    if (me === other) return 'SELF';
    return (await this.areFriends(me, other)) ? 'FRIEND' : 'NONE';
  }

  private async card(id: string): Promise<PersonCard | undefined> {
    const info = await this.people(id);
    return info && { id, displayName: info.displayName, hasAvatar: info.hasAvatar };
  }

  /** The owner of a code that still works; wrong or expired codes count as a wrong try. */
  private async byCode(me: string, rawCode: unknown, now: number): Promise<string | { ok: false; error: FollowsError; message: string }> {
    const key = `follow-code:${me}`;
    if ((await this.attempts.since(key, now - HOUR)).length >= this.config.maxCodeTriesPerHour)
      return { ok: false, error: 'TOO_MANY_TRIES', message: 'Nhập sai mã quá nhiều lần. Thử lại sau một giờ.' };
    const code = normalizeCode(rawCode);
    const hit = code.length === CODE_LENGTH ? await this.repo.findAccountByCode(code) : undefined;
    const valid = hit && (hit.accountId === me || (hit.issuedAt !== undefined && now < hit.issuedAt + this.config.inviteTtlMs));
    if (!hit || !valid) {
      await this.attempts.record(key, now);
      return NO_CODE;
    }
    return hit.accountId;
  }

  private async freshCode(): Promise<string> {
    for (let i = 0; i < 10; i++) {
      const code = this.newCode();
      if (!(await this.repo.findAccountByCode(code))) return code;
    }
    throw new Error('Không tạo được mã kết bạn mới.');
  }
}
