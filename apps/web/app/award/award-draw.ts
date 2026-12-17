import { formatPace, SIGNATURE_ASPECT, wishCardOf, type LatLon, type Stroke, type WishCard, type WishFont } from '@runcheer/geo-core';
import { shareDate } from '../share-image-draw';

/**
 * The finisher certificate (owner's decisions 14–15/12/2026, design "Hướng A · Cổ điển"; upright 4:5 since the mobile
 * redesign of 15/12/2026): issued by the app on its own after a race run in full, drawn on the phone (embed page in the
 * app's WebView), never on a server. One column on light paper with a thin double frame: title, the seal, the Runner's
 * avatar and name, the finish time, a row of distance · pace · BIB, and the supporters' handwritten wishes in black
 * ink straight on the paper. The Runner picks the colours, may put a photo of their own behind (kept on the phone)
 * and drags each signature where they like.
 */
export const AWARD_W = 1080;
export const AWARD_H = 1350;

/** What the app hands to the embed page: figures already worked out by geo-core on the phone. */
export interface AwardImageInput {
  runnerName: string;
  raceName: string;
  /** "21K", "10K", "15 km". */
  distanceLabel: string;
  bib?: string;
  startedAt: number;
  distanceMeters: number;
  durationSeconds?: number;
  averagePaceSecondsPerKm?: number;
  /** "Từ Garmin · Forerunner 55" or the ESTIMATED wording. */
  source: string;
  /** Not drawn on this design; kept so older app builds still send a valid input. */
  route: LatLon[];
  routeDistances?: number[];
  /** New personal records set in this race: label + value ("10 km", "48:12"). */
  records?: Array<{ label: string; value: string }>;
  /** "Thiếu dữ liệu GPS km 6,8–9,5". */
  gaps?: string;
  /**
   * Not hidden, in the Runner's order. Each a card `{ strokes, text?, font? }` (typed wish and/or drawn signature,
   * 17/12/2026) or, from app builds before that, a bare stroke list.
   */
  signatures: Array<Stroke[] | WishCard>;
  /** The account's avatar as a data: URL (the file is private; the app fetches it with its sign-in). */
  avatar?: string;
}

/** Where a signature card sits: top-left corner and width, as shares of the certificate's width and height. */
export interface Spot {
  x: number;
  y: number;
  w: number;
}

/** The Runner's own look, kept only on the phone. */
export interface AwardStyle {
  paper: string;
  accent: string;
  /** A photo behind the certificate, as a data: URL. */
  photo?: string;
  /** One per drawn signature, in order; null or missing: the default place. */
  spots?: Array<Spot | null>;
}

export const AWARD_PAPERS = ['#FBFBF8', '#F2F5F3', '#FFFFFF'] as const;
export const AWARD_ACCENTS = ['#1B4D3E', '#1F3A7A', '#7A1F2B', '#111418', '#C9487A'] as const;
export const DEFAULT_AWARD_STYLE: AwardStyle = { paper: AWARD_PAPERS[0], accent: AWARD_ACCENTS[0] };

/** Proposed: the certificate has room for this many handwritten cards (3 × 2); more become "và N người khác". */
export const AWARD_MAX_SIGNATURES = 6;
/** Smallest and largest card when the Runner resizes one, as a share of the width (proposed). */
export const SPOT_MIN_W = 0.1;
export const SPOT_MAX_W = 0.45;
const GOLD = '#c8b27a';

const INK = '#111418';
const MUTE = '#4b4f55';
const HAIR = 'rgba(17,20,24,0.18)';
const HEX = /^#[0-9a-fA-F]{6}$/;

export interface AwardFonts {
  body: string;
  serif: string;
  numbers: string;
  brand: string;
  /** Handwriting fonts of typed wishes: CSS family and weight. */
  wish?: Record<WishFont, { family: string; weight: number }>;
}

