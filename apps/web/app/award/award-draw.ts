import { formatPace, shareRouteLayout, SIGNATURE_ASPECT, type LatLon, type Stroke } from '@runcheer/geo-core';
import { drawRouteMark, shareDate } from '../share-image-draw';

/**
 * The award ("bằng khen", owner's decision 14/12/2026): issued by the app on its own after a race run in full,
 * drawn on the phone (embed page in the app's WebView), never on a server. The Runner's name, the race, the finish
 * time in large lime figures, the route ("two lines side by side", cut 300 m at each end like the share image), new
 * personal records, and the supporters' handwritten wishes and signatures (pen strokes) in a grid.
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
  route: LatLon[];
  routeDistances?: number[];
  /** New personal records set in this race: label + value ("10 km", "48:12"). */
  records?: Array<{ label: string; value: string }>;
  /** "Thiếu dữ liệu GPS km 6,8–9,5". */
  gaps?: string;
  /** Not hidden, in the Runner's order. */
  signatures: Stroke[][];
}

const INK = '#141517';
const WHITE = '#ffffff';
const MUTE = 'rgba(255,255,255,.62)';
const FAINT = 'rgba(255,255,255,.14)';
const LIME = '#cdf23f';
/** Proposed: the award has room for this many handwritten cells; more become "và N người khác". */
export const AWARD_MAX_SIGNATURES = 12;

export const awardValid = (v: unknown): v is AwardImageInput =>
  !!v &&
  typeof v === 'object' &&
  typeof (v as AwardImageInput).runnerName === 'string' &&
  typeof (v as AwardImageInput).raceName === 'string' &&
  Array.isArray((v as AwardImageInput).route) &&
  Array.isArray((v as AwardImageInput).signatures) &&
  typeof (v as AwardImageInput).distanceMeters === 'number';

