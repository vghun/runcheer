import type { RacesService } from '../races/races.service.js';
import type { SessionsService } from '../sessions/sessions.service.js';
import type { FollowsService } from './follows.service.js';

/**
 * A finished run of someone the viewer follows (or the viewer's own): what the owner sees, without heart rate and
 * cadence (owner only). Undefined when not allowed, missing or still running: the caller answers 404.
 */
export async function personRun(follows: FollowsService, sessions: SessionsService, races: RacesService, viewer: string, ownerId: string, sessionId: string) {
  if (!(await follows.canView(viewer, ownerId))) return undefined;
  const result = await sessions.getResult(ownerId, sessionId);
  if (!result.ok || result.session.status !== 'ENDED') return undefined;
  const { ok: _ok, metrics: _metrics, ...rest } = result;
  if (rest.import && rest.session.raceId) {
    const race = await races.getRecord(rest.session.raceId);
    if (race && race.runnerId === ownerId) return { ...rest, raceRoute: race.route };
  }
  return rest;
}
