import * as Notifications from 'expo-notifications';
import type { Notifier } from './engine/types';
import { playVoice } from './voices';

/** Local notifications only (no push server). On iOS they also show on an Apple Watch while the iPhone is locked. */
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
const readyId = (raceId: string) => `race-ready-${raceId}`;

/** How long before the scheduled start the "bấm Sẵn sàng" reminder shows. Proposed value. */
const READY_REMINDER_BEFORE_MS = 15 * 60_000;

export async function askNotificationPermission(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  return (await Notifications.requestPermissionsAsync()).granted;
}

async function showNow(title: string, body: string): Promise<void> {
  await Notifications.scheduleNotificationAsync({ content: { title, body, sound: true }, trigger: null });
}

/**
 * Before race day: a reminder to open the app at the start line and press "Sẵn sàng".
 * Scheduling again replaces the earlier one (same id), so a changed start time is followed.
 */
export async function scheduleReadyReminder(race: { id: string; name: string; scheduledStartAt: number }): Promise<void> {
  const at = race.scheduledStartAt - READY_REMINDER_BEFORE_MS;
  await Notifications.cancelScheduledNotificationAsync(readyId(race.id)).catch(() => undefined);
  if (at <= Date.now()) return;
  await Notifications.scheduleNotificationAsync({
    identifier: readyId(race.id),
    content: { title: `${race.name} lúc ${hhmm(race.scheduledStartAt)}`, body: 'Mở RunCheer ở vạch xuất phát và bấm "Sẵn sàng". Race sẽ tự bắt đầu khi bạn rời vạch.', sound: true },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(at) },
  });
}

export async function cancelReadyReminder(raceId: string): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(readyId(raceId)).catch(() => undefined);
}

/** What the run engine calls (also from the background task). */
export const localNotifier: Notifier = {
  async raceStarted(startedAt, raceName) {
    await showNow(`${raceName ?? 'Race'} đã bắt đầu`, `Đã bắt đầu ghi lúc ${hhmm(startedAt)} (theo GPS, lúc bạn rời vạch). Người thân đang theo dõi.`);
  },
  async manualStartReminder(raceName) {
    await showNow(`${raceName ?? 'Race'} chưa bắt đầu`, 'Đã quá giờ xuất phát mà chưa thấy bạn rời vạch. Nếu đã chạy, mở RunCheer và bấm "Bắt đầu ngay".');
  },
  // Text is never read aloud (owner, 13/12/2026); a spectator's own recording is played aloud, one at a time.
  async message(item) {
    const voice = item.voiceMs !== undefined;
    const from = item.authorName ? `${voice ? 'Lời nhắn giọng nói' : 'Lời nhắn'} từ ${item.authorName}` : voice ? 'Lời nhắn giọng nói' : 'Lời nhắn cổ vũ';
    const late = item.outcome === 'SHOW_LATE' ? ' (trễ)' : '';
    const text = item.text || `Ghi âm ${Math.max(1, Math.round((item.voiceMs ?? 0) / 1000))} giây`;
    await showNow(`${from}${late}`, item.mark ? `${text}\n${item.mark}` : text);
    if (voice) await playVoice(item.id, item.voiceMs);
  },
};
