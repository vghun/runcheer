/**
 * Calendar days as 'YYYY-MM-DD' strings (no time, no time zone). Weeks start on Monday (Vietnamese usage).
 * Pure: the caller says which day "today" is, see `localDate`.
 */

export type IsoDate = string;

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

const toUtc = (iso: IsoDate): number => {
  const m = ISO.exec(iso);
  if (!m) throw new Error(`Not a YYYY-MM-DD date: ${iso}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
};
const fromUtc = (ms: number): IsoDate => new Date(ms).toISOString().slice(0, 10);

/** A real calendar day written YYYY-MM-DD (rejects 2026-02-30). */
export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string') return false;
  const m = ISO.exec(value);
  if (!m) return false;
  return fromUtc(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) === value;
}

export function addDays(iso: IsoDate, days: number): IsoDate {
  return fromUtc(toUtc(iso) + days * DAY_MS);
}

/** Whole calendar days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayIndex(iso: IsoDate): number {
  return (new Date(toUtc(iso)).getUTCDay() + 6) % 7;
}

/** The Monday of the week holding `iso`. */
export function weekStart(iso: IsoDate): IsoDate {
  return addDays(iso, -weekdayIndex(iso));
}

/** Monday to Sunday of the week holding `iso`. */
export function weekDays(iso: IsoDate): IsoDate[] {
  const start = weekStart(iso);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export interface MonthGrid {
  year: number;
  /** 1-12. */
  month: number;
  /** Rows of 7 days, Monday first; days of the neighbouring months fill the first and last rows. */
  weeks: IsoDate[][];
}

/** The month holding `iso`, as whole weeks (4 to 6 rows). */
export function monthGrid(iso: IsoDate): MonthGrid {
  const [y, m] = iso.split('-').map(Number) as [number, number];
  const first = fromUtc(Date.UTC(y, m - 1, 1));
  const last = fromUtc(Date.UTC(y, m, 0));
  const weeks: IsoDate[][] = [];
  for (let day = weekStart(first); daysBetween(day, last) >= 0; day = addDays(day, 7)) weeks.push(weekDays(day));
  return { year: y, month: m, weeks };
}

/** Same day, `months` months later or earlier (clamped: 31 Jan + 1 month = 28/29 Feb). */
export function addMonths(iso: IsoDate, months: number): IsoDate {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const target = Date.UTC(y, m - 1 + months, 1);
  const t = new Date(target);
  const lastDay = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return fromUtc(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), Math.min(d, lastDay)));
}

export const VIETNAM_TIME_ZONE = 'Asia/Ho_Chi_Minh';

/** The calendar day at instant `epochMs` in `timeZone` (IANA name), e.g. Asia/Ho_Chi_Minh. */
export function localDate(epochMs: number, timeZone: string = VIETNAM_TIME_ZONE): IsoDate {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(epochMs));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

const WEEKDAYS_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
/** 'T2' … 'CN'. */
export function weekdayShort(iso: IsoDate): string {
  return WEEKDAYS_SHORT[weekdayIndex(iso)]!;
}

/** '15/12'. */
export function shortDate(iso: IsoDate): string {
  const [, m, d] = iso.split('-');
  return `${Number(d)}/${Number(m)}`;
}
