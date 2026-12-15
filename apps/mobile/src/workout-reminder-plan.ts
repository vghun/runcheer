import { addDays, describeWorkout, isPlanItem, localDate, todayFocus, workoutTypeInfo, type AssignedWorkout, type FocusItem, type IsoDate, type PersonalPlanDay, type Workout } from '@runcheer/geo-core';

/**
 * The morning workout reminder (owner's decision 16/12/2026): a local notification each day that has a workout not
 * done yet, at the time the Runner picked (default 07:00, proposed). Worked out here without React or the phone's
 * notification centre, so it can be tested; `workout-reminders.ts` schedules what this returns.
 */
export interface ReminderSettings {
  on: boolean;
  hour: number;
  minute: number;
}

export const DEFAULT_REMINDER: ReminderSettings = { on: true, hour: 7, minute: 0 };
/** Proposed: days scheduled ahead (iOS keeps at most 64 pending notifications per app). */
export const REMINDER_DAYS = 14;
/** The times offered: every 15 minutes from 05:00 to 10:00 (proposed). */
export const REMINDER_STEP_MIN = 15;
export const REMINDER_EARLIEST_MIN = 5 * 60;
export const REMINDER_LATEST_MIN = 10 * 60;

const VN_OFFSET_H = 7; // Asia/Ho_Chi_Minh, no daylight saving.
const two = (n: number) => String(n).padStart(2, '0');

export const reminderTimeText = (s: Pick<ReminderSettings, 'hour' | 'minute'>) => `${two(s.hour)}:${two(s.minute)}`;

/** One step earlier or later, kept between 05:00 and 10:00. */
export function stepReminder(s: ReminderSettings, steps: number): ReminderSettings {
  const total = Math.min(REMINDER_LATEST_MIN, Math.max(REMINDER_EARLIEST_MIN, s.hour * 60 + s.minute + steps * REMINDER_STEP_MIN));
  return { ...s, hour: Math.floor(total / 60), minute: total % 60 };
}

/** Stored settings made safe (missing or broken: the default). */
export function parseReminderSettings(raw: string | null | undefined): ReminderSettings {
  try {
    const o = raw ? (JSON.parse(raw) as Partial<ReminderSettings>) : {};
    const ok = (n: unknown, max: number) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max;
    return {
      on: typeof o.on === 'boolean' ? o.on : DEFAULT_REMINDER.on,
      hour: ok(o.hour, 23) ? o.hour! : DEFAULT_REMINDER.hour,
      minute: ok(o.minute, 59) ? o.minute! : DEFAULT_REMINDER.minute,
    };
  } catch {
    return { ...DEFAULT_REMINDER };
  }
}

/** The moment of `hour:minute` on `date`, Vietnam time. */
export function reminderAt(date: IsoDate, hour: number, minute: number): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d, hour - VN_OFFSET_H, minute);
}

const titleOf = (item: FocusItem) => (isPlanItem(item) ? item.workout.title : workoutTypeInfo(item.workout.type).label);
const plannedOf = (item: FocusItem): string | undefined =>
  isPlanItem(item)
    ? item.workout.plannedKm !== undefined
      ? `${item.workout.plannedKm.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km`
      : undefined
    : describeWorkout(item.workout) || undefined;

export interface PlannedReminder {
  /** Same id for the same day: scheduling again replaces it. */
  id: string;
  at: number;
  title: string;
  body: string;
}

/** The reminders of the next days: only days with a workout still to do, only times still ahead. */
export function planReminders(
  data: { own: readonly Workout[]; assigned: readonly AssignedWorkout[]; personal: readonly PersonalPlanDay[] },
  settings: ReminderSettings,
  now: number,
  days = REMINDER_DAYS,
): PlannedReminder[] {
  if (!settings.on) return [];
  const today = localDate(now);
  const out: PlannedReminder[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i);
    const at = reminderAt(date, settings.hour, settings.minute);
    if (at <= now) continue;
    const todo = todayFocus(data.own, data.assigned, date, data.personal).today.filter((x) => x.workout.status === 'PLANNED');
    const first = todo[0];
    if (!first) continue;
    const planned = plannedOf(first);
    const more = todo.length > 1 ? ` và ${todo.length - 1} bài khác` : '';
    out.push({
      id: `workout-reminder-${date}`,
      at,
      title: 'Bài tập hôm nay',
      body: `${titleOf(first)}${planned ? ` · ${planned}` : ''}${more}. Mở RunCheer để xem các bước.`,
    });
  }
  return out;
}
