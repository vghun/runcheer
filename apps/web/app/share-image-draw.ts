import { DEFAULT_SHARE_IMAGE_CONFIG, shareImageNumbers, shareRouteLayout, type LatLon, type Pt, type ShareRouteLayout } from '@runcheer/geo-core';

/**
 * The share image of one run (design approved by the owner 14/12/2026): a transparent PNG with the route drawn as
 * "two lines side by side" and the numbers, to lay over a photo. Drawn on a canvas, not SVG, so Safari on iPhone
 * exports it with the right font. Nothing is painted behind: the background stays transparent.
 * Used by the result page and by the page the app embeds (`/embed/share-image`).
 */

export type ShareStyle = 'white' | 'black' | 'lime';

/** What the image needs, worked out on the Runner's device (never sent to the server). */
export interface ShareImageInput {
  title: string;
  startedAt: number;
  distanceMeters: number;
  durationSeconds?: number;
  averagePaceSecondsPerKm?: number;
  /** "Từ Garmin · Forerunner 55" (FILE) or the ESTIMATED wording. */
  source: string;
  /** The route drawn: the watch's track (FILE) or the part of the GPX route covered (ESTIMATED). */
  route: LatLon[];
  /** Distance at each route point as the watch counted it (FILE); measured along the points otherwise. */
  routeDistances?: number[];
}

export const SHARE_STYLES: Record<ShareStyle, { label: string; main: string; mute: string; line: string; buddy: string; shadow: string }> = {
  white: { label: 'Trắng', main: '#ffffff', mute: 'rgba(255,255,255,.86)', line: '#ffffff', buddy: '#cdf23f', shadow: 'rgba(0,0,0,.55)' },
  black: { label: 'Đen', main: '#121314', mute: 'rgba(18,19,20,.82)', line: '#121314', buddy: '#4a6a00', shadow: 'rgba(255,255,255,.55)' },
  lime: { label: 'Xanh chanh', main: '#cdf23f', mute: 'rgba(205,242,63,.9)', line: '#cdf23f', buddy: '#ffffff', shadow: 'rgba(0,0,0,.55)' },
};

/** "12 tháng 12, 2026", Vietnam time. */
export const shareDate = (ms: number) => new Date(ms).toLocaleDateString('vi-VN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' });

/** The family name of the page's body font (Be Vietnam Pro, loaded by next/font under its own name). */
export function bodyFontFamily(): string {
  return getComputedStyle(document.body).fontFamily || '"Be Vietnam Pro", system-ui, sans-serif';
}

/**
 * Waits for the weights the image uses, so the first drawing already has Vietnamese accents in the right font.
 * `numbers`: the family of the figures (Manrope, redesign 15/12/2026), when it differs from the text.
 */
export async function loadShareFonts(family: string, numbers?: string): Promise<void> {
  const loads = [400, 600, 700].map((w) => document.fonts.load(`${w} 60px ${family}`, 'Chạy sáng ạ ế ở 0123'));
  if (numbers) loads.push(...[600, 700].map((w) => document.fonts.load(`${w} 60px ${numbers}`, '0123456789,:/km—')));
  await Promise.all(loads.map((p) => p.catch(() => [])));
  await document.fonts.ready;
}

export function shareLayout(input: ShareImageInput, trim: boolean): ShareRouteLayout {
  return shareRouteLayout(input.route, { ...(input.routeDistances ? { distances: input.routeDistances } : {}), trim });
}

/** Sizes of the figures (redesign 15/12/2026, proposed): the distance stays the largest, closer to time and pace. */
export const SHARE_KM_PX = 150;
export const SHARE_KM_MIN_PX = 110;
export const SHARE_TIME_PX = 96;

