/**
 * A friendship is stored as two rows, A->B and B->A, both ACCEPTED (migration 012). PENDING is no longer written;
 * the value stays in the type because the column allows it.
 */
export type FollowStatus = 'PENDING' | 'ACCEPTED';

export interface FollowRecord {
  followerId: string;
  followeeId: string;
  status: FollowStatus;
  createdAt: number;
  acceptedAt?: number;
}

/** An invite code and when it was issued (undefined for codes from before migration 012: treated as expired). */
export interface InviteCode {
  code: string;
  issuedAt?: number;
}

export interface FollowsRepository {
  /** The invite code of an account (absent until first asked for). */
  findCode(accountId: string): Promise<InviteCode | undefined>;
  findAccountByCode(code: string): Promise<{ accountId: string; issuedAt?: number } | undefined>;
  /** Sets or replaces the account's code: the old one stops working. */
  setCode(accountId: string, code: string, issuedAt: number): Promise<void>;
  find(followerId: string, followeeId: string): Promise<FollowRecord | undefined>;
  /** Both rows of a friendship, in one statement. Already friends: unchanged. */
  saveFriendship(a: string, b: string, at: number): Promise<void>;
  /** Both rows, in one statement. */
  removeFriendship(a: string, b: string): Promise<void>;
  listByFollower(followerId: string): Promise<FollowRecord[]>;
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
  /** Friends per Runner. */
  maxFriends: number;
  /** How long an invite link works after it is issued. */
  inviteTtlMs: number;
  /** Wrong invite codes per account per hour. */
  maxCodeTriesPerHour: number;
  /** Runs per page of the feed, and the most one page may ask for. */
  feedPageSize: number;
  feedMaxPageSize: number;
}
