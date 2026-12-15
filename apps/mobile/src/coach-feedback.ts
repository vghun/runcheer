import AsyncStorage from '@react-native-async-storage/async-storage';
import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import { coachFeedback } from './api';
import { feedbackNotices, nextSeen, parseSeen } from './coach-feedback-plan';
import { readToken } from './storage';

/**
 * Coach notifications: asks the server for members' replies newer than what this phone has seen and shows them as
 * local notifications (no push server: the free Apple ID cannot sign push). Called when the app opens, every minute
 * while it is open, and from the background task when iOS lets it run (at least 15 minutes apart, iOS decides when).
 */
const SEEN_KEY = 'runcheer.coachFeedback.seenAt';
export const COACH_FEEDBACK_TASK = 'runcheer-coach-feedback';
/** Minutes asked of iOS between background checks; iOS treats it as a minimum. Proposed value. */
const BACKGROUND_MINUTES = 15;

let running: Promise<void> | undefined;

export function checkCoachFeedback(): Promise<void> {
  // The foreground timer and the background task may meet: one check at a time.
  running ??= check().finally(() => { running = undefined; });
  return running;
}

async function check(): Promise<void> {
  try {
    if (!(await readToken())) return;
    const prev = parseSeen(await AsyncStorage.getItem(SEEN_KEY));
    const { items, now } = await coachFeedback(prev ?? 0);
    if (prev !== undefined && (await Notifications.getPermissionsAsync()).granted) {
      for (const n of feedbackNotices(items)) {
        await Notifications.scheduleNotificationAsync({ identifier: n.id, content: { title: n.title, body: n.body, sound: true, data: n.data }, trigger: null });
      }
    }
    await AsyncStorage.setItem(SEEN_KEY, String(nextSeen(prev, items, now)));
  } catch {
    // Offline, signed out, or an API older than this check: tried again next time.
  }
}

/** Asks iOS to run the check in the background. Registering again is harmless. */
export async function registerCoachFeedbackTask(): Promise<void> {
  try {
    if ((await BackgroundTask.getStatusAsync()) !== BackgroundTask.BackgroundTaskStatus.Available) return;
    await BackgroundTask.registerTaskAsync(COACH_FEEDBACK_TASK, { minimumInterval: BACKGROUND_MINUTES });
  } catch {
    // Not available (e.g. Background App Refresh turned off): the check still runs when the app is open.
  }
}
