import type { IsoDate } from './dates';

/** Training calendar: the Runner's own plan. Descriptions are neutral, not advice (CLAUDE.md rule 7). */
export type WorkoutType = 'EASY' | 'TEMPO' | 'LONG' | 'INTERVAL';
/** Stored state: not yet done, done, skipped ("bỏ lỡ"). */
export type WorkoutStatus = 'PLANNED' | 'DONE' | 'SKIPPED';
/** What the screen shows: a past PLANNED workout reads as missed, without changing what is stored. */
export type WorkoutDisplayStatus = WorkoutStatus | 'MISSED';

export interface IntervalSet {
  reps: number;
  repMeters: number;
  /** Seconds per km. */
  repPaceSecondsPerKm: number;
  restSeconds: number;
}

export interface Workout {
  id: string;
  date: IsoDate;
  type: WorkoutType;
  distanceMeters?: number;
  durationSeconds?: number;
  /** Seconds per km. */
  targetPaceSecondsPerKm?: number;
  notes?: string;
  status: WorkoutStatus;
  /** INTERVAL only. */
  intervals?: IntervalSet;
  createdAt: number;
  updatedAt: number;
}

export interface WorkoutTypeInfo {
  type: WorkoutType;
  label: string;
  description: string;
  /** Fill colour; `ink` is the text colour that reads on it. */
  color: string;
  ink: string;
}

export const WORKOUT_TYPES: readonly WorkoutTypeInfo[] = [
  { type: 'EASY', label: 'Easy Run', description: 'Chạy nhẹ, thoải mái, vừa chạy vừa nói chuyện được.', color: '#cdf23f', ink: '#121314' },
  { type: 'TEMPO', label: 'Tempo Run', description: 'Chạy đều ở mức khá vất vả trong một quãng liền.', color: '#ff8a3d', ink: '#121314' },
  { type: 'LONG', label: 'Long Run', description: 'Chạy dài với nhịp chậm, quãng dài nhất trong tuần.', color: '#4d7cff', ink: '#ffffff' },
  { type: 'INTERVAL', label: 'Interval', description: 'Chạy nhanh theo từng hiệp, xen giữa là quãng nghỉ.', color: '#141517', ink: '#ffffff' },
];

export function workoutTypeInfo(type: WorkoutType): WorkoutTypeInfo {
  return WORKOUT_TYPES.find((t) => t.type === type) ?? WORKOUT_TYPES[0]!;
}

export const WORKOUT_STATUS_LABEL: Record<WorkoutDisplayStatus, string> = {
  PLANNED: 'Chưa tập',
  DONE: 'Hoàn thành',
  SKIPPED: 'Bỏ lỡ',
  MISSED: 'Bỏ lỡ',
};

/** A workout still PLANNED after its day has passed shows as missed ("bỏ lỡ"). */
export function displayStatus(workout: Pick<Workout, 'date' | 'status'>, today: IsoDate): WorkoutDisplayStatus {
  return workout.status === 'PLANNED' && workout.date < today ? 'MISSED' : workout.status;
}

/** '5:30' for 330 s/km. */
export function formatPaceSeconds(secondsPerKm: number): string {
  const s = Math.round(secondsPerKm);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** '1 giờ 05 phút', '45 phút', '90 giây'. */
export function formatDuration(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s} giây`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = s % 60;
  if (h > 0) return `${h} giờ ${String(m).padStart(2, '0')} phút`;
  return rest ? `${m} phút ${rest} giây` : `${m} phút`;
}

const km = (meters: number) => `${(meters / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km`;
const meters = (m: number) => (m >= 1000 ? km(m) : `${Math.round(m)} m`);

/** One line under the type name, e.g. '10 km · 5:30 /km' or '6 × 800 m · 4:00 /km · nghỉ 90 giây'. */
export function describeWorkout(w: Pick<Workout, 'type' | 'distanceMeters' | 'durationSeconds' | 'targetPaceSecondsPerKm' | 'intervals'>): string {
  const parts: string[] = [];
  if (w.type === 'INTERVAL' && w.intervals) {
    const i = w.intervals;
    parts.push(`${i.reps} × ${meters(i.repMeters)}`, `${formatPaceSeconds(i.repPaceSecondsPerKm)} /km`, `nghỉ ${formatDuration(i.restSeconds)}`);
    return parts.join(' · ');
  }
  if (w.distanceMeters !== undefined) parts.push(km(w.distanceMeters));
  if (w.durationSeconds !== undefined) parts.push(formatDuration(w.durationSeconds));
  if (w.targetPaceSecondsPerKm !== undefined) parts.push(`${formatPaceSeconds(w.targetPaceSecondsPerKm)} /km`);
  return parts.join(' · ');
}

/** '5:30' or '5.30' or '330' (seconds) → 330. Undefined when it cannot be read. */
export function parsePaceInput(text: string): number | undefined {
  const t = text.trim();
  if (!t) return undefined;
  const m = /^(\d{1,2})[:.,'](\d{1,2})$/.exec(t);
  if (m) {
    const sec = Number(m[2]);
    if (sec >= 60) return undefined;
    return Number(m[1]) * 60 + sec;
  }
  return undefined;
}
