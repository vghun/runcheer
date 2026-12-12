import { describe, expect, it } from 'vitest';
import { addDays, defaultPick, formatDay, formatTime, localMidnight, pickFromMs, startAt, startProblem, stepDay, stepHour, stepMinute } from './race-time';

// 12/12/2026 10:00 local time.
const now = new Date(2026, 11, 12, 10, 0).getTime();
const today = localMidnight(now);

describe('race start picker (FR-063 create race on the phone)', () => {
  it('defaults to tomorrow 05:00', () => {
    const p = defaultPick(now);
    expect(startAt(p)).toBe(new Date(2026, 11, 13, 5, 0).getTime());
    expect(formatDay(p.day, now)).toBe('Ngày mai · Chủ nhật, 13/12/2026');
  });

  it('wraps hours and steps minutes by 5, snapping odd minutes', () => {
    const p = { day: today, hour: 23, minute: 55 };
    expect(stepHour(p, 1).hour).toBe(0);
    expect(stepHour({ ...p, hour: 0 }, -1).hour).toBe(23);
    expect(stepMinute(p, 1).minute).toBe(0);
    expect(stepMinute({ ...p, minute: 0 }, -1).minute).toBe(55);
    expect(stepMinute({ ...p, minute: 7 }, 1).minute).toBe(10);
    expect(stepMinute({ ...p, minute: 7 }, -1).minute).toBe(5);
    expect(formatTime({ hour: 5, minute: 5 })).toBe('05:05');
  });

  it('never steps the day before today', () => {
    expect(stepDay({ day: today, hour: 5, minute: 0 }, -1, now).day).toBe(today);
    expect(stepDay({ day: today, hour: 5, minute: 0 }, 1, now).day).toBe(addDays(today, 1));
    expect(formatDay(today, now)).toMatch(/^Hôm nay/);
  });

  it('crosses month and year ends by calendar day', () => {
    const dec31 = new Date(2026, 11, 31).getTime();
    expect(addDays(dec31, 1)).toBe(new Date(2027, 0, 1).getTime());
  });

  it('rejects a start time already passed', () => {
    expect(startProblem({ day: today, hour: 9, minute: 55 }, now)).toBeDefined();
    expect(startProblem({ day: today, hour: 10, minute: 5 }, now)).toBeUndefined();
  });

  it('opens on the start time of a race being edited', () => {
    const at = new Date(2026, 11, 13, 5, 35).getTime();
    const p = pickFromMs(at);
    expect(p).toEqual({ day: new Date(2026, 11, 13).getTime(), hour: 5, minute: 35 });
    expect(startAt(p)).toBe(at);
  });
});
