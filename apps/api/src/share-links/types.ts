/** What a share link opens: one session, every session of the Runner (FR-051), or one race before and during its run (FR-063). */
export type ShareScope = { kind: 'SESSION'; sessionId: string } | { kind: 'ALL_SESSIONS' } | { kind: 'RACE'; raceId: string };

/** The part of a session that share links care about. */
export interface SessionInfo {
  id: string;
  runnerId: string;
  /** The race the session came from, when it did. */
  raceId?: string;
  /** Epoch ms when the session ended; absent while it is live. */
  endedAt?: number;
}

/** Where sessions come from (the database, later). */
export interface SessionDirectory {
  getSession(sessionId: string): Promise<SessionInfo | undefined>;
}

/** Where races come from: only the owner is needed to check a link. */
export interface RaceDirectory {
  getRaceOwner(raceId: string): Promise<string | undefined>;
}

/** What is stored. The token itself is never stored, only its hash. */
export interface ShareLinkRecord {
  id: string;
  runnerId: string;
  scope: ShareScope;
  tokenHash: string;
  createdAt: number;
  revokedAt?: number;
}

/** What the Runner sees in a list: no token, no hash. */
export interface ShareLink {
  id: string;
  scope: ShareScope;
  createdAt: number;
  revokedAt?: number;
  status: 'ACTIVE' | 'REVOKED';
}

export interface ShareLinkRepository {
  insert(record: ShareLinkRecord): Promise<void>;
  update(record: ShareLinkRecord): Promise<void>;
  findById(id: string): Promise<ShareLinkRecord | undefined>;
  findByTokenHash(tokenHash: string): Promise<ShareLinkRecord | undefined>;
  listByRunner(runnerId: string): Promise<ShareLinkRecord[]>;
  delete(id: string): Promise<void>;
}

export interface ShareLinkConfig {
  /** A link stops opening a session this many hours after the session ended. SRS v1.2 proposed default: 24. */
  expiryHoursAfterSessionEnd: number;
}
