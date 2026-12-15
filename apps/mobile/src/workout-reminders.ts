import AsyncStorage from '@react-native-async-storage/async-storage';
import { addDays, localDate } from '@runcheer/geo-core';
import * as Notifications from 'expo-notifications';
import { listWorkouts } from './api';
import { askNotificationPermission } from './notifications';
import { parseReminderSettings, planReminders, REMINDER_DAYS, type ReminderSettings } from './workout-reminder-plan';

/**
 * Schedules the morning workout reminders on the phone (local notifications: they show with no network). The text is
 * taken when the app last looked at the plan; a coach's later change shows after the app is opened again.
 */
const KEY = 'runcheer.workoutReminder';
const PREFIX = 'workout-reminder-';

export async function loadReminderSettings(): Promise<ReminderSettings> {
  return parseReminderSettings(await AsyncStorage.getItem(KEY).catch(() => null));
}

export async function saveReminderSettings(s: ReminderSettings): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(s)).catch(() => undefined);
  if (s.on) await askNotificationPermission().catch(() => false);
  await syncWorkoutReminders();
}

/** Drops the reminders scheduled before and schedules the next days again from the plan on the server. */
export async function syncWorkoutReminders(): Promise<void> {
  try {
    const settings = await loadReminderSettings();
    const pending = await Notifications.getAllScheduledNotificationsAsync();
    const old = pending.filter((n) => n.identifier.startsWith(PREFIX));
    if (!settings.on) {
      await Promise.all(old.map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
      return;
    }
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    const today = localDate(Date.now());
    const data = await listWorkouts(today, addDays(today, REMINDER_DAYS - 1));
    const plan = planReminders({ own: data.workouts, assigned: data.assigned ?? [], personal: data.personal ?? [] }, settings, Date.now());
    await Promise.all(old.map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
    for (const r of plan) {
      await Notifications.scheduleNotificationAsync({
        identifier: r.id,
        content: { title: r.title, body: r.body, sound: true, data: { open: 'today' } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(r.at) },
      });
    }
  } catch {
    // Offline or signed out: what was scheduled before stays; tried again next time.
  }
}
