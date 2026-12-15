import { addDays, daysBetween, isIsoDate, weekStart, weekdayIndex, type IsoDate } from './dates';
import { describeWorkout, formatDuration, formatPaceSeconds, type Workout, type WorkoutDisplayStatus, type WorkoutStatus } from './workouts';

/**
 * Coach plans (owner request 13/12/2026): a coach pastes a week as written (Zalo, Google Sheets, Excel),
 * each day = date, title, free text, planned km. Nothing here invents numbers: the km is what the coach wrote.
 */

export interface PlanDay {
  date: IsoDate;
  /** Free name: Nghỉ, Interval, Nhẹ + tăng tốc, Chạy dài… */
  title: string;
  /** Free text, line breaks kept. */
  detail: string;
  /** What the coach wrote. Undefined when not written. */
  plannedKm?: number;
}

/** Limits. Proposed, not approved by the owner. */
export interface PlanLimits {
  maxTitleLength: number;
  maxDetailLength: number;
  maxPlannedKm: number;
  /** Most days one paste may hold. */
  maxDays: number;
}

export const DEFAULT_PLAN_LIMITS: PlanLimits = {
  maxTitleLength: 40,
  maxDetailLength: 1000,
  maxPlannedKm: 200,
  maxDays: 62,
};

/** Problems with one day, in Vietnamese for the screen. Empty when the day is fine. */
export function validatePlanDay(day: Partial<PlanDay>, limits: PlanLimits = DEFAULT_PLAN_LIMITS): string[] {
  const errors: string[] = [];
  if (!isIsoDate(day.date)) errors.push('Ngày không hợp lệ.');
  const title = typeof day.title === 'string' ? day.title.trim() : '';
  if (!title) errors.push('Thiếu tên bài.');
  else if (title.length > limits.maxTitleLength) errors.push(`Tên bài dài quá ${limits.maxTitleLength} ký tự.`);
  if (day.detail !== undefined && typeof day.detail !== 'string') errors.push('Mô tả không hợp lệ.');
  else if ((day.detail ?? '').length > limits.maxDetailLength) errors.push(`Mô tả dài quá ${limits.maxDetailLength} ký tự.`);
  if (day.plannedKm !== undefined) {
    if (typeof day.plannedKm !== 'number' || !Number.isFinite(day.plannedKm) || day.plannedKm < 0) errors.push('Số km không hợp lệ.');
    else if (day.plannedKm > limits.maxPlannedKm) errors.push(`Số km lớn quá ${limits.maxPlannedKm}.`);
  }
  return errors;
}

// ---------------------------------------------------------------------------------------------------------------
// Pasting a plan

export interface ParsedPlanDay extends PlanDay {
  /** 1-based line of the day header in the pasted text. */
  line: number;
  /** Empty when the day can be assigned as is. */
  errors: string[];
}

export interface ParsedPlan {
  days: ParsedPlanDay[];
  /** Lines that belong to no day. */
  stray: Array<{ line: number; text: string }>;
}

const WEEKDAY_WORDS: Record<string, number> = { hai: 0, ba: 1, 'tư': 2, 'năm': 3, 'sáu': 4, 'bảy': 5 };
const WEEKDAY_NAMES = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];
const SHORT_WEEKDAY = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

const WEEKDAY_RE = String.raw`(T\s?[2-7]|Th[ứu]\s*(?:[2-7]|hai|ba|t[ưu]|n[ăa]m|s[áa]u|b[ảa]y)|CN|Ch[ủu]\s*nh[ậa]t)`;
const DATE_RE = String.raw`(\d{1,2})\s*[/.\-]\s*(\d{1,2})(?:\s*[/.\-]\s*(\d{2,4}))?`;
const HEADER = new RegExp(String.raw`^(?:${WEEKDAY_RE}[\s,.:\-]*)?${DATE_RE}(?=$|[\s,.:\-])[\s,.:\-]*(.*)$`, 'iu');
const WEEKDAY_ONLY = new RegExp(String.raw`^${WEEKDAY_RE}$`, 'iu');
const KM_LINE = /^(\d+(?:[.,]\d+)?)\s*(?:km)?$/i;

