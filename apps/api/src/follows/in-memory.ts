import type { FollowRecord, FollowsRepository } from './types.js';

/** For tests and local runs. */
export class InMemoryFollowsRepository implements FollowsRepository {
  private readonly codes = new Map<string, string>();
  private follows: FollowRecord[] = [];

  async findCode(accountId: string) { return this.codes.get(accountId); }
  async findAccountByCode(code: string) { return [...this.codes].find(([, c]) => c === code)?.[0]; }
  async setCode(accountId: string, code: string) { this.codes.set(accountId, code); }
  async find(followerId: string, followeeId: string) {
    const f = this.follows.find((x) => x.followerId === followerId && x.followeeId === followeeId);
    return f && { ...f };
  }
  async save(r: FollowRecord) {
    this.follows = this.follows.filter((x) => !(x.followerId === r.followerId && x.followeeId === r.followeeId));
    this.follows.push({ ...r });
  }
  async remove(followerId: string, followeeId: string) {
    this.follows = this.follows.filter((x) => !(x.followerId === followerId && x.followeeId === followeeId));
  }
  async listByFollower(id: string) { return this.follows.filter((x) => x.followerId === id).map((f) => ({ ...f })); }
  async listByFollowee(id: string) { return this.follows.filter((x) => x.followeeId === id).map((f) => ({ ...f })); }
  async deleteAllOf(id: string) {
    this.codes.delete(id);
    this.follows = this.follows.filter((x) => x.followerId !== id && x.followeeId !== id);
  }
}
