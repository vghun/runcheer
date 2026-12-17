import type { EventDistance, RaceRecord } from '../races/types.js';
import type { SessionRecord } from '../sessions/types.js';
import type { Stroke, WishCard } from '../signatures/types.js';
import { routeLengthMeters, skippedMeters } from './geo.js';

/**
 * The award ("bằng khen", owner's decision 14/12/2026): the app issues it by itself, no button, nothing stored.
 * Only for a race the Runner called a race ("Giải chạy") at least 24 h before the run really started (the start
 * time is the run's own, so moving the planned time changes nothing), run in full (95%). Proposed values, the
 * same as geo-core `DEFAULT_AWARD_CONFIG`; the phone shows the reason with geo-core `awardReasonText`.
 */
export const AWARD = { minLeadMs: 24 * 3_600_000, minCoverage: 0.95 } as const;

export type AwardReason = 'NOT_EVENT' | 'NOT_ENDED' | 'RACE_TOO_LATE' | 'INCOMPLETE';

export type AwardView =
  | {
      eligible: true;
      race: { name: string; eventDistance: EventDistance; eventMeters?: number; bib?: string };
      /** Drawn signatures only, not hidden, in the Runner's order: for app builds before 17/12/2026. */
      signatures: Stroke[][];
      /** Each supporter's card (typed wish and/or drawn signature), not hidden, in the Runner's order. */
      cards: WishCard[];
    }
  | { eligible: false; reason: AwardReason };

/**
 * Distance run: the watch's (FILE), or the furthest progress along the route less the parts skipped (ESTIMATED;
 * turning back early is not running the route in full).
 */
export const ranMetersOf = (run: SessionRecord): number =>
  run.source === 'FILE' && run.import
    ? run.import.distanceMeters
    : Math.max(0, (run.samples.at(-1)?.progressMeters ?? 0) - skippedMeters(run.samples, run.startedAt));

export async function awardFor(run: SessionRecord, race: RaceRecord | undefined, signatures: (raceId: string) => Promise<WishCard[]>): Promise<AwardView> {
  if (!race || race.runnerId !== run.runnerId || race.kind !== 'EVENT' || !race.eventDistance) return { eligible: false, reason: 'NOT_EVENT' };
  if (run.endedAt === undefined) return { eligible: false, reason: 'NOT_ENDED' };
  if (race.createdAt > run.startedAt - AWARD.minLeadMs) return { eligible: false, reason: 'RACE_TOO_LATE' };
  const routeMeters = routeLengthMeters(race.route.points);
  if (!(routeMeters > 0) || ranMetersOf(run) < routeMeters * AWARD.minCoverage) return { eligible: false, reason: 'INCOMPLETE' };
  const cards = await signatures(race.id);
  return {
    eligible: true,
    race: {
      name: race.name,
      eventDistance: race.eventDistance,
      ...(race.eventMeters !== undefined ? { eventMeters: race.eventMeters } : {}),
      ...(race.bib ? { bib: race.bib } : {}),
    },
    signatures: cards.filter((c) => c.strokes.length > 0).map((c) => c.strokes),
    cards,
  };
}
