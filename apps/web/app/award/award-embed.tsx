'use client';

import { useEffect, useRef, useState } from 'react';
import { bodyFontFamily, canvasPng, loadShareFonts } from '../share-image-draw';
import { awardValid, drawAward, type AwardImageInput } from './award-draw';
import '../runner/runner.css';

declare global {
  interface Window {
    __RUNCHEER_AWARD__?: AwardImageInput;
  }
}

const tell = (msg: Record<string, unknown>) => window.ReactNativeWebView?.postMessage(JSON.stringify(msg));

const base64Of = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(new Error('Không đọc được ảnh.'));
    reader.readAsDataURL(blob);
  });

export const awardFileName = (d: AwardImageInput) => `runcheer-bang-khen-${new Date(d.startedAt).toISOString().slice(0, 10)}.png`;

/**
 * For the app only: the award drawn from the figures the app worked out (window.__RUNCHEER_AWARD__ or a postMessage
 * `{ award }`, which also redraws it after the Runner hides or moves a signature). "Lưu ảnh" posts the PNG (base64)
 * back to the app, which opens the phone's share sheet. Nothing goes to a server.
 */
export function AwardEmbed() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [input, setInput] = useState<AwardImageInput>();
  const [family, setFamily] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    const f = bodyFontFamily();
    void loadShareFonts(f).then(() => setFamily(f));
    if (awardValid(window.__RUNCHEER_AWARD__)) setInput(window.__RUNCHEER_AWARD__);
    const onMessage = (e: MessageEvent) => {
      try {
        const data = (typeof e.data === 'string' ? JSON.parse(e.data) : e.data) as { award?: unknown };
        if (awardValid(data?.award)) setInput(data.award);
      } catch {
        /* not ours */
      }
    };
    window.addEventListener('message', onMessage);
    document.addEventListener('message', onMessage as EventListener); // Android WebView
    tell({ type: 'ready' });
    return () => {
      window.removeEventListener('message', onMessage);
      document.removeEventListener('message', onMessage as EventListener);
    };
  }, []);

  useEffect(() => {
    if (input && family && canvas.current) {
      drawAward(canvas.current, input, family);
      tell({ type: 'drawn' });
    }
  }, [input, family]);

  const save = async () => {
    if (!canvas.current || !input) return;
    setBusy(true);
    setError(undefined);
    try {
      tell({ type: 'png', name: awardFileName(input), base64: await base64Of(await canvasPng(canvas.current)) });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tạo được ảnh.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="si-embed aw-embed">
      {!input ? <p className="rn-hint">Đang chờ dữ liệu bằng khen…</p> : null}
      <canvas ref={canvas} className="aw-canvas" aria-label={input ? `Bằng khen của ${input.runnerName}: ${input.raceName}` : 'Bằng khen'} hidden={!input} />
      {input ? (
        <>
          <button type="button" className="sp-btn primary si-send" disabled={!family || busy} onClick={() => void save()}>
            {busy ? 'Đang tạo ảnh…' : 'Lưu / chia sẻ ảnh'}
          </button>
          {error ? <p className="rn-err" role="alert">{error}</p> : null}
        </>
      ) : null}
    </main>
  );
}
