import type { AssignedWorkout, PersonalPlanDay, Workout } from '@runcheer/geo-core';
import { describe, expect, it } from 'vitest';
import { parseReminderSettings, planReminders, reminderAt, stepReminder } from './workout-reminder-plan';

const day = (date: string, title: string, status: 'PLANNED' | 'DONE' | 'SKIPPED' = 'PLANNED', plannedKm?: number) =>
  ({ id: `p-${date}-${title}`, date, title, detail: '', status, createdAt: 1, ...(plannedKm !== undefined ? { plannedKm } : {}) }) as unknown as PersonalPlanDay;
const none = { own: [] as Workout[], assigned: [] as AssignedWorkout[] };

describe('morning workout reminder', () => {
  // 16/12/2026 05:00 in Vietnam.
  const now = Date.UTC(2026, 11, 15, 22, 0);

  it('reminds at 07:00 Vietnam time on days with a workout to do', () => {
    const r = planReminders({ ...none, personal: [day('2026-12-16', 'Tempo', 'PLANNED', 8), day('2026-12-18', 'Easy')] }, { on: true, hour: 7, minute: 0 }, now);
    expect(r.map((x) => x.id)).toEqual(['workout-reminder-2026-12-16', 'workout-reminder-2026-12-18']);
    expect(r[0]!.at).toBe(reminderAt('2026-12-16', 7, 0));
    expect(new Date(r[0]!.at).toISOString()).toBe('2026-12-16T00:00:00.000Z');
    expect(r[0]!.body).toContain('Tempo · 8 km');
  });

  it('skips rest days, finished workouts, a time already past and a switched-off reminder', () => {
    const personal = [day('2026-12-16', 'Tempo', 'DONE'), day('2026-12-17', 'Long run')];
    expect(planReminders({ ...none, personal }, { on: true, hour: 7, minute: 0 }, now).map((x) => x.id)).toEqual(['workout-reminder-2026-12-17']);
    expect(planReminders({ ...none, personal: [day('2026-12-16', 'Tempo')] }, { on: true, hour: 4, minute: 30 }, now)).toEqual([]);
    expect(planReminders({ ...none, personal }, { on: false, hour: 7, minute: 0 }, now)).toEqual([]);
  });

  it('counts the other workouts of the day', () => {
    const r = planReminders({ ...none, personal: [day('2026-12-16', 'Tempo'), day('2026-12-16', 'Core')] }, { on: true, hour: 7, minute: 0 }, now);
    expect(r[0]!.body).toContain('và 1 bài khác');
  });

  it('steps the time by 15 minutes between 05:00 and 10:00 and reads stored settings safely', () => {
    expect(stepReminder({ on: true, hour: 7, minute: 0 }, 2)).toMatchObject({ hour: 7, minute: 30 });
    expect(stepReminder({ on: true, hour: 5, minute: 0 }, -1)).toMatchObject({ hour: 5, minute: 0 });
    expect(stepReminder({ on: true, hour: 9, minute: 45 }, 3)).toMatchObject({ hour: 10, minute: 0 });
    expect(parseReminderSettings(null)).toEqual({ on: true, hour: 7, minute: 0 });
    expect(parseReminderSettings('{"on":false,"hour":8,"minute":15}')).toEqual({ on: false, hour: 8, minute: 15 });
    expect(parseReminderSettings('{"hour":99}')).toEqual({ on: true, hour: 7, minute: 0 });
  });
});
