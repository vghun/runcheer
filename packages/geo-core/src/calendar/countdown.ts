import { daysBetween, localDate, VIETNAM_TIME_ZONE } from './dates';

export interface CountdownRace {
  name: string;
  /** Epoch ms of the scheduled start. */
  scheduledStartAt: number;
  /** A race already run (FINISHED) is not counted down to. */
  finished?: boolean;
}

export type RaceCountdown =
  | { kind: 'DAYS'; days: number; name: string; text: string }
  | { kind: 'TODAY'; name: string; text: string };

/**
 * The line at the top of the home screen: the nearest race still ahead, counted in calendar days in
 * `timeZone` (Asia/Ho_Chi_Minh), not in 24-hour blocks: a race tomorrow at 05:00 is "1 ngày" even at 23:59.
 * Nothing (undefined) when no race is ahead, so the line is hidden.
 */
export function raceCountdown(races: readonly CountdownRace[], nowMs: number, timeZone: string = VIETNAM_TIME_ZONE): RaceCountdown | undefined {
  const today = localDate(nowMs, timeZone);
  let best: { race: CountdownRace; days: number } | undefined;
  for (const race of races) {
    if (race.finished) continue;
    const days = daysBetween(today, localDate(race.scheduledStartAt, timeZone));
    if (days < 0) continue;
    if (!best || days < best.days || (days === best.days && race.scheduledStartAt < best.race.scheduledStartAt)) best = { race, days };
  }
  if (!best) return undefined;
  if (best.days === 0) return { kind: 'TODAY', name: best.race.name, text: 'Hôm nay là ngày race, chúc bạn chạy tốt!' };
  return { kind: 'DAYS', days: best.days, name: best.race.name, text: `Còn ${best.days} ngày nữa tới ${best.race.name}` };
}
