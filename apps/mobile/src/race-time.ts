/**
 * Start time picked on the "Tạo race" screen, in the phone's local time zone. Pure helpers (no React), tested.
 * A day is kept as local midnight; hour and minute are separate so the steppers never drift across days.
 */
export interface StartPick {
  /** Local midnight of the race day, epoch ms. */
  day: number;
  hour: number;
  minute: number;
}

export const MINUTE_STEP = 5;
const DAYS = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];

export function localMidnight(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Calendar days, not 24-hour steps, so daylight-saving changes cannot shift the day. */
export function addDays(day: number, n: number): number {
  const d = new Date(day);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
}

export function startAt(p: StartPick): number {
  const d = new Date(p.day);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), p.hour, p.minute).getTime();
}

/** The picker set to an existing start time (a race being edited). */
export function pickFromMs(ms: number): StartPick {
  const d = new Date(ms);
  return { day: localMidnight(ms), hour: d.getHours(), minute: d.getMinutes() };
}

/** Default: tomorrow at 05:00, a common start time for road races in Vietnam. */
export function defaultPick(now: number): StartPick {
  return { day: addDays(localMidnight(now), 1), hour: 5, minute: 0 };
}

export const stepHour = (p: StartPick, by: number): StartPick => ({ ...p, hour: (p.hour + by + 24) % 24 });

export function stepMinute(p: StartPick, by: number): StartPick {
  // Snap to the step first, so 06:07 + 5 gives 06:10, not 06:12.
  const snapped = Math.floor(p.minute / MINUTE_STEP) * MINUTE_STEP;
  const next = by > 0 ? snapped + MINUTE_STEP : p.minute === snapped ? snapped - MINUTE_STEP : snapped;
  return { ...p, minute: (next + 60) % 60 };
}

/** The day cannot go before today. */
export function stepDay(p: StartPick, by: number, now: number): StartPick {
  const day = addDays(p.day, by);
  return { ...p, day: Math.max(day, localMidnight(now)) };
}

const two = (n: number) => String(n).padStart(2, '0');

export const formatTime = (p: Pick<StartPick, 'hour' | 'minute'>) => `${two(p.hour)}:${two(p.minute)}`;

export function formatDay(day: number, now: number): string {
  const d = new Date(day);
  const date = `${DAYS[d.getDay()]}, ${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`;
  const today = localMidnight(now);
  if (day === today) return `Hôm nay · ${date}`;
  if (day === addDays(today, 1)) return `Ngày mai · ${date}`;
  return date;
}

/** Why this start time cannot be used, or undefined when it is fine. */
export function startProblem(p: StartPick, now: number): string | undefined {
  if (startAt(p) <= now) return 'Giờ xuất phát đã qua. Chọn giờ muộn hơn.';
  return undefined;
}
