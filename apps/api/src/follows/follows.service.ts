import { randomInt } from 'node:crypto';
import type { AttemptCounter, FollowRecord, FollowsConfig, FollowsRepository, PersonLookup } from './types.js';

/** Proposed limits, not approved by the owner. */
export const DEFAULT_FOLLOWS_CONFIG: FollowsConfig = {
  maxFollowing: 1000,
  maxPendingRequests: 200,
  maxCodeTriesPerHour: 20,
};

export type FollowsError = 'INVALID_INPUT' | 'NOT_FOUND' | 'LIMIT' | 'TOO_MANY_TRIES';
export type FollowsResult<T> = ({ ok: true } & T) | { ok: false; error: FollowsError; message: string };

/** SELF: the code is the Runner's own. NONE: no follow yet. */
export type Relation = 'SELF' | 'NONE' | 'PENDING' | 'ACCEPTED';

/** A person in a list: the display name and whether there is an avatar. Never the email. */
export interface PersonCard {
  id: string;
  displayName: string;
  hasAvatar: boolean;
}

export interface PersonProfile extends PersonCard {
  hasCover: boolean;
  coverUpdatedAt?: number;
  followerCount: number;
  followingCount: number;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const HOUR = 3_600_000;

const NO_PERSON = { ok: false, error: 'NOT_FOUND', message: 'Không tìm thấy người này.' } as const;
const NO_CODE = { ok: false, error: 'NOT_FOUND', message: 'Mã hồ sơ không đúng hoặc đã được đổi.' } as const;

/** Upper case, no spaces or dashes: what people type from a message (same rule as the coach invite code). */
const normalizeCode = (raw: unknown) => (typeof raw === 'string' ? raw.toUpperCase().replace(/[\s-]/g, '') : '');

/**
 * Following each other (owner's decision 14/12/2026): a Runner asks with the other's personal profile code, the other
 * accepts; only then the follower sees the other's name, photos and finished runs. One way: being followed does not
 * let you see the follower. The followee removes a follower at any time; the follower unfollows at any time.
 * Anyone without an accepted follow gets "not found", the same answer as for an account that does not exist.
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

  /** The Runner's own profile code, made on first use. */
  async myCode(me: string): Promise<FollowsResult<{ code: string }>> {
    const existing = await this.repo.findCode(me);
    if (existing) return { ok: true, code: existing };
    const code = await this.freshCode();
    await this.repo.setCode(me, code);
    return { ok: true, code };
  }

  /** A new code: the old link stops working. Existing follows stay. */
  async renewCode(me: string): Promise<FollowsResult<{ code: string }>> {
    const code = await this.freshCode();
    await this.repo.setCode(me, code);
    return { ok: true, code };
  }

  /** Who a code belongs to (name and avatar only), before asking to follow. */
  async previewCode(me: string, rawCode: unknown, now: number): Promise<FollowsResult<{ person: PersonCard; relation: Relation }>> {
    const owner = await this.byCode(me, rawCode, now);
    if (typeof owner !== 'string') return owner;
    const card = await this.card(owner);
    if (!card) return NO_CODE;
    return { ok: true, person: card, relation: await this.relation(me, owner) };
  }

