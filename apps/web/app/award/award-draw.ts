import { formatPace, SIGNATURE_ASPECT, type LatLon, type Stroke } from '@runcheer/geo-core';
import { shareDate } from '../share-image-draw';

/**
 * The finisher certificate (owner's decisions 14–15/12/2026, design "Hướng A · Cổ điển"): issued by the app on its
 * own after a race run in full, drawn on the phone (embed page in the app's WebView), never on a server. 16:9, white
 * paper with a thin double frame, the Runner's avatar and name, the results table (BIB, distance, finish time, pace)
 * and the supporters' handwritten wishes in black ink straight on the paper. The Runner picks the colours, may put a photo
 * of their own behind (kept on the phone) and drags each signature where they like.
 */
export const AWARD_W = 1920;
export const AWARD_H = 1080;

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
  /** Not hidden, in the Runner's order. */
  signatures: Stroke[][];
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
export const AWARD_ACCENTS = ['#1B4D3E', '#1F3A7A', '#7A1F2B', '#111418'] as const;
export const DEFAULT_AWARD_STYLE: AwardStyle = { paper: AWARD_PAPERS[0], accent: AWARD_ACCENTS[0] };

/** Proposed: the certificate has room for this many handwritten cards; more become "và N người khác". */
export const AWARD_MAX_SIGNATURES = 12;
/** Smallest and largest card when the Runner resizes one, as a share of the width (proposed). */
export const SPOT_MIN_W = 0.07;
export const SPOT_MAX_W = 0.32;

const INK = '#111418';
const MUTE = '#4b4f55';
const HAIR = 'rgba(17,20,24,0.18)';
const HEX = /^#[0-9a-fA-F]{6}$/;

export interface AwardFonts {
  body: string;
  serif: string;
  numbers: string;
  brand: string;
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

// The sheet: frame at 40 px, content between X and R.
const X = 136;
const R = AWARD_W - 136;
const SIG_LEFT = X + 232;
const SIG_TOP = 664;
const SIG_BOTTOM = 964;

/** Where the signatures sit before the Runner moves any: one row along the foot, two rows past 6. */
export function defaultSpots(n: number): Spot[] {
  if (n <= 0) return [];
  const cols = n <= 6 ? n : Math.ceil(n / 2);
  const rows = Math.ceil(n / cols);
  const gap = 16;
  const width = R - SIG_LEFT;
  const w = Math.min(300, (width - gap * (cols - 1)) / cols);
  const h = w / SIGNATURE_ASPECT;
  const top = SIG_BOTTOM - rows * h - (rows - 1) * gap;
  return Array.from({ length: n }, (_, i) => ({
    x: (SIG_LEFT + (i % cols) * (w + gap)) / AWARD_W,
    y: (top + Math.floor(i / cols) * (h + gap)) / AWARD_H,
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

/** Pen strokes into a box, keeping the signing box's shape. */
export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: readonly Stroke[], box: Box, color: string): void {
  const w = Math.min(box.w, box.h * SIGNATURE_ASPECT);
  const h = w / SIGNATURE_ASPECT;
  const x0 = box.x + (box.w - w) / 2;
  const y0 = box.y + (box.h - h) / 2;
  const width = Math.max(2, h * 0.028);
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
    ctx.beginPath();
    s.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x0 + x * w, y0 + y * h) : ctx.lineTo(x0 + x * w, y0 + y * h)));
    ctx.stroke();
  }
  ctx.restore();
}

