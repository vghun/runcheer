import type { FollowRecord, FollowsRepository, InviteCode } from './types.js';

/** For tests and local runs. */
export class InMemoryFollowsRepository implements FollowsRepository {
  private readonly codes = new Map<string, InviteCode>();
  private follows: FollowRecord[] = [];

  async findCode(accountId: string) {
    const c = this.codes.get(accountId);
    return c && { ...c };
  }
  async findAccountByCode(code: string) {
    const hit = [...this.codes].find(([, c]) => c.code === code);
    return hit && { accountId: hit[0], ...(hit[1].issuedAt !== undefined ? { issuedAt: hit[1].issuedAt } : {}) };
  }
  async setCode(accountId: string, code: string, issuedAt: number) {
    this.codes.set(accountId, { code, issuedAt });
  }
  async find(followerId: string, followeeId: string) {
    const f = this.follows.find((x) => x.followerId === followerId && x.followeeId === followeeId);
    return f && { ...f };
  }
  async saveFriendship(a: string, b: string, at: number) {
    for (const [x, y] of [[a, b], [b, a]] as const) {
      const existing = this.follows.find((f) => f.followerId === x && f.followeeId === y);
      if (existing) {
        existing.status = 'ACCEPTED';
        existing.acceptedAt ??= at;
      } else this.follows.push({ followerId: x, followeeId: y, status: 'ACCEPTED', createdAt: at, acceptedAt: at });
    }
  }
  async removeFriendship(a: string, b: string) {
    this.follows = this.follows.filter((x) => !((x.followerId === a && x.followeeId === b) || (x.followerId === b && x.followeeId === a)));
  }
  async listByFollower(id: string) { return this.follows.filter((x) => x.followerId === id).map((f) => ({ ...f })); }
  async deleteAllOf(id: string) {
    this.codes.delete(id);
    this.follows = this.follows.filter((x) => x.followerId !== id && x.followeeId !== id);
  }
}
