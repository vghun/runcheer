/** Plain helpers of the run card (no React), so they can be tested. Vietnam time, as everywhere in the app. */

const VN_OFFSET_MS = 7 * 3_600_000; // Asia/Ho_Chi_Minh has no daylight saving.
const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const two = (n: number) => String(n).padStart(2, '0');

/** "Thứ Ba, 15/12/2026 · 05:30": the start of a run, in Vietnam time. */
export function runCardWhen(ms: number): string {
  const d = new Date(ms + VN_OFFSET_MS);
  return `${WEEKDAYS[d.getUTCDay()]}, ${two(d.getUTCDate())}/${two(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} · ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}

/** Proposed: a record set this recently still moves on its badge; older ones stand still. */
export const PR_LIVE_DAYS = 7;

export const prBadgeLive = (runStartedAt: number, now: number, days = PR_LIVE_DAYS) => now - runStartedAt >= 0 && now - runStartedAt <= days * 86_400_000;

/** "FILE · Garmin" without the device ("Từ Garmin · Forerunner 55" → "Garmin"). */
export const fileSourceShort = (label?: string) => {
  const maker = label?.replace(/^Từ /, '').split(' · ')[0]?.trim();
  return maker ? `FILE · ${maker}` : 'FILE';
};
