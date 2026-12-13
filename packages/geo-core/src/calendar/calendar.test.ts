import { describe, expect, it } from 'vitest';
import { addDays, addMonths, daysBetween, isIsoDate, localDate, monthGrid, weekDays, weekStart, weekdayIndex } from './dates';
import { describeWorkout, displayStatus, formatDuration, parsePaceInput, workoutTypeInfo, WORKOUT_TYPES } from './workouts';

describe('calendar dates', () => {
  it('accepts only real YYYY-MM-DD days', () => {
    expect(isIsoDate('2026-12-13')).toBe(true);
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2026-13-01')).toBe(false);
    expect(isIsoDate('13/12/2026')).toBe(false);
    expect(isIsoDate(20261213)).toBe(false);
  });

  it('weeks start on Monday', () => {
    expect(weekdayIndex('2026-12-14')).toBe(0); // Monday
    expect(weekdayIndex('2026-12-13')).toBe(6); // Sunday
    expect(weekStart('2026-12-13')).toBe('2026-12-07');
    expect(weekDays('2026-12-16')).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
  });

  it('adds days across months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(daysBetween('2026-12-13', '2027-01-01')).toBe(19);
    expect(daysBetween('2027-01-01', '2026-12-13')).toBe(-19);
  });

  it('adds months, clamping to the last day', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2026-12-13', 1)).toBe('2027-01-13');
    expect(addMonths('2026-01-15', -1)).toBe('2025-12-15');
  });

  it('builds a month as whole Monday-first weeks', () => {
    const dec = monthGrid('2026-12-13');
    expect(dec.year).toBe(2026);
    expect(dec.month).toBe(12);
    expect(dec.weeks[0]![0]).toBe('2026-11-30'); // 1 Dec 2026 is a Tuesday
    expect(dec.weeks.at(-1)!.at(-1)).toBe('2027-01-03');
    expect(dec.weeks).toHaveLength(5);
    for (const w of dec.weeks) expect(w).toHaveLength(7);
    // February 2027 starts on Monday and has exactly 4 weeks
    expect(monthGrid('2027-02-10').weeks).toHaveLength(4);
    // August 2026: Saturday 1st, 31 days -> 6 rows
    expect(monthGrid('2026-08-01').weeks).toHaveLength(6);
  });

  it('reads the calendar day in Vietnam time', () => {
    // 2026-12-13 16:59:59 UTC = 23:59:59 in Vietnam; one second later it is the 14th there.
    expect(localDate(Date.UTC(2026, 11, 13, 16, 59, 59))).toBe('2026-12-13');
    expect(localDate(Date.UTC(2026, 11, 13, 17, 0, 0))).toBe('2026-12-14');
    expect(localDate(Date.UTC(2026, 11, 13, 17, 0, 0), 'UTC')).toBe('2026-12-13');
  });
});

describe('training workouts', () => {
  it('has four types, each with its own colour and a description', () => {
    expect(WORKOUT_TYPES.map((t) => t.type)).toEqual(['EASY', 'TEMPO', 'LONG', 'INTERVAL']);
    expect(new Set(WORKOUT_TYPES.map((t) => t.color)).size).toBe(4);
    for (const t of WORKOUT_TYPES) expect(t.description.length).toBeGreaterThan(10);
    expect(workoutTypeInfo('LONG').label).toBe('Long Run');
  });

  it('shows a past workout still planned as missed, without changing the stored status', () => {
    expect(displayStatus({ date: '2026-12-12', status: 'PLANNED' }, '2026-12-13')).toBe('MISSED');
    expect(displayStatus({ date: '2026-12-13', status: 'PLANNED' }, '2026-12-13')).toBe('PLANNED');
    expect(displayStatus({ date: '2026-12-12', status: 'DONE' }, '2026-12-13')).toBe('DONE');
    expect(displayStatus({ date: '2026-12-20', status: 'SKIPPED' }, '2026-12-13')).toBe('SKIPPED');
  });

  it('describes a workout in one line', () => {
    expect(describeWorkout({ type: 'EASY', distanceMeters: 8000, targetPaceSecondsPerKm: 390 })).toBe('8 km · 6:30 /km');
    expect(describeWorkout({ type: 'TEMPO', durationSeconds: 2700 })).toBe('45 phút');
    expect(describeWorkout({ type: 'INTERVAL', intervals: { reps: 6, repMeters: 800, repPaceSecondsPerKm: 240, restSeconds: 90 } })).toBe(
      '6 × 800 m · 4:00 /km · nghỉ 1 phút 30 giây',
    );
    expect(formatDuration(3900)).toBe('1 giờ 05 phút');
  });

  it('reads a pace typed as m:ss', () => {
    expect(parsePaceInput('5:30')).toBe(330);
    expect(parsePaceInput(' 4.05 ')).toBe(245);
    expect(parsePaceInput('5:75')).toBeUndefined();
    expect(parsePaceInput('nhanh')).toBeUndefined();
    expect(parsePaceInput('')).toBeUndefined();
  });
});
