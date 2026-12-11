import * as Location from 'expo-location';
import { LOCATION_TASK } from './background/location-task';

export interface PermissionResult {
  ok: boolean;
  /** Vietnamese warning or reason, to show the Runner. */
  message?: string;
}

/**
 * Foreground permission is required. Background ("luôn cho phép") is asked too: without it the phone may stop
 * sending positions when the screen is off, and the Runner is told so instead of finding out mid-race.
 */
export async function askLocationPermissions(): Promise<PermissionResult> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') return { ok: false, message: 'Cần quyền truy cập vị trí để ghi lại buổi chạy. Hãy cấp quyền trong Cài đặt.' };
  const bg = await Location.requestBackgroundPermissionsAsync();
  if (bg.status !== 'granted') {
    return { ok: true, message: 'Chưa có quyền vị trí "luôn cho phép": khi tắt màn hình, điện thoại có thể ngừng gửi vị trí. Hãy bật trong Cài đặt.' };
  }
  return { ok: true };
}

export async function startTracking(): Promise<void> {
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) return;
  await Location.startLocationUpdatesAsync(LOCATION_TASK, {
    accuracy: Location.Accuracy.BestForNavigation,
    // About one fix every 2 s. The tracker keeps one progress sample per 5 s, so this is plenty and saves battery.
    timeInterval: 2000,
    distanceInterval: 0,
    activityType: Location.ActivityType.Fitness,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    // Android: a visible notification keeps the recording alive in the background. It also tells the Runner it is on.
    foregroundService: {
      notificationTitle: 'RunCheer đang ghi buổi chạy',
      notificationBody: 'Cổ động viên đang theo dõi vị trí của bạn.',
      notificationColor: '#e8864f',
    },
  });
}

export async function stopTracking(): Promise<void> {
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
}

export const isTracking = () => Location.hasStartedLocationUpdatesAsync(LOCATION_TASK);