export interface AwardImages {
  avatar?: HTMLImageElement;
  photo?: HTMLImageElement;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const awardValid = (v: unknown): v is AwardImageInput =>
  !!v &&
  typeof v === 'object' &&
  typeof (v as AwardImageInput).runnerName === 'string' &&
  typeof (v as AwardImageInput).raceName === 'string' &&
  Array.isArray((v as AwardImageInput).signatures) &&
  typeof (v as AwardImageInput).distanceMeters === 'number';

const spotValid = (s: unknown): s is Spot =>
  !!s && typeof s === 'object' && [(s as Spot).x, (s as Spot).y, (s as Spot).w].every((n) => typeof n === 'number' && Number.isFinite(n));

/** Anything the app sends for the look, made safe: unknown colours fall back, spots are kept inside the sheet. */
export function styleOf(v: unknown): AwardStyle {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<AwardStyle>;
  return {
    paper: typeof o.paper === 'string' && HEX.test(o.paper) ? o.paper : DEFAULT_AWARD_STYLE.paper,
    accent: typeof o.accent === 'string' && HEX.test(o.accent) ? o.accent : DEFAULT_AWARD_STYLE.accent,
    ...(typeof o.photo === 'string' && o.photo.startsWith('data:image/') ? { photo: o.photo } : {}),
    ...(Array.isArray(o.spots) ? { spots: o.spots.map((s) => (spotValid(s) ? clampSpot(s) : null)) } : {}),
  };
}

/** Keeps a card the right size and wholly on the certificate. */
export function clampSpot(s: Spot): Spot {
  const w = Math.min(SPOT_MAX_W, Math.max(SPOT_MIN_W, s.w));
  const hShare = (w * AWARD_W) / SIGNATURE_ASPECT / AWARD_H;
  return { w, x: Math.min(1 - w, Math.max(0, s.x)), y: Math.min(1 - hShare, Math.max(0, s.y)) };
}

export const spotBox = (s: Spot): Box => ({ x: s.x * AWARD_W, y: s.y * AWARD_H, w: s.w * AWARD_W, h: (s.w * AWARD_W) / SIGNATURE_ASPECT });

const clock = (s: number) => {
  const t = Math.round(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
};

// The sheet: frame at 30 px, content between X and R.
const X = 96;
const R = AWARD_W - 96;
const SIG_LEFT = 330;
const SIG_TOP = 1048;
const SIG_BOTTOM = 1256;

/** Where the signatures sit before the Runner moves any: a grid of 3 columns, one or two rows, right of the caption. */
export function defaultSpots(n: number): Spot[] {
  if (n <= 0) return [];
  const cols = 3;
  const rows = Math.ceil(n / cols);
  const gapX = 19;
  const gapY = 8;
  const w = (R - SIG_LEFT - gapX * (cols - 1)) / cols;
  const h = w / SIGNATURE_ASPECT;
  const top = SIG_TOP + (SIG_BOTTOM - SIG_TOP - rows * h - (rows - 1) * gapY) / 2;
  return Array.from({ length: n }, (_, i) => ({
    x: (SIG_LEFT + (i % cols) * (w + gapX)) / AWARD_W,
    y: (top + Math.floor(i / cols) * (h + gapY)) / AWARD_H,
    w: w / AWARD_W,
  }));
}

/** The place of each drawn signature: the Runner's own where set, the default otherwise. */
export function spotsFor(count: number, saved: ReadonlyArray<Spot | null> | undefined): Spot[] {
  const base = defaultSpots(count);
  return base.map((d, i) => {
    const s = saved?.[i];
    return s ? clampSpot(s) : d;
  });
}

/** The cards to draw, whatever form they came in. */
export const cardsOf = (list: AwardImageInput['signatures']): WishCard[] => list.map(wishCardOf).filter((c): c is WishCard => !!c);

/**
 * Pen strokes into a box, keeping the signing box's shape. A fine pen (thinner since 17/12/2026: the first one read
 * as a marker), the points joined by smooth curves rather than straight bits.
 */
export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: readonly Stroke[], box: Box, color: string): void {
  const w = Math.min(box.w, box.h * SIGNATURE_ASPECT);
  const h = w / SIGNATURE_ASPECT;
  const x0 = box.x + (box.w - w) / 2;
  const y0 = box.y + (box.h - h) / 2;
  const width = Math.min(3, Math.max(1.3, h * 0.014));
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    if (s.length === 1) {
      ctx.beginPath();
      ctx.arc(x0 + s[0]![0] * w, y0 + s[0]![1] * h, width / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    const pts = s.map(([x, y]) => [x0 + x * w, y0 + y * h] as const);
    ctx.beginPath();
    ctx.moveTo(pts[0]![0], pts[0]![1]);
    if (pts.length === 2) ctx.lineTo(pts[1]![0], pts[1]![1]);
    // Through the midpoints, with each point as the control: a smooth line that stays on the stroke.
    for (let i = 1; i < pts.length - 1; i++) {
      const [cx, cy] = pts[i]!;
      const [nx, ny] = pts[i + 1]!;
      ctx.quadraticCurveTo(cx, cy, i === pts.length - 2 ? nx : (cx + nx) / 2, i === pts.length - 2 ? ny : (cy + ny) / 2);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** Words into lines no wider than `max` at the current font. */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > max) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** A typed wish set as large as fits the box, on up to `maxLines` lines, centred. */
function drawWishText(ctx: CanvasRenderingContext2D, text: string, box: Box, color: string, font: { family: string; weight: number }, maxLines: number): void {
  const lead = 1.18;
  let size = Math.min(box.h / lead, box.h * 0.62);
  let lines: string[] = [];
  for (; size >= 8; size *= 0.92) {
    ctx.font = `${font.weight} ${size}px ${font.family}`;
    lines = wrap(ctx, text, box.w);
    if (lines.length <= maxLines && lines.length * size * lead <= box.h && lines.every((l) => ctx.measureText(l).width <= box.w)) break;
  }
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    lines[maxLines - 1] = `${lines[maxLines - 1]}…`;
  }
  ctx.save();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const top = box.y + (box.h - lines.length * size * lead) / 2 + (size * lead) / 2;
  lines.forEach((l, i) => {
    let t = l;
    while (t.length > 1 && ctx.measureText(t).width > box.w) t = `${t.slice(0, -2)}…`;
    ctx.fillText(t, box.x + box.w / 2, top + i * size * lead);
  });
  ctx.restore();
}

/**
 * One supporter's card: the typed wish on top in its handwriting font, the drawn signature under it; either alone
 * takes the whole box.
 */
export function drawWishCard(ctx: CanvasRenderingContext2D, card: WishCard, box: Box, color: string, fonts: AwardFonts['wish']): void {
  const text = card.text?.trim();
  const font = text ? fonts?.[card.font ?? 'DANCING'] ?? { family: 'cursive', weight: 400 } : undefined;
  const drawn = card.strokes.length > 0;
  if (text && font && drawn) {
    const split = box.h * 0.5;
    drawWishText(ctx, text, { x: box.x, y: box.y, w: box.w, h: split }, color, font, 2);
    drawStrokes(ctx, card.strokes, { x: box.x, y: box.y + split, w: box.w, h: box.h - split }, color);
  } else if (text && font) {
    drawWishText(ctx, text, box, color, font, 3);
  } else if (drawn) {
    drawStrokes(ctx, card.strokes, box, color);
  }
}

/** Draws the image to cover the box (cropped, centred), like CSS object-fit: cover. */
function cover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, box: Box): void {
  const scale = Math.max(box.w / img.naturalWidth, box.h / img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  ctx.drawImage(img, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h);
}

/** The badge: a round seal in the accent colour, centred under the title. */
const BADGE = { x: AWARD_W / 2, y: 380, r: 84 };

/** The race year, in Vietnam. */
const raceYear = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' });

/**
 * A seal like a finisher medal: notched rim, "FINISHER · RUNCHEER" set round the band, the registered distance large
 * in the middle and the year under it. Paper-coloured ink on the accent.
 */
function drawBadge(ctx: CanvasRenderingContext2D, d: AwardImageInput, accent: string, paper: string, fonts: AwardFonts): void {
  const { x, y, r } = BADGE;
  ctx.save();
  ctx.translate(x, y);
  // Gold outer ring (gold only marks rings, stars and trophies).
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, r + 7, 0, Math.PI * 2);
  ctx.stroke();
  ctx.rotate((-8 * Math.PI) / 180);
  // Notched rim.
  const teeth = 56;
  ctx.beginPath();
  for (let i = 0; i <= teeth * 2; i++) {
    const a = (i / (teeth * 2)) * Math.PI * 2;
    const rr = i % 2 === 0 ? r : r * 0.93;
    if (i === 0) ctx.moveTo(rr * Math.cos(a), rr * Math.sin(a));
    else ctx.lineTo(rr * Math.cos(a), rr * Math.sin(a));
  }
  ctx.closePath();
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.strokeStyle = paper;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.84, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.58, 0, Math.PI * 2);
  ctx.stroke();
  // Words round the band, reading clockwise from the top.
  ctx.fillStyle = paper;
  ctx.font = `600 ${Math.round(r * 0.13)}px ${fonts.body}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const band = 'FINISHER  ★  RUNCHEER  ★  FINISHER  ★  RUNCHEER  ★  ';
  const chars = [...band];
  const radius = r * 0.71;
  const step = (Math.PI * 2) / chars.length;
  chars.forEach((ch, i) => {
    const a = -Math.PI / 2 + i * step;
    ctx.save();
    ctx.translate(radius * Math.cos(a), radius * Math.sin(a));
    ctx.rotate(a + Math.PI / 2);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
  });
  // Distance and year in the middle.
  const big = (d.distanceLabel || 'FINISH').toUpperCase();
  let size = 40;
  ctx.font = `600 ${size}px ${fonts.numbers}`;
  while (size > 20 && ctx.measureText(big).width > r * 0.95) ctx.font = `600 ${(size -= 2)}px ${fonts.numbers}`;
  ctx.fillText(big, 0, -6);
  ctx.font = `500 15px ${fonts.numbers}`;
  ctx.fillText(raceYear(d.startedAt), 0, size * 0.5 + 10);
  ctx.restore();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

/** The size of the resize handle at a card's lower-right corner, in certificate pixels. */
export const HANDLE = 44;

/**
 * Draws the certificate. `selected` (editing only, never in the saved PNG) outlines one card and shows its resize
 * handle. Returns where each signature card was drawn, for dragging.
 */
export function drawAward(canvas: HTMLCanvasElement, d: AwardImageInput, styleIn: AwardStyle, fonts: AwardFonts, images: AwardImages, selected?: number): Box[] {
  canvas.width = AWARD_W;
  canvas.height = AWARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  const style = styleOf(styleIn);
  const accent = style.accent;
  const font = (family: string, weight: number, size: number, italic = false) => `${italic ? 'italic ' : ''}${weight} ${size}px ${family}`;
  const spaced = (text: string, x: number, y: number, px: number, align: 'left' | 'right' | 'center' = 'left') => {
    const widths = [...text].map((ch) => ctx.measureText(ch).width + px);
    const total = widths.reduce((a, b) => a + b, 0) - px;
    let at = align === 'right' ? x - total : align === 'center' ? x - total / 2 : x;
    [...text].forEach((ch, i) => {
      ctx.fillText(ch, at, y);
      at += widths[i]!;
    });
  };
  const fit = (text: string, max: number) => {
    if (ctx.measureText(text).width <= max) return text;
    let t = text;
    while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
  };
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // Paper, or the Runner's photo under a veil of paper so the ink still reads.
  ctx.fillStyle = style.paper;
  ctx.fillRect(0, 0, AWARD_W, AWARD_H);
  if (images.photo) {
    cover(ctx, images.photo, { x: 0, y: 0, w: AWARD_W, h: AWARD_H });
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = style.paper;
    ctx.fillRect(0, 0, AWARD_W, AWARD_H);
    ctx.globalAlpha = 1;
  }

  // Double frame.
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.strokeRect(30, 30, AWARD_W - 60, AWARD_H - 60);
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(42, 42, AWARD_W - 84, AWARD_H - 84);
  ctx.globalAlpha = 1;

  const centre = (text: string, y: number) => {
    ctx.textAlign = 'center';
    ctx.fillText(text, AWARD_W / 2, y);
    ctx.textAlign = 'left';
  };

  // Head.
  ctx.fillStyle = INK;
  ctx.font = font(fonts.brand, 700, 34);
  ctx.fillText('RunCheer', X, 110);
  ctx.fillStyle = accent;
  ctx.font = font(fonts.body, 600, 16);
  spaced('ALWAYS BY YOUR SIDE', R, 106, 5, 'right');
  ctx.fillStyle = INK;
  let titleSize = 54;
  const titleW = () => {
    ctx.font = font(fonts.numbers, 600, titleSize);
    return [...'FINISHER CERTIFICATE'].reduce((a, ch) => a + ctx.measureText(ch).width + 9, -9);
  };
  while (titleSize > 36 && titleW() > R - X) titleSize -= 2;
  ctx.font = font(fonts.numbers, 600, titleSize);
  spaced('FINISHER CERTIFICATE', AWARD_W / 2, 200, 9, 'center');
  ctx.fillStyle = MUTE;
  ctx.font = font(fonts.serif, 500, 34, true);
  centre('Chứng nhận hoàn thành', 258);

  drawBadge(ctx, d, accent, style.paper, fonts);

  // Avatar and name, centred together.
  const avatar = 104;
  const cy = 560;
  let nameSize = 96;
  ctx.font = font(fonts.serif, 500, nameSize);
  const nameMax = R - X - (images.avatar ? avatar + 30 : 0);
  while (nameSize > 52 && ctx.measureText(d.runnerName).width > nameMax) ctx.font = font(fonts.serif, 500, (nameSize -= 4));
  const name = fit(d.runnerName, nameMax);
  const nameW = ctx.measureText(name).width;
  const groupW = nameW + (images.avatar ? avatar + 30 : 0);
  let gx = (AWARD_W - groupW) / 2;
  if (images.avatar) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(gx + avatar / 2, cy, avatar / 2 + 9, 0, Math.PI * 2);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(gx + avatar / 2, cy, avatar / 2, 0, Math.PI * 2);
    ctx.clip();
    cover(ctx, images.avatar, { x: gx, y: cy - avatar / 2, w: avatar, h: avatar });
    ctx.restore();
    gx += avatar + 30;
  }
  ctx.fillStyle = INK;
  ctx.fillText(name, gx, cy + nameSize * 0.3);

  // "đã về đích <race> · <date>".
  const parts: Array<[string, number, string]> = [
    ['đã về đích ', 400, MUTE],
    [d.raceName, 600, INK],
    [` · ${shareDate(d.startedAt)}`, 400, MUTE],
  ];
  const lineW = () =>
    parts.map(([t, w]) => {
      ctx.font = font(fonts.body, w, 28);
      return ctx.measureText(t).width;
    });
  const first = lineW();
  const others = first[0]! + first[2]!;
  ctx.font = font(fonts.body, 600, 28);
  parts[1]![0] = fit(d.raceName, R - X - others);
  const widths = lineW();
  let rx = (AWARD_W - widths.reduce((a, b) => a + b, 0)) / 2;
  parts.forEach(([t, w, c], i) => {
    ctx.font = font(fonts.body, w, 28);
    ctx.fillStyle = c;
    ctx.fillText(t, rx, 688);
    rx += widths[i]!;
  });

  // Finish time: the one large figure, in the accent.
  ctx.fillStyle = accent;
  ctx.font = font(fonts.body, 600, 18);
  spaced('THỜI GIAN VỀ ĐÍCH', AWARD_W / 2, 758, 5, 'center');
  ctx.font = font(fonts.numbers, 600, 112);
  centre(d.durationSeconds !== undefined ? clock(d.durationSeconds) : '—', 870);
  // A new personal record set in this race, small under the time.
  if (d.records?.length) {
    ctx.fillStyle = INK;
    ctx.font = font(fonts.body, 600, 20);
    centre(fit(`Kỷ lục cá nhân mới · ${d.records.map((r) => `${r.label}: ${r.value}`).join(' · ')}`, R - X), 914);
  }

  // Row of three: distance run, average pace, BIB (the registered distance without a BIB).
  const kmText = (d.distanceMeters / 1000).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const cells: Array<{ label: string; value: string; unit?: string }> = [
    { label: 'CỰ LY', value: kmText, unit: 'KM' },
    {
      label: 'PACE TB',
      value: d.averagePaceSecondsPerKm !== undefined ? formatPace({ secondsPerKm: d.averagePaceSecondsPerKm }).replace(/\s*\/\s*km$/i, '') : '—',
      ...(d.averagePaceSecondsPerKm !== undefined ? { unit: '/KM' } : {}),
    },
    d.bib ? { label: 'BIB', value: d.bib } : { label: 'CỰ LY ĐĂNG KÝ', value: d.distanceLabel || '—' },
  ];
  const tableTop = 938;
  const tableBottom = 1020;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(X, tableTop);
  ctx.lineTo(R, tableTop);
  ctx.moveTo(X, tableBottom);
  ctx.lineTo(R, tableBottom);
  ctx.stroke();
  const cw = (R - X) / cells.length;
  cells.forEach((c, i) => {
    const cx = X + i * cw;
    if (i > 0) {
      ctx.strokeStyle = HAIR;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, tableTop + 12);
      ctx.lineTo(cx, tableBottom - 4);
      ctx.stroke();
    }
    const left = cx + (i === 0 ? 0 : 30);
    const room = cw - (i === 0 ? 20 : 40);
    ctx.fillStyle = accent;
    ctx.font = font(fonts.body, 600, 14);
    spaced(c.label, left, tableTop + 30, 4);
    let size = 44;
    const width = () => {
      ctx.font = font(fonts.numbers, 500, size);
      const v = ctx.measureText(c.value).width;
      if (!c.unit) return v;
      ctx.font = font(fonts.numbers, 500, 20);
      return v + 8 + ctx.measureText(c.unit).width;
    };
    while (size > 26 && width() > room) size -= 2;
    ctx.font = font(fonts.numbers, 500, size);
    ctx.fillStyle = INK;
    const vy = tableTop + 72;
    const value = fit(c.value, room);
    ctx.fillText(value, left, vy);
    if (c.unit) {
      const vw = ctx.measureText(value).width;
      ctx.font = font(fonts.numbers, 500, 20);
      ctx.fillText(c.unit, left + vw + 8, vy);
    }
  });

  // Supporters' wishes: the caption, then the cards (anywhere the Runner put them).
  const cards = cardsOf(d.signatures);
  const shown = cards.slice(0, AWARD_MAX_SIGNATURES);
  const extra = cards.length - shown.length;
  ctx.fillStyle = INK;
  ctx.font = font(fonts.serif, 500, 28, true);
  if (shown.length === 0) {
    ctx.fillText('Chưa có lời chúc nào.', X, 1100);
  } else {
    ['Lời chúc từ', 'những người', 'cổ vũ'].forEach((line, i) => ctx.fillText(line, X, 1092 + i * 35));
    if (extra > 0) {
      ctx.fillStyle = MUTE;
      ctx.font = font(fonts.body, 400, 18);
      ctx.fillText(`và ${extra} người khác`, X, 1204);
    }
  }
  const spots = spotsFor(shown.length, style.spots);
  const boxes = spots.map(spotBox);
  // Ink straight on the paper (owner's call 15/12/2026: no white card behind a signature).
  boxes.forEach((b, i) => {
    drawWishCard(ctx, shown[i]!, { x: b.x + b.w * 0.04, y: b.y + b.h * 0.06, w: b.w * 0.92, h: b.h * 0.88 }, INK, fonts.wish);
    if (i === selected) {
      ctx.save();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 4;
      ctx.setLineDash([14, 10]);
      ctx.strokeRect(b.x - 6, b.y - 6, b.w + 12, b.h + 12);
      ctx.setLineDash([]);
      ctx.fillStyle = accent;
      ctx.fillRect(b.x + b.w - HANDLE / 2, b.y + b.h - HANDLE / 2, HANDLE, HANDLE);
      ctx.restore();
    }
  });

  // Foot: where the figures come from (and any GPS gap), and who issued it.
  const footY = 1282;
  ctx.font = font(fonts.body, 400, 15);
  const issued = 'RunCheer tự cấp: giải tạo trước, chạy đủ tuyến.';
  const issuedW = ctx.measureText(issued).width;
  ctx.fillStyle = MUTE;
  ctx.textAlign = 'right';
  ctx.fillText(issued, R, footY);
  ctx.textAlign = 'left';
  const [label, ...rest] = d.source.split(' · ');
  ctx.font = font(fonts.body, 600, 15);
  ctx.fillStyle = INK;
  ctx.fillText(label ?? '', X, footY);
  const labelW = ctx.measureText(label ?? '').width;
  ctx.font = font(fonts.body, 400, 15);
  ctx.fillStyle = MUTE;
  const tail = [rest.join(' · '), d.gaps].filter(Boolean).join(' · ');
  if (tail) ctx.fillText(fit(` · ${tail}`, R - X - issuedW - labelW - 30), X + labelW, footY);
  return boxes;
}