const clock = (s: number) => {
  const t = Math.round(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
};

/** Pen strokes into a box, keeping the signing box's shape. */
export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: readonly Stroke[], box: { x: number; y: number; w: number; h: number }, color: string): void {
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

export function drawAward(canvas: HTMLCanvasElement, d: AwardImageInput, family: string): void {
  canvas.width = AWARD_W;
  canvas.height = AWARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const F = (weight: number, size: number) => `${weight} ${size}px ${family}`;
  const X = 96;
  const R = AWARD_W - X;
  const spaced = (text: string, x: number, y: number, px: number, align: 'left' | 'right' = 'left') => {
    const widths = [...text].map((ch) => ctx.measureText(ch).width + px);
    const total = widths.reduce((a, b) => a + b, 0) - px;
    let at = align === 'right' ? x - total : x;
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

  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, AWARD_W, AWARD_H);
  ctx.strokeStyle = FAINT;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(36, 36, AWARD_W - 72, AWARD_H - 72, 36);
  ctx.stroke();
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // Head.
  ctx.fillStyle = LIME;
  ctx.font = F(700, 28);
  spaced('RUNCHEER', X, 128, 8);
  ctx.fillStyle = MUTE;
  ctx.font = F(600, 22);
  spaced('BẰNG KHEN', R, 128, 6, 'right');
  ctx.font = F(600, 26);
  spaced('CHỨNG NHẬN HOÀN THÀNH', X, 222, 4);
  ctx.fillStyle = WHITE;
  let nameSize = 88;
  ctx.font = F(700, nameSize);
  while (nameSize > 54 && ctx.measureText(d.runnerName).width > R - X) ctx.font = F(700, (nameSize -= 4));
  ctx.fillText(fit(d.runnerName, R - X), X, 316);
  ctx.font = F(700, 36);
  ctx.fillText(fit(d.raceName, R - X), X, 378);
  ctx.fillStyle = MUTE;
  ctx.font = F(400, 30);
  ctx.fillText(fit([d.distanceLabel, d.bib ? `BIB ${d.bib}` : '', shareDate(d.startedAt)].filter(Boolean).join(' · '), R - X), X, 424);

  // Finish time, distance, pace on the left; the route on the right.
  ctx.fillStyle = MUTE;
  ctx.font = F(600, 22);
  spaced('THỜI GIAN VỀ ĐÍCH', X, 500, 4);
  const big = d.durationSeconds !== undefined ? clock(d.durationSeconds) : '—';
  let size = 150;
  ctx.font = F(700, size);
  while (size > 90 && ctx.measureText(big).width > 520) ctx.font = F(700, (size -= 6));
  ctx.fillStyle = LIME;
  ctx.fillText(big, X - 4, 500 + size * 0.86);
  const rowY = 500 + size * 0.86 + 62;
  const row: Array<[string, string]> = [
    ['CỰ LY', `${(d.distanceMeters / 1000).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} km`],
    ['PACE TB', d.averagePaceSecondsPerKm !== undefined ? formatPace({ secondsPerKm: d.averagePaceSecondsPerKm }) : '—'],
  ];
  row.forEach(([label, value], i) => {
    const x = X + i * 260;
    ctx.fillStyle = MUTE;
    ctx.font = F(600, 20);
    spaced(label, x, rowY, 4);
    ctx.fillStyle = WHITE;
    ctx.font = F(700, 40);
    ctx.fillText(value, x, rowY + 48);
  });
  if (d.route.length >= 2) {
    const layout = shareRouteLayout(d.route, { ...(d.routeDistances ? { distances: d.routeDistances } : {}), trim: true }, { routeBox: { x: 650, y: 462, w: 334, h: 300 }, sideOffsetPx: 11 });
    drawRouteMark(ctx, layout, { line: WHITE, buddy: LIME }, 0.7);
  }

  // New personal records, on a lime strip.
  let y = 800;
  if (d.records && d.records.length > 0) {
    ctx.fillStyle = LIME;
    ctx.beginPath();
    ctx.roundRect(X, y, R - X, 64, 32);
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.font = F(700, 26);
    const text = `KỶ LỤC CÁ NHÂN MỚI · ${d.records.map((r) => `${r.label}: ${r.value}`).join(' · ')}`;
    ctx.fillText(fit(text, R - X - 56), X + 28, y + 42);
    y += 96;
  } else y += 20;

  // Handwritten wishes and signatures.
  ctx.strokeStyle = FAINT;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(X, y);
  ctx.lineTo(R, y);
  ctx.stroke();
  ctx.fillStyle = MUTE;
  ctx.font = F(600, 22);
  spaced('LỜI CHÚC CỦA NGƯỜI CỔ VŨ', X, y + 42, 4);
  const top = y + 66;
  const bottom = 1236;
  const sigs = d.signatures;
  if (sigs.length === 0) {
    ctx.font = F(400, 28);
    ctx.fillText('Chưa có lời chúc viết tay nào.', X, top + 40);
  } else {
    const extra = sigs.length > AWARD_MAX_SIGNATURES ? sigs.length - (AWARD_MAX_SIGNATURES - 1) : 0;
    const shown = extra ? sigs.slice(0, AWARD_MAX_SIGNATURES - 1) : sigs;
    const cells = shown.length + (extra ? 1 : 0);
    const cols = cells <= 2 ? 2 : cells <= 6 ? 3 : 4;
    const rows = Math.ceil(cells / cols);
    const gap = 16;
    const cw = (R - X - gap * (cols - 1)) / cols;
    const ch = Math.min(cw / SIGNATURE_ASPECT, (bottom - top - gap * (rows - 1)) / rows);
    for (let i = 0; i < cells; i++) {
      const box = { x: X + (i % cols) * (cw + gap), y: top + Math.floor(i / cols) * (ch + gap), w: cw, h: ch };
      ctx.strokeStyle = FAINT;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(box.x, box.y, box.w, box.h, 18);
      ctx.stroke();
      if (i < shown.length) drawStrokes(ctx, shown[i]!, { x: box.x + 10, y: box.y + 8, w: box.w - 20, h: box.h - 16 }, WHITE);
      else {
        ctx.fillStyle = MUTE;
        ctx.font = F(600, 26);
        ctx.textAlign = 'center';
        ctx.fillText(`và ${extra} người khác`, box.x + box.w / 2, box.y + box.h / 2 + 9);
        ctx.textAlign = 'left';
      }
    }
  }

  // Foot: where the figures come from, and who issued it.
  ctx.fillStyle = MUTE;
  ctx.font = F(400, 21);
  ctx.fillText(fit([d.source, d.gaps].filter(Boolean).join(' · '), R - X), X, 1270);
  ctx.font = F(400, 20);
  ctx.fillText('RunCheer tự cấp: giải tạo trước, chạy đủ tuyến.', X, 1304);
  ctx.fillStyle = LIME;
  ctx.font = F(600, 20);
  spaced('ALWAYS BY YOUR SIDE', R, 1304, 3, 'right');
}
