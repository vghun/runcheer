import type { ShareLinksService } from '../share-links/index.js';
import type { RaceRecord } from '../races/types.js';
import { buildSnapshot, type SessionRecord, type SessionsService, type SpectatorSnapshotData } from '../sessions/index.js';

export type SpectatorResult = { ok: true; snapshot: SpectatorSnapshotData } | { ok: false; message: string };

const NOT_ACCESSIBLE = 'Liên kết không còn hiệu lực hoặc không hợp lệ.';

/**
 * FR-052 server side. The token in the address is the only permission (CLAUDE.md rule 8):
 * - a link opens one session, or (scope ALL_SESSIONS) the Runner's live session, else the one that ended last;
 * - revoked, unknown, expired and "no such session" all give the same answer, so a link does not reveal why it fails;
 * - the snapshot holds the display name only, never the account id or email.
 */
export class SpectatorService {
  constructor(
    private readonly links: ShareLinksService,
    private readonly sessions: SessionsService,
    /** Display name of a Runner, or undefined when the account no longer exists. */
    private readonly runnerName: (runnerId: string) => Promise<string | undefined>,
    /** Needed only for RACE links. */
    private readonly races?: { getRecord(raceId: string): Promise<RaceRecord | undefined> },
  ) {}

  async snapshotForToken(token: string, now: number): Promise<SpectatorResult> {
    const fail: SpectatorResult = { ok: false, message: NOT_ACCESSIBLE };
    const resolved = await this.links.resolveToken(token, now);
    if (!resolved.ok) return fail;

    // A race link: before the start, the race itself (route and scheduled time, no progress); after, its run.
    let race: RaceRecord | undefined;
    let session: SessionRecord | undefined;
    if (resolved.link.scope.kind === 'RACE') {
      race = await this.races?.getRecord(resolved.link.scope.raceId);
      if (!race || race.runnerId !== resolved.runnerId) return fail;
      session = await this.sessions.findByRace(race.runnerId, race.id);
      if (!session) {
        const name = await this.runnerName(race.runnerId);
        return name ? { ok: true, snapshot: scheduledSnapshot(race, name, now) } : fail;
      }
    } else {
      session =
        resolved.link.scope.kind === 'SESSION'
          ? await this.sessions.getRecord(resolved.link.scope.sessionId)
          : await this.sessions.currentOrLatestOf(resolved.runnerId);
    }
    if (!session) return fail;

    // Ownership and the 24 h expiry after the session ended are checked by the share-link rules.
    const access = await this.links.resolveForSession(token, session.id, now);
    if (!access.ok) return fail;

    const name = await this.runnerName(session.runnerId);
    if (!name) return fail;
    return { ok: true, snapshot: buildSnapshot(session, name, race?.scheduledStartAt) };
  }
}

/** A race not started yet: what spectators can see before race day. No start time, no progress, no position. */
function scheduledSnapshot(race: RaceRecord, runnerName: string, now: number): SpectatorSnapshotData {
  return {
    runnerName,
    raceName: race.name,
    status: 'SCHEDULED',
    scheduledStartAt: race.scheduledStartAt,
    asOf: now,
    route: race.route,
    checkpoints: race.checkpoints,
    samples: [],
  };
}
