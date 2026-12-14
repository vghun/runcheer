'use client';

import { useEffect, useState } from 'react';
import { ShareImageEditor } from '../../runner/share-image';
import type { ShareImageInput } from '../../share-image-draw';

declare global {
  interface Window {
    __RUNCHEER_SHARE__?: ShareImageInput;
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

const valid = (v: unknown): v is ShareImageInput =>
  !!v && typeof v === 'object' && Array.isArray((v as ShareImageInput).route) && typeof (v as ShareImageInput).distanceMeters === 'number';

/** For the app: same editor as the web; "Chia sẻ ảnh" posts the PNG (base64) back to the app, which opens the phone's share sheet. */
export function ShareImageEmbed() {
  const [input, setInput] = useState<ShareImageInput>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (valid(window.__RUNCHEER_SHARE__)) setInput(window.__RUNCHEER_SHARE__);
    const onMessage = (e: MessageEvent) => {
      try {
        const data = (typeof e.data === 'string' ? JSON.parse(e.data) : e.data) as { share?: unknown };
        if (valid(data?.share)) setInput(data.share);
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

  if (!input) return <main className="si-embed"><p className="rn-hint">Đang chờ dữ liệu buổi chạy…</p></main>;

  const send = async (png: () => Promise<File>) => {
    setBusy(true);
    setError(undefined);
    try {
      const file = await png();
      tell({ type: 'png', name: file.name, base64: await base64Of(file) });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tạo được ảnh.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="si-embed">
      <ShareImageEditor
        input={input}
        actions={(png, ready) => (
          <>
            <button type="button" className="sp-btn primary si-send" disabled={!ready || busy} onClick={() => void send(png)}>
              {busy ? 'Đang tạo ảnh…' : 'Chia sẻ ảnh'}
            </button>
            {error ? <p className="rn-err" role="alert">{error}</p> : null}
          </>
        )}
      />
    </main>
  );
}