  /** Asks to follow the owner of the code. Asking again is harmless; an accepted follow stays accepted. */
  async request(me: string, body: unknown, now: number): Promise<FollowsResult<{ person: PersonCard; relation: Relation }>> {
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>)['code'] : undefined;
    const owner = await this.byCode(me, raw, now);
    if (typeof owner !== 'string') return owner;
    const card = await this.card(owner);
    if (!card) return NO_CODE;
    if (owner === me) return { ok: false, error: 'INVALID_INPUT', message: 'Đây là mã hồ sơ của chính bạn.' };
    const existing = await this.repo.find(me, owner);
    if (existing) return { ok: true, person: card, relation: existing.status };
    if ((await this.repo.listByFollower(me)).length >= this.config.maxFollowing)
      return { ok: false, error: 'LIMIT', message: `Bạn đã theo dõi tối đa ${this.config.maxFollowing} người.` };
    if ((await this.repo.listByFollowee(owner)).filter((f) => f.status === 'PENDING').length >= this.config.maxPendingRequests)
      return { ok: false, error: 'LIMIT', message: 'Người này đang có quá nhiều lời mời chờ duyệt. Thử lại sau.' };
    await this.repo.save({ followerId: me, followeeId: owner, status: 'PENDING', createdAt: now });
    return { ok: true, person: card, relation: 'PENDING' };
  }

  /** Cancels a request or stops following. */
  async unfollow(me: string, otherId: string): Promise<FollowsResult<object>> {
    if (!(await this.repo.find(me, otherId))) return NO_PERSON;
    await this.repo.remove(me, otherId);
    return { ok: true };
  }

  async accept(me: string, followerId: string, now: number): Promise<FollowsResult<{ follower: PersonCard }>> {
    const f = await this.repo.find(followerId, me);
    const card = f && (await this.card(followerId));
    if (!f || !card) return NO_PERSON;
    if (f.status !== 'ACCEPTED') await this.repo.save({ ...f, status: 'ACCEPTED', acceptedAt: now });
    return { ok: true, follower: card };
  }

  /** Declines a request or removes a follower: they lose access at once. */
  async removeFollower(me: string, followerId: string): Promise<FollowsResult<object>> {
    if (!(await this.repo.find(followerId, me))) return NO_PERSON;
    await this.repo.remove(followerId, me);
    return { ok: true };
  }

  /** Requests waiting for the Runner, the Runner's followers, and whom the Runner follows (or asked to). */
  async list(me: string): Promise<
    FollowsResult<{
      requests: Array<PersonCard & { at: number }>;
      followers: Array<PersonCard & { since: number }>;
      following: Array<PersonCard & { status: 'PENDING' | 'ACCEPTED'; at: number }>;
    }>
  > {
    const incoming = await this.repo.listByFollowee(me);
    const outgoing = await this.repo.listByFollower(me);
    const withCard = async <T>(rows: FollowRecord[], other: (f: FollowRecord) => string, extra: (f: FollowRecord) => T) =>
      (
        await Promise.all(
          rows.map(async (f) => {
            const card = await this.card(other(f));
            return card ? { ...card, ...extra(f) } : undefined;
          }),
        )
      ).filter((x): x is NonNullable<typeof x> => x !== undefined);
    return {
      ok: true,
      requests: await withCard(incoming.filter((f) => f.status === 'PENDING').sort((a, b) => b.createdAt - a.createdAt), (f) => f.followerId, (f) => ({ at: f.createdAt })),
      followers: await withCard(
        incoming.filter((f) => f.status === 'ACCEPTED').sort((a, b) => (b.acceptedAt ?? 0) - (a.acceptedAt ?? 0)),
        (f) => f.followerId,
        (f) => ({ since: f.acceptedAt ?? f.createdAt }),
      ),
      following: await withCard(outgoing.sort((a, b) => b.createdAt - a.createdAt), (f) => f.followeeId, (f) => ({ status: f.status, at: f.acceptedAt ?? f.createdAt })),
    };
  }

  /** The one rule for every "/people/:id" read: oneself, or an accepted follow. */
  async canView(viewer: string, ownerId: string): Promise<boolean> {
    if (viewer === ownerId) return true;
    return (await this.repo.find(viewer, ownerId))?.status === 'ACCEPTED';
  }

  async profile(viewer: string, ownerId: string): Promise<FollowsResult<{ person: PersonProfile }>> {
    if (!(await this.canView(viewer, ownerId))) return NO_PERSON;
    const info = await this.people(ownerId);
    if (!info) return NO_PERSON;
    const followers = (await this.repo.listByFollowee(ownerId)).filter((f) => f.status === 'ACCEPTED').length;
    const following = (await this.repo.listByFollower(ownerId)).filter((f) => f.status === 'ACCEPTED').length;
    return {
      ok: true,
      person: {
        id: ownerId,
        displayName: info.displayName,
        hasAvatar: info.hasAvatar,
        hasCover: info.hasCover,
        ...(info.coverUpdatedAt !== undefined ? { coverUpdatedAt: info.coverUpdatedAt } : {}),
        followerCount: followers,
        followingCount: following,
      },
    };
  }

  async deleteAllOf(accountId: string): Promise<void> {
    await this.repo.deleteAllOf(accountId);
  }

  private async relation(me: string, other: string): Promise<Relation> {
    if (me === other) return 'SELF';
    return (await this.repo.find(me, other))?.status ?? 'NONE';
  }

  private async card(id: string): Promise<PersonCard | undefined> {
    const info = await this.people(id);
    return info && { id, displayName: info.displayName, hasAvatar: info.hasAvatar };
  }

  private async byCode(me: string, rawCode: unknown, now: number): Promise<string | { ok: false; error: FollowsError; message: string }> {
    const key = `follow-code:${me}`;
    if ((await this.attempts.since(key, now - HOUR)).length >= this.config.maxCodeTriesPerHour)
      return { ok: false, error: 'TOO_MANY_TRIES', message: 'Nhập sai mã quá nhiều lần. Thử lại sau một giờ.' };
    const code = normalizeCode(rawCode);
    const owner = code.length === CODE_LENGTH ? await this.repo.findAccountByCode(code) : undefined;
    if (!owner) {
      await this.attempts.record(key, now);
      return NO_CODE;
    }
    return owner;
  }

  private async freshCode(): Promise<string> {
    for (let i = 0; i < 10; i++) {
      const code = this.newCode();
      if (!(await this.repo.findAccountByCode(code))) return code;
    }
    throw new Error('Không tạo được mã hồ sơ mới.');
  }
}
