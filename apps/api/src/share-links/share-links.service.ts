import { generateToken, hashToken } from './token.js';
import type {
  RaceDirectory,
  SessionDirectory,
  SessionInfo,
  ShareLink,
  ShareLinkConfig,
  ShareLinkRecord,
  ShareLinkRepository,
  ShareScope,
} from './types.js';

export const DEFAULT_SHARE_LINK_CONFIG: ShareLinkConfig = { expiryHoursAfterSessionEnd: 24 };

export type CreateLinkResult =
  | {
      ok: true;
      link: ShareLink;
      /** The only time the token exists in clear text. Show it (or the link built from it) now. */
      token: string;
    }
  | { ok: false; reason: 'SESSION_NOT_FOUND' | 'RACE_NOT_FOUND'; message: string };

export type ChangeLinkResult = { ok: true; link: ShareLink } | { ok: false; reason: 'LINK_NOT_FOUND'; message: string };

export type RegenerateLinkResult =
  | { ok: true; link: ShareLink; token: string }
  | { ok: false; reason: 'LINK_NOT_FOUND'; message: string };

export type SessionAccessResult =
  | { ok: true; link: ShareLink; session: SessionInfo }
  | {
      ok: false;
      /** The same for the spectator in every case, so a link does not reveal why it fails. */
      message: string;
      /** For logs only: do not show to spectators. */
      internalReason: 'UNKNOWN_TOKEN' | 'REVOKED' | 'SESSION_NOT_FOUND' | 'WRONG_SESSION' | 'EXPIRED';
    };

const NOT_ACCESSIBLE = 'Liên kết không còn hiệu lực hoặc không hợp lệ.';

function toPublic(record: ShareLinkRecord): ShareLink {
  const link: ShareLink = {
    id: record.id,
    scope: record.scope,
    createdAt: record.createdAt,
    status: record.revokedAt === undefined ? 'ACTIVE' : 'REVOKED',
  };
  if (record.revokedAt !== undefined) link.revokedAt = record.revokedAt;
  return link;
}

/**
 * FR-051: share links. A spectator needs no account: the link holds a random token.
 * - The token is 256 random bits; only its hash is stored.
 * - A link opens one session or all of the Runner's sessions (scope).
 * - The Runner can revoke or regenerate a link at any time; a revoked link opens nothing.
 * - A link stops opening a session `expiryHoursAfterSessionEnd` hours after that session ended.
 * Times are epoch ms passed in by the caller, so the rules are testable. The Runner must already be
 * identified by the caller (accounts are not built yet): this service trusts `runnerId`.
 */
export class ShareLinksService {
  private readonly config: ShareLinkConfig;

  constructor(
    private readonly repository: ShareLinkRepository,
    private readonly sessions: SessionDirectory,
    private readonly newId: () => string,
    config: Partial<ShareLinkConfig> = {},
    /** Needed only for RACE links. */
    private readonly races?: RaceDirectory,
  ) {
    this.config = { ...DEFAULT_SHARE_LINK_CONFIG, ...config };
  }

  async createLink(runnerId: string, scope: ShareScope, now: number): Promise<CreateLinkResult> {
    if (scope.kind === 'SESSION') {
      const session = await this.sessions.getSession(scope.sessionId);
      if (!session || session.runnerId !== runnerId) {
        return { ok: false, reason: 'SESSION_NOT_FOUND', message: 'Không tìm thấy buổi chạy này.' };
      }
    }
    if (scope.kind === 'RACE' && (await this.races?.getRaceOwner(scope.raceId)) !== runnerId) {
      return { ok: false, reason: 'RACE_NOT_FOUND', message: 'Không tìm thấy race này.' };
    }
    return { ok: true, ...(await this.issue(runnerId, scope, now)) };
  }

  /** Stop a link from working. Doing it twice is fine. */
  async revokeLink(runnerId: string, linkId: string, now: number): Promise<ChangeLinkResult> {
    const record = await this.ownedRecord(runnerId, linkId);
    if (!record) return { ok: false, reason: 'LINK_NOT_FOUND', message: 'Không tìm thấy liên kết.' };
    if (record.revokedAt === undefined) {
      record.revokedAt = now;
      await this.repository.update(record);
    }
    return { ok: true, link: toPublic(record) };
  }

