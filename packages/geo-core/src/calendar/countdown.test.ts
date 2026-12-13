import { describe, expect, it } from 'vitest';
import { raceCountdown } from './countdown';

// Instants in Vietnam time (UTC+7, no daylight saving).
const vn = (y: number, mo: number, d: number, h = 0, mi = 0) => Date.UTC(y, mo - 1, d, h - 7, mi);

describe('raceCountdown (calendar days, Asia/Ho_Chi_Minh)', () => {
  const race = { name: 'VTCT 7km', scheduledStartAt: vn(2026, 12, 20, 5, 0) };

  it('counts calendar days to the nearest race', () => {
    expect(raceCountdown([race], vn(2026, 12, 13, 9))).toEqual({ kind: 'DAYS', days: 7, name: 'VTCT 7km', text: 'Còn 7 ngày nữa tới VTCT 7km' });
  });

  it('counts by calendar day near midnight, not by 24-hour blocks', () => {
    // 23:59 the day before: 5 hours away, still "1 day".
    expect(raceCountdown([race], vn(2026, 12, 19, 23, 59))).toMatchObject({ kind: 'DAYS', days: 1 });
    // 00:01 the day before that: almost 2 x 24 h away, still 2 days.
    expect(raceCountdown([race], vn(2026, 12, 18, 0, 1))).toMatchObject({ kind: 'DAYS', days: 2 });
    // 23:30 UTC on the 19th is already the 20th in Vietnam: race day.
    expect(raceCountdown([race], Date.UTC(2026, 11, 19, 23, 30))).toMatchObject({ kind: 'TODAY' });
  });

  it('race day, before and after the start', () => {
    const today = { kind: 'TODAY', name: 'VTCT 7km', text: 'Hôm nay là ngày race, chúc bạn chạy tốt!' };
    expect(raceCountdown([race], vn(2026, 12, 20, 0, 0))).toEqual(today);
    expect(raceCountdown([race], vn(2026, 12, 20, 11, 0))).toEqual(today);
  });

  it('hides once the race day has passed, or the race is finished', () => {
    expect(raceCountdown([race], vn(2026, 12, 21, 0, 0))).toBeUndefined();
    expect(raceCountdown([{ ...race, finished: true }], vn(2026, 12, 20, 11))).toBeUndefined();
    expect(raceCountdown([], vn(2026, 12, 13))).toBeUndefined();
  });

  it('picks the nearest race still ahead', () => {
    const races = [
      { name: 'Đã qua', scheduledStartAt: vn(2026, 12, 1, 5) },
      { name: 'Xa', scheduledStartAt: vn(2027, 3, 1, 5) },
      { name: 'Gần', scheduledStartAt: vn(2026, 12, 27, 5) },
      { name: 'Đã chạy', scheduledStartAt: vn(2026, 12, 14, 5), finished: true },
    ];
    expect(raceCountdown(races, vn(2026, 12, 13, 9))).toMatchObject({ name: 'Gần', days: 14 });
  });
});
