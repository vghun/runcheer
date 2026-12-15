import { describe, expect, it } from 'vitest';
import { fileSourceShort, prBadgeLive, runCardWhen } from './run-card-text';

describe('run card text', () => {
  it('writes the start in Vietnam time with the weekday', () => {
    // 22:30 UTC on Monday 14/12/2026 is 05:30 on Tuesday 15/12 in Vietnam.
    expect(runCardWhen(Date.UTC(2026, 11, 14, 22, 30))).toBe('Thứ Ba, 15/12/2026 · 05:30');
    expect(runCardWhen(Date.UTC(2026, 11, 12, 23, 10))).toBe('Chủ nhật, 13/12/2026 · 06:10');
  });

  it('moves the PR badge only for a run of the last 7 days', () => {
    const now = Date.UTC(2026, 11, 16, 3);
    expect(prBadgeLive(now - 2 * 86_400_000, now)).toBe(true);
    expect(prBadgeLive(now - 8 * 86_400_000, now)).toBe(false);
  });

  it('keeps the maker and drops the device', () => {
    expect(fileSourceShort('Từ Garmin · Forerunner 55')).toBe('FILE · Garmin');
    expect(fileSourceShort('Từ Strava')).toBe('FILE · Strava');
    expect(fileSourceShort(undefined)).toBe('FILE');
  });
});
