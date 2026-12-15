'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ShareImageEditor } from '../../runner/share-image';
import type { ShareImageInput, ShareStyle } from '../../share-image-draw';

declare global {
  interface Window {
    __RUNCHEER_SHARE__?: ShareImageInput;
    __RUNCHEER_SHARE_STYLE__?: { style?: unknown; trim?: unknown };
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

const STYLES: readonly ShareStyle[] = ['white', 'black', 'lime'];

type Choice = { style: ShareStyle; trim: boolean };

const choiceOf = (v: unknown, prev: Choice): Choice => {
  if (!v || typeof v !== 'object') return prev;
  const o = v as { style?: unknown; trim?: unknown };
  return {
    style: STYLES.includes(o.style as ShareStyle) ? (o.style as ShareStyle) : prev.style,
    trim: typeof o.trim === 'boolean' ? o.trim : prev.trim,
  };
};

/**
 * For the app. With `?ui=app` (app builds from 15/12/2026) the page is only the preview: the app draws the colour,
 * trim and share buttons itself and sends `{shareStyle}` / `{make: 'png'}`; the page answers `{type:'trimmed'}` and
 * `{type:'png'}`. Without it (older app builds) the page keeps its own buttons.
 * For the app: same editor as the web; "Chia sẻ ảnh" posts the PNG (base64) back to the app, which opens the phone's share sheet. */
export function ShareImageEmbed() {
  const [input, setInput] = useState<ShareImageInput>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [appUi, setAppUi] = useState(false);
  const [choice, setChoice] = useState<Choice>({ style: 'white', trim: true });
  const png = useRef<() => Promise<File>>(undefined);
  const ready = useRef(false);
  const pending = useRef(false);

  const send = useCallback(async (make: () => Promise<File>) => {
    setBusy(true);
    setError(undefined);
    try {
      const file = await make();
      tell({ type: 'png', name: file.name, base64: await base64Of(file) });
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Không tạo được ảnh.';
      setError(message);
      tell({ type: 'error', message });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    setAppUi(new URLSearchParams(window.location.search).get('ui') === 'app');
    if (valid(window.__RUNCHEER_SHARE__)) setInput(window.__RUNCHEER_SHARE__);
    setChoice((c) => choiceOf(window.__RUNCHEER_SHARE_STYLE__, c));
    const onMessage = (e: MessageEvent) => {
      try {
        const data = (typeof e.data === 'string' ? JSON.parse(e.data) : e.data) as { share?: unknown; shareStyle?: unknown; make?: unknown };
        if (valid(data?.share)) setInput(data.share);
        if (data?.shareStyle) setChoice((c) => choiceOf(data.shareStyle, c));
        if (data?.make === 'png') {
          if (ready.current && png.current) void send(png.current);
          else pending.current = true;
        }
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
  }, [send]);

  const onTrimmed = useCallback((trimmed: boolean) => tell({ type: 'trimmed', trimmed }), []);

  if (!input) return <main className="si-embed"><p className="rn-hint">Đang chờ dữ liệu buổi chạy…</p></main>;

  if (appUi) {
    return (
      <main className="si-embed si-app">
        <ShareImageEditor
          input={input}
          controlled={choice}
          onTrimmed={onTrimmed}
          actions={(make, isReady) => {
            png.current = make;
            ready.current = isReady;
            if (isReady && pending.current) {
              pending.current = false;
              queueMicrotask(() => void send(make));
            }
            return busy ? <p className="rn-hint si-busy">Đang tạo ảnh…</p> : null;
          }}
        />
      </main>
    );
  }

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