/** Draws the image to cover the box (cropped, centred), like CSS object-fit: cover. */
function cover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, box: Box): void {
  const scale = Math.max(box.w / img.naturalWidth, box.h / img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  ctx.drawImage(img, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h);
}

/** The badge: a round seal in the accent colour, right of the name. */
const BADGE = { x: 1650, y: 336, r: 108 };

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
  ctx.font = `600 15px ${fonts.body}`;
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
  let size = 56;
  ctx.font = `600 ${size}px ${fonts.numbers}`;
  while (size > 26 && ctx.measureText(big).width > r * 0.95) ctx.font = `600 ${(size -= 2)}px ${fonts.numbers}`;
  ctx.fillText(big, 0, -6);
  ctx.font = `500 18px ${fonts.numbers}`;
  ctx.fillText(raceYear(d.startedAt), 0, size * 0.5 + 8);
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
  ctx.strokeRect(40, 40, AWARD_W - 80, AWARD_H - 80);
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(52, 52, AWARD_W - 104, AWARD_H - 104);
  ctx.globalAlpha = 1;

  // Head.
  ctx.fillStyle = INK;
  ctx.font = font(fonts.brand, 700, 28);
  ctx.fillText('RunCheer', X, 122);
  ctx.fillStyle = accent;
  ctx.font = font(fonts.body, 600, 15);
  spaced('ALWAYS BY YOUR SIDE', R, 118, 4, 'right');
  ctx.font = font(fonts.body, 600, 64);
  spaced('FINISHER CERTIFICATE', AWARD_W / 2, 200, 10, 'center');
  ctx.fillStyle = MUTE;
  ctx.font = font(fonts.serif, 500, 30, true);
  ctx.textAlign = 'center';
  ctx.fillText('Chứng nhận hoàn thành', AWARD_W / 2, 248);
  ctx.textAlign = 'left';

  // Avatar and name, centred together.
  const avatar = 120;
  let nameSize = 118;
  ctx.font = font(fonts.serif, 500, nameSize);
  // Centred, clear of the badge on the right.
  const nameMax = 2 * (BADGE.x - BADGE.r - 30 - AWARD_W / 2) - (images.avatar ? avatar + 40 : 0);
  while (nameSize > 64 && ctx.measureText(d.runnerName).width > nameMax) ctx.font = font(fonts.serif, 500, (nameSize -= 4));
  const name = fit(d.runnerName, nameMax);
  const nameW = ctx.measureText(name).width;
  const groupW = nameW + (images.avatar ? avatar + 40 : 0);
  let gx = (AWARD_W - groupW) / 2;
  const cy = 336;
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
    gx += avatar + 40;
  }
  ctx.fillStyle = INK;
  ctx.fillText(name, gx, cy + nameSize * 0.3);

  drawBadge(ctx, d, accent, style.paper, fonts);

  // "đã về đích <race> · <date>".
  const parts: Array<[string, number, string]> = [
    ['đã về đích  ', 400, MUTE],
    [d.raceName, 600, INK],
    [`  ·  ${shareDate(d.startedAt)}`, 400, MUTE],
  ];
  ctx.font = font(fonts.body, 600, 24);
  const raceMax = R - X - 420;
  const raceName = fit(d.raceName, raceMax);
  parts[1]![0] = raceName;
  const widths = parts.map(([t, w]) => {
    ctx.font = font(fonts.body, w, 24);
    return ctx.measureText(t).width;
  });
  let rx = (AWARD_W - widths.reduce((a, b) => a + b, 0)) / 2;
  parts.forEach(([t, w, c], i) => {
    ctx.font = font(fonts.body, w, 24);
    ctx.fillStyle = c;
    ctx.fillText(t, rx, 450);
    rx += widths[i]!;
  });

  // Results table: BIB (or the registered distance), distance run, finish time, pace.
  const kmText = (d.distanceMeters / 1000).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const record = d.records?.length ? `Kỷ lục mới · ${d.records.map((r) => `${r.label} ${r.value}`).join(' · ')}` : undefined;
  const cells: Array<{ label: string; value: string; unit?: string; sub?: string; accent?: boolean; weight?: number; share: number }> = [
    d.bib ? { label: 'BIB', value: d.bib, share: 1 } : { label: 'CỰ LY ĐĂNG KÝ', value: d.distanceLabel || '—', share: 1 },
    { label: 'CỰ LY', value: kmText, unit: 'KM', ...(d.bib && d.distanceLabel ? { sub: `đăng ký ${d.distanceLabel}` } : {}), share: 1 },
    { label: 'THỜI GIAN VỀ ĐÍCH', value: d.durationSeconds !== undefined ? clock(d.durationSeconds) : '—', accent: true, weight: 600, share: 1.25 },
    {
      label: 'PACE TB',
      value: d.averagePaceSecondsPerKm !== undefined ? formatPace({ secondsPerKm: d.averagePaceSecondsPerKm }).replace(/\s*\/\s*km$/i, '') : '—',
      ...(d.averagePaceSecondsPerKm !== undefined ? { unit: '/KM' } : {}),
      ...(record ? { sub: record } : {}),
      share: 1,
    },
  ];
  const tableTop = 484;
  const tableBottom = 670;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(X, tableTop);
  ctx.lineTo(R, tableTop);
  ctx.moveTo(X, tableBottom);
  ctx.lineTo(R, tableBottom);
  ctx.stroke();
  const total = cells.reduce((a, c) => a + c.share, 0);
  let cx = X;
  cells.forEach((c, i) => {
    const cw = ((R - X) * c.share) / total;
    if (i < cells.length - 1) {
      ctx.strokeStyle = HAIR;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx + cw, tableTop + 1);
      ctx.lineTo(cx + cw, tableBottom - 1);
      ctx.stroke();
    }
    const left = cx + (i === 0 ? 0 : 30);
    const room = cw - (i === 0 ? 30 : 60);
    ctx.fillStyle = accent;
    ctx.font = font(fonts.body, 600, 15);
    spaced(c.label, left, tableTop + 38, 4);
    let size = 104;
    const unitSize = () => Math.round(size * 0.4);
    const width = () => {
      ctx.font = font(fonts.numbers, c.weight ?? 500, size);
      const v = ctx.measureText(c.value).width;
      if (!c.unit) return v;
      ctx.font = font(fonts.numbers, 500, unitSize());
      return v + 8 + ctx.measureText(c.unit).width;
    };
    while (size > 56 && width() > room) size -= 4;
    ctx.font = font(fonts.numbers, c.weight ?? 500, size);
    ctx.fillStyle = c.accent ? accent : INK;
    const vy = tableTop + 140;
    ctx.fillText(c.value, left, vy);
    if (c.unit) {
      const vw = ctx.measureText(c.value).width;
      ctx.font = font(fonts.numbers, 500, unitSize());
      ctx.fillStyle = INK;
      ctx.fillText(c.unit, left + vw + 8, vy);
    }
    if (c.sub) {
      ctx.fillStyle = MUTE;
      ctx.font = font(fonts.body, 400, 17);
      ctx.fillText(fit(c.sub, room), left, vy + 30);
    }
    cx += cw;
  });

  // Supporters' wishes: the caption, then the cards (anywhere the Runner put them).
  const shown = d.signatures.slice(0, AWARD_MAX_SIGNATURES);
  const extra = d.signatures.length - shown.length;
  ctx.fillStyle = INK;
  ctx.font = font(fonts.serif, 500, 28, true);
  if (shown.length === 0) {
    ctx.fillText('Chưa có lời chúc viết tay nào.', X, SIG_BOTTOM - 12);
  } else {
    ctx.fillText('Lời chúc từ những', X, SIG_BOTTOM - 62);
    ctx.fillText('người cổ vũ', X, SIG_BOTTOM - 28);
    if (extra > 0) {
      ctx.fillStyle = MUTE;
      ctx.font = font(fonts.body, 400, 17);
      ctx.fillText(`và ${extra} người khác`, X, SIG_BOTTOM + 2);
    }
  }
  const spots = spotsFor(shown.length, style.spots);
  const boxes = spots.map(spotBox);
  // Ink straight on the paper (owner's call 15/12/2026: no white card behind a signature).
  boxes.forEach((b, i) => {
    drawStrokes(ctx, shown[i]!, { x: b.x + b.w * 0.04, y: b.y + b.h * 0.06, w: b.w * 0.92, h: b.h * 0.88 }, INK);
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

  // Foot: where the figures come from, and who issued it.
  const footY = 1000;
  ctx.font = font(fonts.body, 400, 16);
  const issued = 'RunCheer tự cấp: giải tạo trước, chạy đủ tuyến.';
  const issuedW = ctx.measureText(issued).width;
  ctx.fillStyle = MUTE;
  ctx.textAlign = 'right';
  ctx.fillText(issued, R, footY);
  ctx.textAlign = 'left';
  const [label, ...rest] = d.source.split(' · ');
  ctx.font = font(fonts.body, 600, 16);
  ctx.fillStyle = INK;
  ctx.fillText(label ?? '', X, footY);
  const labelW = ctx.measureText(label ?? '').width;
  ctx.font = font(fonts.body, 400, 16);
  ctx.fillStyle = MUTE;
  const tail = [rest.join(' · '), d.gaps].filter(Boolean).join(' · ');
  if (tail) ctx.fillText(fit(` · ${tail}`, R - X - issuedW - labelW - 40), X + labelW, footY);
  return boxes;
}