/** Draws the image on `canvas` (sized 1080×1350). `numbers` is the family of the figures (default: `family`). */
export function drawShareImage(canvas: HTMLCanvasElement, input: ShareImageInput, style: ShareStyle, trim: boolean, family: string, numbers: string = family): ShareRouteLayout {
  const { width: W, height: H } = DEFAULT_SHARE_IMAGE_CONFIG;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const layout = shareLayout(input, trim);
  if (!ctx) return layout;
  ctx.clearRect(0, 0, W, H);
  const c = SHARE_STYLES[style];
  const shadow = (blur: number) => {
    ctx.shadowColor = c.shadow;
    ctx.shadowBlur = blur;
    ctx.shadowOffsetY = 2;
  };
  const F = (weight: number, size: number) => `${weight} ${size}px ${family}`;
  const N = (weight: number, size: number) => `${weight} ${size}px ${numbers}`;
  const spaced = (text: string, x: number, y: number, px: number) => {
    // letterSpacing is not in every browser's canvas yet: space the letters by hand.
    let at = x;
    for (const ch of text) {
      ctx.fillText(ch, at, y);
      at += ctx.measureText(ch).width + px;
    }
  };

  // The route: the Runner's line, the companion line beside it with a tick at each km, meeting at the finish.
  shadow(14);
  drawRouteMark(ctx, layout, { line: c.line, buddy: c.buddy });

  // Text.
  const n = shareImageNumbers(input);
  const X = 90;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  shadow(12);
  ctx.fillStyle = c.buddy;
  ctx.font = F(700, 30);
  spaced('RUNCHEER', X, 120, 8);
  ctx.fillStyle = c.main;
  ctx.font = F(700, 58);
  ctx.fillText(fitText(ctx, input.title, W - 2 * X), X, 192);
  ctx.fillStyle = c.mute;
  ctx.font = F(400, 34);
  ctx.fillText(shareDate(input.startedAt), X, 240);

  // Distance: the largest figure, smaller when a long one would not fit.
  let size = SHARE_KM_PX;
  ctx.font = N(600, size);
  while (size > SHARE_KM_MIN_PX && ctx.measureText(n.km).width > W - 2 * X - 140) ctx.font = N(600, (size -= 10));
  ctx.fillStyle = c.main;
  ctx.fillText(n.km, X - 6, 1112);
  const kmW = ctx.measureText(n.km).width;
  ctx.fillStyle = c.buddy;
  ctx.font = N(700, 54);
  ctx.fillText('km', X - 6 + kmW + 16, 1112);

  // Time and pace: one size, just under the distance (their tops clear the comma's tail).
  ctx.fillStyle = c.main;
  let tsize = SHARE_TIME_PX;
  const paceX = 540;
  ctx.font = N(600, tsize);
  // A long time ("1:42:05") must not run into the pace.
  while (tsize > 64 && ctx.measureText(n.time).width > paceX - X - 30) ctx.font = N(600, (tsize -= 4));
  ctx.fillText(n.time, X, 1236);
  ctx.font = N(600, SHARE_TIME_PX);
  ctx.fillText(n.pace, paceX, 1236);
  const pw = ctx.measureText(n.pace).width;
  ctx.fillStyle = c.mute;
  ctx.font = N(600, 38);
  if (n.pace !== '—') ctx.fillText('/km', paceX + pw + 10, 1236);
  ctx.font = F(600, 26);
  spaced('THỜI GIAN', X, 1272, 4);
  spaced('PACE TRUNG BÌNH', paceX, 1272, 4);
  shadow(16);
  ctx.font = F(400, 27);
  ctx.fillText(fitText(ctx, `${input.source}  ·  Always by your side`, W - 2 * X), X, 1322);
  ctx.shadowColor = 'transparent';
  return layout;
}

/** Shortens a text with "…" to fit `max` pixels. */
function fitText(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** The canvas as a PNG file (keeps the transparency). */
export function canvasPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Không tạo được ảnh.'))), 'image/png'));
}

/**
 * The mark of RunCheer images: the Runner's line, a thin companion line beside it with a tick at each km, meeting at
 * the finish dot; a ring at the start. Used by the share image and the award.
 */
export function drawRouteMark(ctx: CanvasRenderingContext2D, layout: ShareRouteLayout, c: { line: string; buddy: string }, scale = 1): void {
  const line = (pts: readonly Pt[], w: number, color: string) => {
    if (pts.length < 2) return;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.lineWidth = w;
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  };
  if (layout.path.length >= 2) {
    line(layout.path, 11 * scale, c.line);
    for (const piece of layout.side) line(piece, 5 * scale, c.buddy);
    for (const t of layout.ticks) {
      ctx.beginPath();
      ctx.moveTo(t.at[0], t.at[1]);
      ctx.lineTo(t.at[0] + t.dir[0] * DEFAULT_SHARE_IMAGE_CONFIG.tickPx, t.at[1] + t.dir[1] * DEFAULT_SHARE_IMAGE_CONFIG.tickPx);
      ctx.lineWidth = 4;
      ctx.strokeStyle = c.buddy;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(layout.start[0], layout.start[1], 15, 0, Math.PI * 2);
    ctx.lineWidth = 6;
    ctx.strokeStyle = c.line;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(layout.finish[0], layout.finish[1], 24, 0, Math.PI * 2);
    ctx.fillStyle = c.buddy;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(layout.finish[0], layout.finish[1], 10, 0, Math.PI * 2);
    ctx.fillStyle = c.line;
    ctx.fill();
  }
}
