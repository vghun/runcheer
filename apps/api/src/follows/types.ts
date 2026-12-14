/** PENDING: asked, not yet accepted. ACCEPTED: the follower sees the followee's profile and finished runs. */
export type FollowStatus = 'PENDING' | 'ACCEPTED';

export interface FollowRecord {
  followerId: string;
  followeeId: string;
  status: FollowStatus;
  createdAt: number;
  acceptedAt?: number;
}

export interface FollowsRepository {
  /** The personal profile code of an account (absent until first asked for). */
  findCode(accountId: string): Promise<string | undefined>;
  findAccountByCode(code: string): Promise<string | undefined>;
  /** Sets or replaces the account's code: the old one stops working. */
  setCode(accountId: string, code: string): Promise<void>;
  find(followerId: string, followeeId: string): Promise<FollowRecord | undefined>;
  /** Inserts or replaces the pair. */
  save(record: FollowRecord): Promise<void>;
  remove(followerId: string, followeeId: string): Promise<void>;
  listByFollower(followerId: string): Promise<FollowRecord[]>;
  listByFollowee(followeeId: string): Promise<FollowRecord[]>;
  /** Both directions and the code (account deleted). */
  deleteAllOf(accountId: string): Promise<void>;
}

/** What another Runner may know of an account: never the email. */
export interface PersonInfo {
  displayName: string;
  hasAvatar: boolean;
  hasCover: boolean;
  coverUpdatedAt?: number;
}

export type PersonLookup = (accountId: string) => Promise<PersonInfo | undefined>;

export interface AttemptCounter {
  record(key: string, at: number): Promise<void>;
  since(key: string, since: number): Promise<number[]>;
}

/** Proposed limits, not approved by the owner. */
export interface FollowsConfig {
  /** Accounts one Runner follows or asked to follow. */
  maxFollowing: number;
  /** Requests waiting for one Runner's answer. */
  maxPendingRequests: number;
  /** Wrong profile codes per account per hour. */
  maxCodeTriesPerHour: number;
}