function weekdayOf(token: string): number | undefined {
  const t = token.normalize('NFC').toLowerCase().replace(/\s+/g, '');
  if (t === 'cn' || t.startsWith('chủ') || t.startsWith('chu')) return 6;
  const short = /^t(\d)$/.exec(t);
  if (short) return Number(short[1]) - 2;
  const m = /^th[ứu](.+)$/.exec(t);
  if (!m) return undefined;
  const rest = m[1]!;
  if (/^\d$/.test(rest)) return Number(rest) - 2;
  const plain = rest.normalize('NFD').replace(/[̀-ͯ]/g, '');
  for (const [word, index] of Object.entries(WEEKDAY_WORDS)) {
    if (word === rest || word.normalize('NFD').replace(/[̀-ͯ]/g, '') === plain) return index;
  }
  return undefined;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** The date the coach meant: the year given, or the year that puts the day nearest to `today`. */
function resolveDate(day: number, month: number, year: number | undefined, today: IsoDate): IsoDate | undefined {
  if (year !== undefined) {
    const full = year < 100 ? 2000 + year : year;
    const iso = `${full}-${pad(month)}-${pad(day)}`;
    return isIsoDate(iso) ? iso : undefined;
  }
  const base = Number(today.slice(0, 4));
  let best: IsoDate | undefined;
  for (const y of [base - 1, base, base + 1]) {
    const iso = `${y}-${pad(month)}-${pad(day)}`;
    if (!isIsoDate(iso)) continue;
    if (!best || Math.abs(daysBetween(today, iso)) < Math.abs(daysBetween(today, best))) best = iso;
  }
  return best;
}

interface Header {
  date?: IsoDate;
  weekday?: number;
  /** Text after the date on the same line. */
  rest: string;
  dateText: string;
}

function readHeader(text: string, today: IsoDate): Header | undefined {
  const m = HEADER.exec(text.trim());
  if (!m) return undefined;
  const [, weekdayToken, d, mo, y, rest] = m;
  const day = Number(d);
  const month = Number(mo);
  const date = month >= 1 && month <= 12 ? resolveDate(day, month, y ? Number(y) : undefined, today) : undefined;
  return {
    date,
    weekday: weekdayToken ? weekdayOf(weekdayToken) : undefined,
    rest: (rest ?? '').trim(),
    dateText: `${d}/${mo}${y ? `/${y}` : ''}`,
  };
}

const readKm = (text: string): number | undefined => {
  const m = KM_LINE.exec(text.trim());
  return m ? Number(m[1]!.replace(',', '.')) : undefined;
};

/**
 * Splits a pasted plan into days. Two layouts:
 * - blocks, one part per line: `T3 15/12` / `Interval` / description lines / `10`;
 * - rows with tabs (copied from a spreadsheet): date, title, description, km.
 * A day with a problem is kept with its `errors`, so the coach fixes it in the preview instead of pasting again.
 */
export function parsePlan(text: string, today: IsoDate, limits: PlanLimits = DEFAULT_PLAN_LIMITS): ParsedPlan {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const days: Array<ParsedPlanDay & { headerErrors: string[]; detailLines: string[]; kmSeen: boolean }> = [];
  const stray: ParsedPlan['stray'] = [];
  let current: (typeof days)[number] | undefined;

  const open = (header: Header, line: number) => {
    const headerErrors: string[] = [];
    if (!header.date) headerErrors.push(`Không đọc được ngày "${header.dateText}".`);
    else if (header.weekday !== undefined && header.weekday !== weekdayIndex(header.date)) {
      headerErrors.push(`${SHORT_WEEKDAY[header.weekday]} không khớp: ${header.dateText} là ${WEEKDAY_NAMES[weekdayIndex(header.date)]}.`);
    }
    current = { date: header.date ?? '', title: '', detail: '', line, errors: [], headerErrors, detailLines: [], kmSeen: false };
    days.push(current);
    return current;
  };

  lines.forEach((raw, i) => {
    const lineNo = i + 1;
    const line = raw.trim();
    if (!line) return;

    if (raw.includes('\t')) {
      let cells = raw.split('\t').map((c) => c.trim());
      while (cells.length && !cells[cells.length - 1]) cells.pop();
      // Weekday and date in two columns: "T2 | 14/12 | …".
      if (cells.length > 1 && WEEKDAY_ONLY.test(cells[0]!)) cells = [`${cells[0]} ${cells[1]}`, ...cells.slice(2)];
      const header = readHeader(cells[0] ?? '', today);
      if (!header) {
        // A heading row ("Ngày | Bài | Mô tả | Km") before any day is skipped quietly.
        if (days.length) stray.push({ line: lineNo, text: line });
        return;
      }
      const day = open(header, lineNo);
      const rest = [header.rest, ...cells.slice(1)].filter((c) => c !== '');
      const km = rest.length > 1 ? readKm(rest[rest.length - 1]!) : undefined;
      if (km !== undefined) {
        day.plannedKm = km;
        day.kmSeen = true;
        rest.pop();
      }
      day.title = rest[0] ?? '';
      day.detailLines.push(...rest.slice(1));
      current = undefined;
      return;
    }

    const header = readHeader(line, today);
    if (header) {
      const day = open(header, lineNo);
      if (header.rest) day.title = header.rest;
      return;
    }
    if (!current) {
      stray.push({ line: lineNo, text: line });
      return;
    }
    if (!current.title) {
      current.title = line;
      return;
    }
    const km = readKm(line);
    if (km !== undefined && !current.kmSeen) {
      current.plannedKm = km;
      current.kmSeen = true;
      return;
    }
    current.detailLines.push(line);
  });

  const seen = new Map<IsoDate, number>();
  const result: ParsedPlanDay[] = days.map(({ headerErrors, detailLines, kmSeen: _kmSeen, ...day }) => {
    const out: ParsedPlanDay = { ...day, detail: detailLines.join('\n'), errors: [] };
    out.errors = [...headerErrors, ...(headerErrors.length ? validatePlanDay(out, limits).filter((e) => e !== 'Ngày không hợp lệ.') : validatePlanDay(out, limits))];
    if (out.date) {
      const first = seen.get(out.date);
      if (first !== undefined) out.errors.push(`Trùng ngày với dòng ${first}.`);
      else seen.set(out.date, out.line);
    }
    return out;
  });
  if (result.length > limits.maxDays) {
    for (const d of result.slice(limits.maxDays)) d.errors.push(`Mỗi lần giao tối đa ${limits.maxDays} ngày.`);
  }
  return { days: result, stray };
}

/** The owner's sample week, moved to the week after `today`, for the "Xem mẫu" button. */
export function planSample(today: IsoDate): string {
  const monday = addDays(weekStart(today), 7);
  const rows: Array<[string, string, string]> = [
    ['Nghỉ', 'Giãn cơ, tập sức mạnh 20 phút', '0'],
    ['Interval', 'KĐ 2 km, 6×1 km @4:40 (nghỉ 2 phút chạy chậm hoặc đi bộ), TL 2 km', '10'],
    ['Nhẹ', '5 km @6:50–7:30, HR dưới 155', '5'],
    ['Nhẹ + tăng tốc', '8 km nhẹ, sau đó 6×100 m tăng tốc', '8'],
    ['Nghỉ', 'Tập sức mạnh 20 phút', '0'],
    ['Nhẹ', '4 km thật chậm (mệt thì nghỉ)', '4'],
    ['Chạy dài', '16 km: 12 km nhẹ, 4 km cuối @5:15', '16'],
  ];
  return rows
    .map(([title, detail, km], i) => {
      const date = addDays(monday, i);
      return [`${SHORT_WEEKDAY[i]} ${Number(date.slice(8))}/${Number(date.slice(5, 7))}`, title, detail, km].join('\n');
    })
    .join('\n');
}

/** 'T3 15/12'. */
export function shortDayLabel(date: IsoDate): string {
  return `${SHORT_WEEKDAY[weekdayIndex(date)]} ${Number(date.slice(8))}/${Number(date.slice(5, 7))}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Colours and totals

export type PlanTone = 'REST' | 'EASY' | 'HARD' | 'LONG' | 'OTHER';

export const PLAN_TONES: Record<PlanTone, { label: string; color: string; ink: string }> = {
  REST: { label: 'Nghỉ / sức mạnh', color: '#e4e2db', ink: '#121314' },
  EASY: { label: 'Nhẹ', color: '#cdf23f', ink: '#121314' },
  HARD: { label: 'Nhanh', color: '#ff8a3d', ink: '#121314' },
  LONG: { label: 'Chạy dài', color: '#4d7cff', ink: '#ffffff' },
  OTHER: { label: 'Khác', color: '#ffffff', ink: '#121314' },
};

const TONE_WORDS: Array<[PlanTone, string[]]> = [
  ['REST', ['nghỉ', 'sức mạnh', 'giãn cơ', 'rest', 'strength', 'yoga']],
  ['LONG', ['chạy dài', 'long']],
  ['HARD', ['interval', 'tempo', 'tăng tốc', 'nhanh', 'fartlek', 'dốc', 'threshold', 'biến tốc', 'race']],
  ['EASY', ['nhẹ', 'easy', 'hồi phục', 'recovery', 'chậm']],
];

/** A colour from words in the title. Only for the eye: it changes no data. */
export function planTone(title: string): PlanTone {
  const t = title.normalize('NFC').toLowerCase();
  for (const [tone, words] of TONE_WORDS) if (words.some((w) => t.includes(w))) return tone;
  return 'OTHER';
}

/** Sum of the km the coach wrote. Days without a km are counted apart, never guessed. */
export function planTotals(days: ReadonlyArray<Pick<PlanDay, 'plannedKm'>>): { km: number; days: number; daysWithoutKm: number } {
  let km = 0;
  let daysWithoutKm = 0;
  for (const d of days) {
    if (d.plannedKm === undefined) daysWithoutKm++;
    else km += d.plannedKm;
  }
  return { km: Math.round(km * 100) / 100, days: days.length, daysWithoutKm };
}

// ---------------------------------------------------------------------------------------------------------------
// Steps, for the "today" screen

export interface StepSegment {
  text: string;
  /** A pace (`@4:40`), shown in bold. */
  pace?: boolean;
}

/** A link written in the description (a demo video, say): tappable, never a step of its own. Only http(s). */
export interface StepLink {
  href: string;
  /** 'Video trên YouTube', or the site's name. */
  label: string;
}

export interface WorkoutStep {
  segments: StepSegment[];
  /** Text that was in brackets, e.g. 'nghỉ 2 phút chạy chậm hoặc đi bộ'. */
  note?: string;
  /** Links written with this step (in brackets, after it, or on the lines below it). */
  links?: StepLink[];
}

export interface WorkoutSteps {
  /** Text before a leading colon ('16 km' in '16 km: 12 km nhẹ, 4 km cuối @5:15'), or the line above a numbered list. */
  summary?: string;
  steps: WorkoutStep[];
}

/** Common short forms. Config: whole words only, any case. */
export const DEFAULT_STEP_ABBREVIATIONS: Readonly<Record<string, string>> = {
  'KĐ': 'Khởi động',
  KD: 'Khởi động',
  TL: 'Thả lỏng',
  HR: 'nhịp tim',
};

const SEPARATOR_WORDS = /^(?:sau đó|rồi|tiếp theo|tiếp đó|then)\s+/iu;
const PACE = /@\s*\d{1,2}[:.]\d{2}(?:\s*[–\-]\s*\d{1,2}[:.]\d{2})?(?:\s*\/\s*km)?/u;
/** http(s)://…, www.…, or a site with a path (youtube.com/…). Not '5.5km' nor 'ghế đá/bậc thềm'. */
const URL_RE = /https?:\/\/[^\s()<>]+|www\.[^\s()<>]+|\b(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s()<>]*/giu;
/** Stands for the n-th link while the text is split, so ':' and ',' inside a link split nothing. */
const LINK_MARK = /⟦(\d+)⟧/gu;
const NUMBERED = /^\s*\d{1,2}[.)]\s+(.*)$/u;

function toLink(raw: string): StepLink | undefined {
  const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(href);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
    const host = url.hostname.replace(/^www\./i, '').replace(/^m\./i, '');
    const label = /(^|\.)youtube\.com$|^youtu\.be$/i.test(host) ? 'Video trên YouTube' : host;
    return { href: url.href, label };
  } catch {
    return undefined;
  }
}

/** Replaces each link with a mark; the links in order. */
function maskLinks(text: string): { text: string; links: Array<StepLink | undefined> } {
  const links: Array<StepLink | undefined> = [];
  const masked = text.replace(URL_RE, (m) => {
    const trail = /[.,;:!?]+$/.exec(m)?.[0] ?? '';
    links.push(toLink(m.slice(0, m.length - trail.length)));
    return `⟦${links.length - 1}⟧${trail}`;
  });
  return { text: masked, links };
}

const isDigit = (ch: string | undefined) => ch !== undefined && /\d/.test(ch);

/** Splits text at top level (not inside brackets) on , ; new lines and "sau đó" / "rồi". Not in '5,5 km'. */
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let buf = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '(' || ch === '[') depth++;
    if ((ch === ')' || ch === ']') && depth > 0) depth--;
    const decimal = ch === ',' && isDigit(text[i - 1]) && isDigit(text[i + 1]);
    if (depth === 0 && !decimal && (ch === ',' || ch === ';' || ch === '\n')) {
      parts.push(buf);
      buf = '';
      continue;
    }
    if (depth === 0 && /\s/.test(ch)) {
      const ahead = text.slice(i + 1);
      const m = /^(?:sau đó|rồi)\s+/iu.exec(ahead);
      if (m && buf.trim()) {
        parts.push(buf);
        buf = '';
        i += m[0].length;
        continue;
      }
    }
    buf += ch;
  }
  parts.push(buf);
  return parts.map((p) => p.trim()).filter(Boolean);
}

function expand(text: string, abbreviations: Readonly<Record<string, string>>): string {
  let out = text;
  for (const [short, long] of Object.entries(abbreviations)) {
    const re = new RegExp(`(^|[\\s(/])${short}(?=$|[\\s,.:;)/])`, 'giu');
    out = out.replace(re, (_m, before: string) => `${before}${long}`);
  }
  return out;
}

const capitalize = (s: string) => (s ? s[0]!.toLocaleUpperCase('vi-VN') + s.slice(1) : s);
/** 'Bước lùi : 3 x 10' (left after taking a bracket out) → 'Bước lùi: 3 x 10'. */
const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/\s+([:,.;!?])/g, '$1').trim();

function toStep(piece: string, abbreviations: Readonly<Record<string, string>>, marks: ReadonlyArray<StepLink | undefined>): WorkoutStep | undefined {
  const links: StepLink[] = [];
  let text = piece.replace(SEPARATOR_WORDS, '').replace(LINK_MARK, (_m, n: string) => {
    const link = marks[Number(n)];
    if (link && !links.some((l) => l.href === link.href)) links.push(link);
    return ' ';
  });
  // '3×(2 km @4:50 nghỉ 3 phút)': the bracket is what is repeated, not a note.
  text = text.replace(/(\d\s*[×xX]\s*)\(([^()]*)\)/gu, (_m, times: string, inner: string) => `${times.replace(/\s+$/, '')}${inner.trim()}`);
  const notes: string[] = [];
  text = text.replace(/\(([^()]*)\)/g, (_m, inner: string) => {
    if (inner.trim()) notes.push(tidy(inner));
    return ' ';
  });
  text = expand(tidy(text).replace(/^[:\-–]\s*/, ''), abbreviations);
  const withLinks = (step: WorkoutStep): WorkoutStep => (links.length ? { ...step, links } : step);
  const note = notes.length ? expand(notes.join('; '), abbreviations) : undefined;
  if (!text && !note) return links.length ? { segments: [], links } : undefined;
  const segments: StepSegment[] = [];
  const m = PACE.exec(text);
  if (m) {
    const before = text.slice(0, m.index).trim();
    const after = text.slice(m.index + m[0].length).trim();
    if (before) segments.push({ text: capitalize(before) });
    segments.push({ text: m[0].replace(/\s+/g, ''), pace: true });
    if (after) segments.push({ text: after });
  } else if (text) {
    segments.push({ text: capitalize(text) });
  }
  if (!segments.length) return withLinks({ segments: [{ text: capitalize(note!) }] });
  return withLinks(note ? { segments, note } : { segments });
}

/** A step that is only links belongs to the step before it ('Squat 3 x 12' then a video link on the next line). */
function attachLinks(steps: WorkoutStep[]): WorkoutStep[] {
  const out: WorkoutStep[] = [];
  for (const st of steps) {
    const prev = out[out.length - 1];
    if (!st.segments.length && !st.note && st.links && prev) {
      const links = [...(prev.links ?? [])];
      for (const l of st.links) if (!links.some((x) => x.href === l.href)) links.push(l);
      out[out.length - 1] = { ...prev, links };
    } else {
      out.push(st);
    }
  }
  return out;
}

/** Index of a colon that ends a short heading ('16 km: …'), not one inside a time or pace ('4:40'). */
function headingColon(text: string): number {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    else if ((ch === ',' && !(isDigit(text[i - 1]) && isDigit(text[i + 1]))) || ch === ';' || ch === '\n') return -1;
    else if (ch === ':' && depth === 0 && !(/\d/.test(text[i - 1] ?? '') && /\d/.test(text[i + 1] ?? ''))) return i;
  }
  return -1;
}

/**
 * A numbered list as coaches write it ('1. Squat: 3 x 12, xuống chậm 3 giây' and a link on the next line):
 * each number is one step, whole (no split on commas); lines under it are its note and links; the line above
 * the list is the summary. Undefined when the text is not a list of at least two numbers.
 */
function numberedSteps(text: string, abbreviations: Readonly<Record<string, string>>, marks: ReadonlyArray<StepLink | undefined>): WorkoutSteps | undefined {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.filter((l) => NUMBERED.test(l)).length < 2) return undefined;
  const before: string[] = [];
  const items: Array<{ head: string; more: string[] }> = [];
  for (const line of lines) {
    const m = NUMBERED.exec(line);
    if (m) items.push({ head: m[1]!, more: [] });
    else if (items.length) items[items.length - 1]!.more.push(line);
    else before.push(line);
  }
  const steps = items
    .map(({ head, more }) => {
      // A line under the item: its links go to the item, its words become a note.
      const extra = more.map((l) => (l.includes('(') || l.includes(')') || /^\s*⟦\d+⟧\s*$/u.test(l) ? ` ${l}` : ` (${l})`)).join('');
      return toStep(head + extra, abbreviations, marks);
    })
    .filter((s): s is WorkoutStep => s !== undefined);
  const summaryText = tidy(before.join(' · ').replace(LINK_MARK, ' '));
  const summary = summaryText ? expand(summaryText, abbreviations) : undefined;
  return summary ? { summary, steps } : { steps };
}

/**
 * The description as numbered steps for display; what is stored does not change.
 * 'KĐ 2 km, 6×1 km @4:40 (nghỉ 2 phút…), TL 2 km' → Khởi động 2 km / 6×1 km **@4:40** (nghỉ 2 phút…) / Thả lỏng 2 km.
 * A numbered list keeps one step per number. Links become buttons on their step. Text that does not split stays
 * one step, word for word.
 */
export function workoutSteps(detail: string, abbreviations: Readonly<Record<string, string>> = DEFAULT_STEP_ABBREVIATIONS): WorkoutSteps {
  const { text: masked, links: marks } = maskLinks(detail.replace(/\r\n?/g, '\n').trim());
  let text = masked;
  if (!text) return { steps: [] };
  const list = numberedSteps(text, abbreviations, marks);
  if (list) return list;
  let summary: string | undefined;
  const colon = headingColon(text);
  if (colon > 0 && colon <= 30) {
    summary = expand(tidy(text.slice(0, colon)), abbreviations);
    text = text.slice(colon + 1).trim();
  }
  const steps = attachLinks(
    splitTopLevel(text)
      .map((p) => toStep(p, abbreviations, marks))
      .filter((s): s is WorkoutStep => s !== undefined),
  );
  return summary ? { summary, steps } : { steps };
}

/** Steps of a workout the Runner added with the fixed fields. */
export function ownWorkoutSteps(w: Pick<Workout, 'type' | 'distanceMeters' | 'durationSeconds' | 'targetPaceSecondsPerKm' | 'intervals'>): WorkoutSteps {
  if (w.type === 'INTERVAL' && w.intervals) {
    const i = w.intervals;
    const rep = i.repMeters >= 1000 ? `${(i.repMeters / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km` : `${Math.round(i.repMeters)} m`;
    return {
      steps: [
        { segments: [{ text: `${i.reps} × ${rep}` }, { text: `@${formatPaceSeconds(i.repPaceSecondsPerKm)}`, pace: true }] },
        { segments: [{ text: `Nghỉ ${formatDuration(i.restSeconds)} giữa các hiệp` }] },
      ],
    };
  }
  const parts = describeWorkout({ ...w, targetPaceSecondsPerKm: undefined });
  const segments: StepSegment[] = [];
  if (parts) segments.push({ text: parts });
  if (w.targetPaceSecondsPerKm !== undefined) segments.push({ text: `@${formatPaceSeconds(w.targetPaceSecondsPerKm)}`, pace: true });
  return { steps: segments.length ? [{ segments }] : [] };
}

// ---------------------------------------------------------------------------------------------------------------
// Assigned workouts

/** A workout a coach gave the Runner, as the Runner sees it. */
export interface AssignedWorkout extends PlanDay {
  id: string;
  status: WorkoutStatus;
  feedback?: string;
  group: { id: string; name: string; coachName: string };
  createdAt: number;
  updatedAt: number;
}

/**
 * A day the Runner pasted for themself, written like a coach's plan (owner request 14/12/2026): free name,
 * description and km. The Runner may edit or delete it, unlike a coach's.
 */
export interface PersonalPlanDay extends PlanDay {
  id: string;
  status: WorkoutStatus;
  createdAt: number;
  updatedAt: number;
}

export type FocusItem =
  | { kind: 'ASSIGNED'; workout: AssignedWorkout }
  | { kind: 'PERSONAL'; workout: PersonalPlanDay }
  | { kind: 'OWN'; workout: Workout };

/** A day written as free text (from a coach, or pasted by the Runner), not one of the four workout types. */
export const isPlanItem = (item: FocusItem): item is Extract<FocusItem, { kind: 'ASSIGNED' | 'PERSONAL' }> => item.kind !== 'OWN';

/** Today's workouts (coach's first, then the pasted personal plan, then the Runner's own) and the first one after today. */
export function todayFocus(
  own: readonly Workout[],
  assigned: readonly AssignedWorkout[],
  today: IsoDate,
  personal: readonly PersonalPlanDay[] = [],
): { today: FocusItem[]; next?: FocusItem } {
  const items: FocusItem[] = [
    ...[...assigned].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt).map((w) => ({ kind: 'ASSIGNED' as const, workout: w })),
    ...[...personal].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt).map((w) => ({ kind: 'PERSONAL' as const, workout: w })),
    ...[...own].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt).map((w) => ({ kind: 'OWN' as const, workout: w })),
  ];
  const todays = items.filter((i) => i.workout.date === today);
  const later = items.filter((i) => i.workout.date > today);
  const nextDate = later.reduce<IsoDate | undefined>((min, i) => (!min || i.workout.date < min ? i.workout.date : min), undefined);
  const next = nextDate ? later.find((i) => i.workout.date === nextDate) : undefined;
  return next ? { today: todays, next } : { today: todays };
}

export interface AssignmentProgress {
  total: number;
  done: number;
  /** Marked skipped, or still not done after the day passed. */
  missed: number;
  planned: number;
}

/** How a group did on one workout. A past PLANNED counts as missed, as on the Runner's calendar. */
export function assignmentProgress(date: IsoDate, targets: ReadonlyArray<{ status: WorkoutStatus }>, today: IsoDate): AssignmentProgress {
  const p: AssignmentProgress = { total: targets.length, done: 0, missed: 0, planned: 0 };
  for (const t of targets) {
    const s: WorkoutDisplayStatus = t.status === 'PLANNED' && date < today ? 'MISSED' : t.status;
    if (s === 'DONE') p.done++;
    else if (s === 'PLANNED') p.planned++;
    else p.missed++;
  }
  return p;
}
