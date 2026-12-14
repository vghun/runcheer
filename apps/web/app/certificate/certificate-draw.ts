import { formatPace, recordTime, shareImageNumbers, shareRouteLayout } from '@runcheer/geo-core';
import { drawRouteMark, shareDate } from '../share-image-draw';
import { certificateHeading, type CertificateData } from './certificate-data';

/**
 * The certificate (owner's decision 14/12/2026, "chữ ký của người cổ vũ"): the Runner's name, the record or the run
 * in large lime figures, the route drawn with RunCheer's "two lines side by side", and the names of the people who
 * cheered written by hand, like signatures. 1080×1350, solid background (unlike the transparent share image).
 * Canvas, not SVG, so Safari on iPhone exports it with the right fonts.
 */
export const CERT_W = 1080;
export const CERT_H = 1350;

const INK = '#141517';
const WHITE = '#ffffff';
const MUTE = 'rgba(255,255,255,.62)';
const FAINT = 'rgba(255,255,255,.14)';
const LIME = '#cdf23f';

const kmText = (m: number) => (m / 1000).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const paceOf = (seconds: number, meters: number) => formatPace({ secondsPerKm: (seconds / meters) * 1000 }).replace(' /km', '');

export function drawCertificate(canvas: HTMLCanvasElement, d: CertificateData, fonts: { body: string; script: string }): void {
  canvas.width = CERT_W;
  canvas.height = CERT_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const F = (weight: number, size: number) => `${weight} ${size}px ${fonts.body}`;
  const S = (size: number) => `600 ${size}px ${fonts.script}`;
  const X = 96;
  const R = CERT_W - X;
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

  // Ground and frame.
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, CERT_W, CERT_H);
  ctx.strokeStyle = FAINT;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(36, 36, CERT_W - 72, CERT_H - 72, 36);
  ctx.stroke();
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // Head.
  ctx.fillStyle = LIME;
  ctx.font = F(700, 28);
  spaced('RUNCHEER', X, 128, 8);
  ctx.fillStyle = MUTE;
  ctx.font = F(600, 22);
  spaced('CHỨNG NHẬN', R, 128, 6, 'right');

  ctx.fillStyle = MUTE;
  ctx.font = F(600, 26);
  spaced(certificateHeading(d.kind, d.effortKey).toLocaleUpperCase('vi'), X, 232, 4);
  ctx.fillStyle = WHITE;
  let nameSize = 92;
  ctx.font = F(700, nameSize);
  while (nameSize > 54 && ctx.measureText(d.runnerName).width > R - X) ctx.font = F(700, (nameSize -= 4));
  ctx.fillText(fit(d.runnerName, R - X), X, 330);
  ctx.fillStyle = MUTE;
  ctx.font = F(400, 32);
  ctx.fillText(fit(`${d.title} · ${shareDate(d.startedAt)}`, R - X), X, 388);

  // The figure: the record's time (or distance), else the run's distance.
  const n = shareImageNumbers(d);
  let big: string;
  let unit: string;
  let row: Array<[string, string]>;
  if (d.kind === 'PR' && d.effortKey && d.effortKey !== 'LONGEST') {
    big = d.effort?.seconds !== undefined ? recordTime(d.effort.seconds) : '—';
    unit = '';
    row = [
      ['PACE', d.effort?.seconds !== undefined ? `${paceOf(d.effort.seconds, d.effort.meters)} /km` : '—'],
      ['TRONG BUỔI CHẠY', `${n.km} km`],
    ];
  } else {
    big = d.kind === 'PR' && d.effort ? kmText(d.effort.meters) : n.km;
    unit = 'km';
    row = [
      ['THỜI GIAN', n.time],
      ['PACE TRUNG BÌNH', n.pace === '—' ? '—' : `${n.pace} /km`],
    ];
  }
  let size = 200;
  ctx.font = F(700, size);
  while (size > 110 && ctx.measureText(big).width > R - X - 140) ctx.font = F(700, (size -= 10));
  ctx.fillStyle = LIME;
  ctx.fillText(big, X - 6, 598);
  if (unit) {
    const w = ctx.measureText(big).width;
    ctx.font = F(700, 60);
    ctx.fillText(unit, X - 6 + w + 14, 598);
  }
  row.forEach(([label, value], i) => {
    const x = X + i * 440;
    ctx.fillStyle = MUTE;
    ctx.font = F(600, 22);
    spaced(label, x, 660, 4);
    ctx.fillStyle = WHITE;
    ctx.font = F(700, 46);
    ctx.fillText(value, x, 714);
  });

  // The route, cut at both ends when the certificate was made.
  const signatures = d.signatures;
  const routeBox = signatures ? { x: 150, y: 760, w: 780, h: 220 } : { x: 150, y: 770, w: 780, h: 400 };
  if (d.path && d.path.points.length >= 2) {
    const layout = shareRouteLayout(d.path.points, { ...(d.path.distances ? { distances: d.path.distances } : {}), trim: false }, { routeBox, sideOffsetPx: 14 });
    drawRouteMark(ctx, layout, { line: WHITE, buddy: LIME }, 0.85);
  }

  // Signatures.
  if (signatures) {
    ctx.strokeStyle = FAINT;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(X, 1012);
    ctx.lineTo(R, 1012);
    ctx.stroke();
    ctx.fillStyle = MUTE;
    ctx.font = F(600, 22);
    spaced('NHỮNG NGƯỜI ĐÃ CỔ VŨ', X, 1056, 4);
    if (signatures.names.length === 0) {
      ctx.font = F(400, 28);
      ctx.fillText(signatures.others > 0 ? `${signatures.others} người đã cổ vũ (không để tên)` : 'Chưa có lời nhắn cổ vũ cho buổi chạy này.', X, 1110);
    } else {
      // As large as fits in three lines.
      let s = 58;
      let lines: string[][] = [];
      const gap = 44;
      for (; s >= 34; s -= 4) {
        ctx.font = S(s);
        lines = [[]];
        let w = 0;
        for (const name of signatures.names) {
          const nw = ctx.measureText(name).width;
          if (w > 0 && w + gap + nw > R - X) {
            lines.push([]);
            w = 0;
          }
          lines[lines.length - 1]!.push(name);
          w += (w > 0 ? gap : 0) + nw;
        }
        if (lines.length <= 3) break;
      }
      ctx.font = S(s);
      lines.slice(0, 3).forEach((names, i) => {
        let x = X;
        const y = 1124 + i * (s + 16);
        names.forEach((name, j) => {
          ctx.fillStyle = WHITE;
          ctx.fillText(fit(name, R - X), x, y);
          x += ctx.measureText(name).width + gap;
          if (j < names.length - 1) {
            ctx.fillStyle = LIME;
            ctx.beginPath();
            ctx.arc(x - gap / 2, y - s * 0.28, 4, 0, Math.PI * 2);
            ctx.fill();
          }
        });
      });
      if (signatures.others > 0) {
        ctx.fillStyle = MUTE;
        ctx.font = F(400, 26);
        ctx.fillText(`và ${signatures.others} người khác`, X, Math.min(1124 + Math.min(lines.length, 3) * (s + 16) + 4, 1238));
      }
    }
  }

  // Foot: where the figures come from.
  ctx.fillStyle = MUTE;
  ctx.font = F(400, 22);
  ctx.fillText(fit(`${d.sourceLabel} · Runner tự cấp, số đọc lại từ dữ liệu buổi chạy`, R - X), X, 1276);
  ctx.fillStyle = LIME;
  ctx.font = F(600, 22);
  spaced('ALWAYS BY YOUR SIDE', R, 1306, 3, 'right');
  ctx.fillStyle = MUTE;
  ctx.font = F(400, 20);
  ctx.fillText(`Cấp ngày ${shareDate(d.issuedAt)}`, X, 1306);
}
