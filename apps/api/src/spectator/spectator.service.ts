import type { ShareLinksService } from '../share-links/index.js';
import type { RaceRecord } from '../races/types.js';
import { buildSnapshot, type SessionRecord, type SessionsService, type SpectatorSnapshotData } from '../sessions/index.js';

export type SpectatorTarget = { ok: true; runnerId: string; race?: RaceRecord; session?: SessionRecord } | { ok: false; message: string };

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

  /**
   * What a link opens: its Runner, the race (RACE links) and the run, checked with the share-link rules.
   * A RACE link before the start has a race and no run. Used by the snapshot and by messages.
   */
  async resolveTarget(token: string, now: number): Promise<SpectatorTarget> {
    const fail: SpectatorTarget = { ok: false, message: NOT_ACCESSIBLE };
    const resolved = await this.links.resolveToken(token, now);
    if (!resolved.ok) return fail;

    let race: RaceRecord | undefined;
    let session: SessionRecord | undefined;
    if (resolved.link.scope.kind === 'RACE') {
      race = await this.races?.getRecord(resolved.link.scope.raceId);
      if (!race || race.runnerId !== resolved.runnerId) return fail;
      session = await this.sessions.findByRace(race.runnerId, race.id);
      if (!session) return { ok: true, runnerId: race.runnerId, race };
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
    return { ok: true, runnerId: session.runnerId, session, ...(race ? { race } : {}) };
  }

  async snapshotForToken(token: string, now: number): Promise<SpectatorResult> {
    const fail: SpectatorResult = { ok: false, message: NOT_ACCESSIBLE };
    const target = await this.resolveTarget(token, now);
    if (!target.ok) return fail;
    const name = await this.runnerName(target.runnerId);
    if (!name) return fail;
    // A race link before the start: the race itself (route and scheduled time, no progress).
    if (!target.session) return target.race ? { ok: true, snapshot: scheduledSnapshot(target.race, name, now) } : fail;
    return { ok: true, snapshot: buildSnapshot(target.session, name, target.race?.scheduledStartAt) };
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