  /** Revoke every live link to a race (the race is being deleted, FR-067). */
  /** Removes a link for good (it stops working at once, like a revoke, and leaves the list). */
  async deleteLink(runnerId: string, linkId: string): Promise<ChangeLinkResult> {
    const record = await this.ownedRecord(runnerId, linkId);
    if (!record) return { ok: false, reason: 'LINK_NOT_FOUND', message: 'Không tìm thấy liên kết.' };
    const link = toPublic(record);
    await this.repository.delete(linkId);
    return { ok: true, link };
  }

  /** The links of a race or of one run, when that race or run is deleted. */
  async deleteLinksFor(runnerId: string, target: { raceId: string } | { sessionId: string }): Promise<void> {
    for (const record of await this.repository.listByRunner(runnerId)) {
      const s = record.scope;
      const hit = 'raceId' in target ? s.kind === 'RACE' && s.raceId === target.raceId : s.kind === 'SESSION' && s.sessionId === target.sessionId;
      if (hit) await this.repository.delete(record.id);
    }
  }

  async revokeRaceLinks(runnerId: string, raceId: string, now: number): Promise<void> {
    for (const record of await this.repository.listByRunner(runnerId)) {
      if (record.scope.kind === 'RACE' && record.scope.raceId === raceId && record.revokedAt === undefined) {
        record.revokedAt = now;
        await this.repository.update(record);
      }
    }
  }

  /** Revoke the old link and make a new one with the same scope (a new token). */
  async regenerateLink(runnerId: string, linkId: string, now: number): Promise<RegenerateLinkResult> {
    const record = await this.ownedRecord(runnerId, linkId);
    if (!record) return { ok: false, reason: 'LINK_NOT_FOUND', message: 'Không tìm thấy liên kết.' };
    if (record.revokedAt === undefined) {
      record.revokedAt = now;
      await this.repository.update(record);
    }
    return { ok: true, ...(await this.issue(runnerId, record.scope, now)) };
  }

  async listLinks(runnerId: string): Promise<ShareLink[]> {
    return (await this.repository.listByRunner(runnerId)).map(toPublic);
  }

  /**
   * Can this token open this session right now? The check a spectator's page makes.
   * No account is involved: the token is the permission.
   */
  async resolveForSession(token: string, sessionId: string, now: number): Promise<SessionAccessResult> {
    const fail = (internalReason: Extract<SessionAccessResult, { ok: false }>['internalReason']): SessionAccessResult => ({
      ok: false,
      message: NOT_ACCESSIBLE,
      internalReason,
    });

    const record = await this.repository.findByTokenHash(hashToken(token));
    if (!record) return fail('UNKNOWN_TOKEN');
    if (record.revokedAt !== undefined && record.revokedAt <= now) return fail('REVOKED');

    const session = await this.sessions.getSession(sessionId);
    if (!session || session.runnerId !== record.runnerId) return fail('SESSION_NOT_FOUND');
    if (record.scope.kind === 'SESSION' && record.scope.sessionId !== session.id) return fail('WRONG_SESSION');
    if (record.scope.kind === 'RACE' && record.scope.raceId !== session.raceId) return fail('WRONG_SESSION');

    if (session.endedAt !== undefined && now > session.endedAt + this.config.expiryHoursAfterSessionEnd * 3_600_000) {
      return fail('EXPIRED');
    }
    return { ok: true, link: toPublic(record), session };
  }

  /** Is this token a working link (known, not revoked)? Which session it opens is decided by the caller. */
  async resolveToken(token: string, now: number): Promise<{ ok: true; link: ShareLink; runnerId: string } | { ok: false; message: string }> {
    const record = await this.repository.findByTokenHash(hashToken(token));
    if (!record || (record.revokedAt !== undefined && record.revokedAt <= now)) return { ok: false, message: NOT_ACCESSIBLE };
    return { ok: true, link: toPublic(record), runnerId: record.runnerId };
  }

  private async ownedRecord(runnerId: string, linkId: string): Promise<ShareLinkRecord | undefined> {
    const record = await this.repository.findById(linkId);
    return record && record.runnerId === runnerId ? record : undefined;
  }

  private async issue(runnerId: string, scope: ShareScope, now: number): Promise<{ link: ShareLink; token: string }> {
    const token = generateToken();
    const record: ShareLinkRecord = { id: this.newId(), runnerId, scope, tokenHash: hashToken(token), createdAt: now };
    await this.repository.insert(record);
    return { link: toPublic(record), token };
  }
}
