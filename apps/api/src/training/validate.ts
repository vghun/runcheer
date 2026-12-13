import type { IntervalSet, TrainingConfig, WorkoutRecord, WorkoutStatus, WorkoutType } from './types.js';

const TYPES: readonly WorkoutType[] = ['EASY', 'TEMPO', 'LONG', 'INTERVAL'];
const STATUSES: readonly WorkoutStatus[] = ['PLANNED', 'DONE', 'SKIPPED'];
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function isIsoDate(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const m = ISO.exec(v);
  if (!m) return false;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toISOString().slice(0, 10) === v;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

type Fields = Pick<WorkoutRecord, 'date' | 'type' | 'distanceMeters' | 'durationSeconds' | 'targetPaceSecondsPerKm' | 'notes' | 'status' | 'intervals'>;
type Parsed = { ok: true; value: Fields } | { ok: false; message: string };

const fmtPace = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * Checks a workout. `base` is the stored workout when editing: fields left out keep their value, and `null`
 * clears an optional field. A run needs a distance or a duration; an interval needs every rep field.
 */
export function parseWorkout(raw: unknown, config: TrainingConfig, base?: Fields): Parsed {
  if (!isObj(raw)) return { ok: false, message: 'Dữ liệu không hợp lệ.' };
  const has = (k: string) => raw[k] !== undefined;
  const out: Fields = base ? structuredClone(base) : { date: '', type: 'EASY', status: 'PLANNED' };

  if (has('date') || !base) {
    if (!isIsoDate(raw['date'])) return { ok: false, message: 'Ngày tập phải có dạng YYYY-MM-DD.' };
    out.date = raw['date'];
  }
  if (has('type') || !base) {
    if (!TYPES.includes(raw['type'] as WorkoutType)) return { ok: false, message: 'Loại buổi tập không hợp lệ.' };
    out.type = raw['type'] as WorkoutType;
  }
  if (has('status')) {
    if (!STATUSES.includes(raw['status'] as WorkoutStatus)) return { ok: false, message: 'Trạng thái không hợp lệ.' };
    out.status = raw['status'] as WorkoutStatus;
  }

  const optionalNumber = (key: 'distanceMeters' | 'durationSeconds' | 'targetPaceSecondsPerKm', min: number, max: number, message: string) => {
    if (!has(key)) return undefined;
    const v = raw[key];
    if (v === null) {
      delete out[key];
      return undefined;
    }
    if (!isNum(v) || v < min || v > max) return message;
    out[key] = Math.round(v);
    return undefined;
  };
  const errors = [
    optionalNumber('distanceMeters', 100, config.maxDistanceMeters, `Cự ly cần từ 0,1 đến ${config.maxDistanceMeters / 1000} km.`),
    optionalNumber('durationSeconds', 60, config.maxDurationSeconds, `Thời lượng cần từ 1 phút đến ${config.maxDurationSeconds / 3600} giờ.`),
    optionalNumber(
      'targetPaceSecondsPerKm',
      config.minPaceSecondsPerKm,
      config.maxPaceSecondsPerKm,
      `Pace mục tiêu cần từ ${fmtPace(config.minPaceSecondsPerKm)} đến ${fmtPace(config.maxPaceSecondsPerKm)} /km.`,
    ),
  ].filter(Boolean);
  if (errors.length) return { ok: false, message: errors[0]! };

  if (has('notes')) {
    const v = raw['notes'];
    if (v === null || v === '') delete out.notes;
    else if (typeof v !== 'string' || v.trim().length > config.maxNotesLength) return { ok: false, message: `Ghi chú tối đa ${config.maxNotesLength} ký tự.` };
    else if (v.trim()) out.notes = v.trim();
    else delete out.notes;
  }

  if (has('intervals')) {
    const v = raw['intervals'];
    if (v === null) delete out.intervals;
    else {
      const parsed = parseIntervals(v, config);
      if (typeof parsed === 'string') return { ok: false, message: parsed };
      out.intervals = parsed;
    }
  }

  if (out.type === 'INTERVAL') {
    if (!out.intervals) return { ok: false, message: 'Interval cần số hiệp, cự ly mỗi hiệp, pace và thời gian nghỉ.' };
  } else {
    delete out.intervals;
    if (out.distanceMeters === undefined && out.durationSeconds === undefined) return { ok: false, message: 'Hãy nhập cự ly hoặc thời lượng.' };
  }
  return { ok: true, value: out };
}

function parseIntervals(v: unknown, config: TrainingConfig): IntervalSet | string {
  const message = 'Interval cần số hiệp, cự ly mỗi hiệp, pace và thời gian nghỉ.';
  if (!isObj(v)) return message;
  const { reps, repMeters, repPaceSecondsPerKm, restSeconds } = v;
  if (!isNum(reps) || !isNum(repMeters) || !isNum(repPaceSecondsPerKm) || !isNum(restSeconds)) return message;
  if (!Number.isInteger(reps) || reps < 1 || reps > config.maxReps) return `Số hiệp cần từ 1 đến ${config.maxReps}.`;
  if (repMeters < 50 || repMeters > config.maxRepMeters) return `Cự ly mỗi hiệp cần từ 50 m đến ${config.maxRepMeters / 1000} km.`;
  if (repPaceSecondsPerKm < config.minPaceSecondsPerKm || repPaceSecondsPerKm > config.maxPaceSecondsPerKm)
    return `Pace mỗi hiệp cần từ ${fmtPace(config.minPaceSecondsPerKm)} đến ${fmtPace(config.maxPaceSecondsPerKm)} /km.`;
  if (restSeconds < 0 || restSeconds > config.maxRestSeconds) return `Thời gian nghỉ tối đa ${config.maxRestSeconds / 60} phút.`;
  return { reps, repMeters: Math.round(repMeters), repPaceSecondsPerKm: Math.round(repPaceSecondsPerKm), restSeconds: Math.round(restSeconds) };
}
