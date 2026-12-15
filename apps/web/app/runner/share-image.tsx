'use client';

import { Manrope } from 'next/font/google';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { bodyFontFamily, canvasPng, drawShareImage, loadShareFonts, SHARE_STYLES, type ShareImageInput, type ShareStyle } from '../share-image-draw';
import type { RunResult, RunView } from './history-page';
import { Sheet } from './plan-ui';
import './runner.css';

/** What the image is made of, from the same figures as the result page (geo-core). Nothing leaves the device. */
export function shareInputOf(result: RunResult, view: RunView, title: string): ShareImageInput | undefined {
  const fileRoute = view.file && result.route && result.route.points.length >= 2 ? result.route.points : undefined;
  const route = fileRoute ?? view.map?.done ?? [];
  if (route.length < 2 && view.distanceMeters <= 0) return undefined;
  const distances = fileRoute && result.import?.routeDistances.length === fileRoute.length ? result.import.routeDistances : undefined;
  return {
    title,
    startedAt: result.session.startedAt,
    distanceMeters: view.distanceMeters,
    ...(view.durationSeconds !== undefined ? { durationSeconds: view.durationSeconds } : {}),
    ...(view.averagePaceSecondsPerKm !== undefined ? { averagePaceSecondsPerKm: view.averagePaceSecondsPerKm } : {}),
    source: view.file ? (view.sourceLabel ?? 'Từ file') : 'ESTIMATED · đo dọc tuyến từ app',
    route,
    ...(distances ? { routeDistances: distances } : {}),
  };
}

/** Figures on the image (redesign 15/12/2026): Manrope, upright, 600/700. Only loaded where the image is drawn. */
const manrope = Manrope({ subsets: ['latin', 'vietnamese'], weight: ['600', '700'], display: 'swap' });

const fileName = (startedAt: number) => `runcheer-${new Date(startedAt).toISOString().slice(0, 10)}.png`;

/** "Ảnh chia sẻ": a transparent image of this run to lay over a photo (owner's design, 14/12/2026). */
export function ShareImageButton({ input }: { input: ShareImageInput }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="sp-btn" onClick={() => setOpen(true)}>Ảnh chia sẻ</button>
      {/* Portal: the result page's sections animate with a transform, which would trap a fixed overlay inside them. */}
      {open ? createPortal(<ShareImageSheet input={input} onClose={() => setOpen(false)} />, document.body) : null}
    </>
  );
}

/**
 * Preview on a checkerboard, colour and trim choice; `actions` gets the PNG maker (web: download/share, app: hand to
 * the phone). With `controlled` the colour and trim come from outside (the app draws its own buttons) and only the
 * preview shows; `onTrimmed` tells whether the ends could be cut.
 */
export function ShareImageEditor({
  input,
  actions,
  controlled,
  onTrimmed,
}: {
  input: ShareImageInput;
  actions: (png: () => Promise<File>, ready: boolean) => ReactNode;
  controlled?: { style: ShareStyle; trim: boolean };
  onTrimmed?: (trimmed: boolean) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ownStyle, setStyle] = useState<ShareStyle>('white');
  const [ownTrim, setTrim] = useState(true);
  const style = controlled?.style ?? ownStyle;
  const trim = controlled?.trim ?? ownTrim;
  const [family, setFamily] = useState<string>();
  const [trimmed, setTrimmed] = useState(true);

  useEffect(() => {
    const f = bodyFontFamily();
    void loadShareFonts(f, manrope.style.fontFamily).then(() => setFamily(f));
  }, []);

  useEffect(() => {
    if (!family || !canvas.current) return;
    const cut = drawShareImage(canvas.current, input, style, trim, family, manrope.style.fontFamily).trimmed;
    setTrimmed(cut);
    onTrimmed?.(cut);
  }, [family, input, style, trim, onTrimmed]);

  const png = async () => {
    if (!canvas.current || !family) throw new Error('Ảnh chưa sẵn sàng.');
    return new File([await canvasPng(canvas.current)], fileName(input.startedAt), { type: 'image/png' });
  };

  return (
    <div className="si-wrap">
      <div className="si-preview">
        <canvas ref={canvas} className="si-canvas" aria-label={`Ảnh chia sẻ: ${input.title}`} />
        {!family ? <p className="rn-hint si-wait">Đang chuẩn bị ảnh…</p> : null}
      </div>
      {controlled ? actions(png, !!family) : <>
      <p className="rn-hint">Nền trong suốt (ô caro là phần trong suốt): dán lên ảnh chụp của bạn trong Instagram, Zalo… Ảnh tạo ngay trên máy, không gửi lên máy chủ.</p>
      <div className="si-styles" role="radiogroup" aria-label="Màu">
        {(Object.keys(SHARE_STYLES) as ShareStyle[]).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={style === k} className={style === k ? 'on' : ''} onClick={() => setStyle(k)}>
            <span className={`si-dot si-${k}`} aria-hidden />
            {SHARE_STYLES[k].label}
          </button>
        ))}
      </div>
      <label className="si-trim">
        <input type="checkbox" checked={trim} onChange={(e) => setTrim(e.target.checked)} />
        Cắt 300 m hai đầu đường chạy (không lộ chỗ ở)
      </label>
      {trim && !trimmed ? <p className="rn-hint">Đường chạy ngắn hơn 600 m nên vẫn vẽ đủ.</p> : null}
      {actions(png, !!family)}
      </>}
    </div>
  );
}

function ShareImageSheet({ input, onClose }: { input: ShareImageInput; onClose: () => void }) {
  const [note, setNote] = useState<string>();
  const [busy, setBusy] = useState(false);

  const download = async (png: () => Promise<File>) => {
    setBusy(true);
    setNote(undefined);
    try {
      const file = await png();
      const url = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setNote('Đã tải ảnh PNG nền trong suốt.');
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Không tải được ảnh.');
    } finally {
      setBusy(false);
    }
  };
  const share = async (png: () => Promise<File>) => {
    setBusy(true);
    setNote(undefined);
    try {
      const file = await png();
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: input.title });
      else await download(png);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setNote(e instanceof Error ? e.message : 'Không chia sẻ được.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title="Ảnh chia sẻ" onClose={onClose}>
      <ShareImageEditor
        input={input}
        actions={(png, ready) => (
          <>
            <div className="rn-actions">
              <button type="button" className="sp-btn primary" disabled={!ready || busy} onClick={() => void share(png)}>Chia sẻ</button>
              <button type="button" className="sp-btn" disabled={!ready || busy} onClick={() => void download(png)}>Tải ảnh PNG</button>
            </div>
            {note ? <p className="rn-ok" role="status">{note}</p> : null}
          </>
        )}
      />
    </Sheet>
  );
}
