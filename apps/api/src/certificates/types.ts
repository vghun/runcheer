/**
 * Certificates (owner's decision 14/12/2026): a Runner issues one for a personal record (PR), a race or any finished
 * run, and shares it by a link that needs no sign-in. Only "which run, which record, which part of the route" is
 * stored: the public page reads the stored run and works every figure out again with geo-core.
 */
export type CertificateKind = 'PR' | 'RACE' | 'RUN';

export const EFFORT_KEYS = ['1K', '5K', '10K', 'HALF', 'FULL', 'LONGEST'] as const;
export type EffortKey = (typeof EFFORT_KEYS)[number];

export interface CertificateRecord {
  id: string;
  runnerId: string;
  sessionId: string;
  kind: CertificateKind;
  /** PR only: which record. */
  effortKey?: EffortKey;
  /** Print the names of the people who cheered (spectators' messages), as signatures. */
  withSignatures: boolean;
  /** Route points the public page may show (both included); absent: no drawing. */
  routeFrom?: number;
  routeTo?: number;
  /** sha256 of the link token. */
  tokenHash: string;
  createdAt: number;
  revokedAt?: number;
}

export interface CertificateRepository {
  insert(c: CertificateRecord): Promise<void>;
  update(c: CertificateRecord): Promise<void>;
  findById(id: string): Promise<CertificateRecord | undefined>;
  findByTokenHash(hash: string): Promise<CertificateRecord | undefined>;
  /** Newest first. */
  listByRunner(runnerId: string): Promise<CertificateRecord[]>;
  delete(id: string): Promise<void>;
  deleteBySession(sessionId: string): Promise<void>;
  deleteByRunner(runnerId: string): Promise<void>;
}

/** Proposed limits, not approved by the owner. */
export interface CertificatesConfig {
  /** Certificates per Runner. */
  maxPerRunner: number;
  /** Names printed as signatures; the rest become "và N người khác". */
  maxSignatures: number;
}

/** What the service needs of a spectator's message: who wrote it (browser key hash), the name typed, hidden or not. */
export interface SignatureSource {
  authorKeyHash: string;
  authorName?: string;
  hidden: boolean;
  createdAt: number;
}
