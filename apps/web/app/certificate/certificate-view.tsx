'use client';

import { useEffect, useRef, useState } from 'react';
import { bodyFontFamily, canvasPng, loadShareFonts } from '../share-image-draw';
import type { CertificateData } from './certificate-data';
import { drawCertificate } from './certificate-draw';
import { signatureFont } from './certificate-font';
import './certificate.css';

export const certificateFileName = (d: CertificateData) => `runcheer-chung-nhan-${new Date(d.startedAt).toISOString().slice(0, 10)}.png`;

/** The certificate drawn on a canvas once its fonts are in; `onReady` gets the PNG maker. */
export function CertificateCanvas({ data, onReady }: { data: CertificateData; onReady?: (png: () => Promise<File>) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fonts, setFonts] = useState<{ body: string; script: string }>();

  useEffect(() => {
    const body = bodyFontFamily();
    const script = signatureFont.style.fontFamily;
    const sample = data.signatures?.names.join(' ') || 'Mẹ Lan Anh';
    void Promise.all([loadShareFonts(body), document.fonts.load(`600 48px ${script}`, sample).catch(() => [])]).then(() => setFonts({ body, script }));
  }, [data]);

  useEffect(() => {
    if (!fonts || !canvas.current) return;
    drawCertificate(canvas.current, data, fonts);
    const el = canvas.current;
    onReady?.(async () => new File([await canvasPng(el)], certificateFileName(data), { type: 'image/png' }));
  }, [fonts, data, onReady]);

  return (
    <div className={`ct-frame ${signatureFont.className}`}>
      <canvas ref={canvas} className="ct-canvas" aria-label={`Chứng nhận của ${data.runnerName}: ${data.title}`} />
      {!fonts ? <p className="ct-wait">Đang vẽ chứng nhận…</p> : null}
    </div>
  );
}

/** Download the PNG, or hand it to the phone's share sheet when the browser can share files (iPhone). */
export async function sharePng(file: File, title: string): Promise<'shared' | 'downloaded'> {
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    await navigator.share({ files: [file], title });
    return 'shared';
  }
  downloadFile(file);
  return 'downloaded';
}

export function downloadFile(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
