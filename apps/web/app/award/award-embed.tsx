'use client';

import { Cormorant_Garamond, Manrope } from 'next/font/google';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { bodyFontFamily, canvasPng } from '../share-image-draw';
import {
  AWARD_H,
  AWARD_MAX_SIGNATURES,
  AWARD_W,
  awardValid,
  cardsOf,
  clampSpot,
  drawAward,
  HANDLE,
  spotsFor,
  styleOf,
  type AwardFonts,
  type AwardImageInput,
  type AwardImages,
  type AwardStyle,
  type Box,
  type Spot,
} from './award-draw';
import { loadWishFonts, WISH_FAMILIES, WISH_WEIGHTS } from './wish-fonts';
import '../runner/runner.css';

// Only this page loads them: the certificate's serif name and its figures (Manrope, upright, since the redesign).
const serif = Cormorant_Garamond({ subsets: ['latin', 'vietnamese'], weight: ['500'], style: ['normal', 'italic'], display: 'swap' });
const numbers = Manrope({ subsets: ['latin', 'vietnamese'], weight: ['500', '600'], display: 'swap' });

declare global {
  interface Window {
    __RUNCHEER_AWARD__?: AwardImageInput;
    __RUNCHEER_AWARD_STYLE__?: AwardStyle;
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

const imageOf = (src: string | undefined) =>
  new Promise<HTMLImageElement | undefined>((resolve) => {
    if (!src) return resolve(undefined);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(undefined);
    img.src = src;
  });

async function loadFonts(f: AwardFonts): Promise<void> {
  const sample = 'Chạy sáng ạ ế ở Nguyễn 0123';
  await Promise.all(
    [
      `400 40px ${f.body}`,
      `600 40px ${f.body}`,
      `500 60px ${f.serif}`,
      `italic 500 40px ${f.serif}`,
      `500 60px ${f.numbers}`,
      `600 60px ${f.numbers}`,
      `700 30px ${f.brand}`,
    ].map((spec) => document.fonts.load(spec, sample).catch(() => [])),
  );
  await loadWishFonts();
  await document.fonts.ready;
}

// The race day in Vietnam (sv-SE writes YYYY-MM-DD).
export const awardFileName = (d: AwardImageInput) => `runcheer-finisher-${new Date(d.startedAt).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })}.png`;

type Drag = { index: number; mode: 'move' | 'size'; startX: number; startY: number; spot: Spot; pointer: number };

/**
 * For the app only: the finisher certificate drawn from the figures the app worked out (window.__RUNCHEER_AWARD__
 * and __RUNCHEER_AWARD_STYLE__, or a postMessage `{ award?, style? }` when the Runner changes something). The Runner
 * drags a signature card to move it and its corner square to resize it; the new places go back to the app
 * (`{ type: 'spots' }`), which keeps them on the phone. "Lưu / chia sẻ ảnh" posts the PNG (base64) back to the app.
 * Nothing goes to a server.
 */
export function AwardEmbed() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [input, setInput] = useState<AwardImageInput>();
  const [style, setStyle] = useState<AwardStyle>(() => styleOf(undefined));
  const [fonts, setFonts] = useState<AwardFonts>();
  const [images, setImages] = useState<AwardImages>({});
  const [selected, setSelected] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [appUi, setAppUi] = useState(false);
  const boxes = useRef<Box[]>([]);
  const drag = useRef<Drag | undefined>(undefined);
  // The latest save, for the app's `{make: 'png'}` (the message listener is set up once).
  const saveRef = useRef<() => Promise<void>>(async () => undefined);

  useEffect(() => {
    setAppUi(new URLSearchParams(window.location.search).get('ui') === 'app');
    const root = getComputedStyle(document.documentElement);
    const body = bodyFontFamily();
    const f: AwardFonts = {
      body,
      serif: serif.style.fontFamily,
      numbers: numbers.style.fontFamily,
      brand: root.getPropertyValue('--font-display').trim() || body,
      wish: {
        DANCING: { family: WISH_FAMILIES.DANCING, weight: WISH_WEIGHTS.DANCING },
        VIBES: { family: WISH_FAMILIES.VIBES, weight: WISH_WEIGHTS.VIBES },
        HAND: { family: WISH_FAMILIES.HAND, weight: WISH_WEIGHTS.HAND },
      },
    };
    void loadFonts(f).then(() => setFonts(f));
    if (awardValid(window.__RUNCHEER_AWARD__)) setInput(window.__RUNCHEER_AWARD__);
    if (window.__RUNCHEER_AWARD_STYLE__) setStyle(styleOf(window.__RUNCHEER_AWARD_STYLE__));
    const onMessage = (e: MessageEvent) => {
      try {
        const data = (typeof e.data === 'string' ? JSON.parse(e.data) : e.data) as { award?: unknown; style?: unknown; make?: unknown };
        if (awardValid(data?.award)) setInput(data.award);
        if (data?.style) setStyle(styleOf(data.style));
        if (data?.make === 'png') void saveRef.current();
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

  // Pictures: decoded once per change, not on every drag.
  useEffect(() => {
    let live = true;
    void Promise.all([imageOf(input?.avatar), imageOf(style.photo)]).then(([avatar, photo]) => {
      if (live) setImages({ ...(avatar ? { avatar } : {}), ...(photo ? { photo } : {}) });
    });
    return () => {
      live = false;
    };
  }, [input?.avatar, style.photo]);

  useEffect(() => {
    if (input && fonts && canvas.current) {
      boxes.current = drawAward(canvas.current, input, style, fonts, images, selected);
      tell({ type: 'drawn' });
    }
  }, [input, fonts, style, images, selected]);

  const count = Math.min(input ? cardsOf(input.signatures).length : 0, AWARD_MAX_SIGNATURES);

  /** Certificate pixels under the finger. */
  const at = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * AWARD_W, y: ((e.clientY - r.top) / r.height) * AWARD_H, scale: AWARD_W / r.width };
  };

  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!input) return;
    const p = at(e);
    // A finger is big next to a card shown a fifth of its size: the handle catches ~22 screen px around it.
    const grab = Math.max(HANDLE, 22 * p.scale);
    const list = boxes.current;
    let hit: { index: number; mode: Drag['mode'] } | undefined;
    if (selected !== undefined && list[selected]) {
      const b = list[selected];
      if (Math.abs(p.x - (b.x + b.w)) <= grab && Math.abs(p.y - (b.y + b.h)) <= grab) hit = { index: selected, mode: 'size' };
    }
    if (!hit) {
      for (let i = list.length - 1; i >= 0; i--) {
        const b = list[i]!;
        if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
          hit = { index: i, mode: 'move' };
          break;
        }
      }
    }
    if (!hit) {
      setSelected(undefined);
      return;
    }
    const spots = spotsFor(count, style.spots);
    drag.current = { ...hit, startX: p.x, startY: p.y, spot: spots[hit.index]!, pointer: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelected(hit.index);
  };

  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    const p = at(e);
    const dx = (p.x - d.startX) / AWARD_W;
    const dy = (p.y - d.startY) / AWARD_H;
    const next = d.mode === 'move' ? { ...d.spot, x: d.spot.x + dx, y: d.spot.y + dy } : { ...d.spot, w: d.spot.w + dx };
    setStyle((s) => {
      const spots: Array<Spot | null> = spotsFor(count, s.spots);
      spots[d.index] = clampSpot(next);
      return { ...s, spots };
    });
  };

  const onUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = undefined;
    tell({ type: 'spots', spots: spotsFor(count, style.spots) });
  };

  const save = async () => {
    if (!canvas.current || !input || !fonts) {
      tell({ type: 'error', message: 'Bằng khen chưa vẽ xong, thử lại sau giây lát.' });
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      // The saved picture has no editing marks.
      drawAward(canvas.current, input, style, fonts, images);
      tell({ type: 'png', name: awardFileName(input), base64: await base64Of(await canvasPng(canvas.current)) });
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Không tạo được ảnh.';
      setError(message);
      tell({ type: 'error', message });
    } finally {
      boxes.current = drawAward(canvas.current, input, style, fonts, images, selected);
      setBusy(false);
    }
  };

  saveRef.current = save;

  return (
    <main className={appUi ? 'si-embed aw-embed aw-app' : 'si-embed aw-embed'}>
      {!input ? <p className="rn-hint">Đang chờ dữ liệu bằng khen…</p> : null}
      <canvas
        ref={canvas}
        className="aw-canvas"
        aria-label={input ? `Finisher certificate của ${input.runnerName}: ${input.raceName}` : 'Finisher certificate'}
        hidden={!input}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      />
      {input && !appUi ? (
        <>
          {count > 0 ? (
            <p className="rn-hint aw-hint">{selected === undefined ? 'Chạm vào một chữ ký để chọn, kéo để đổi chỗ.' : 'Kéo chữ ký để đổi chỗ, kéo ô vuông ở góc để đổi cỡ. Chạm ra ngoài để bỏ chọn.'}</p>
          ) : null}
          <button type="button" className="sp-btn primary si-send" disabled={!fonts || busy} onClick={() => void save()}>
            {busy ? 'Đang tạo ảnh…' : 'Lưu / chia sẻ ảnh'}
          </button>
          {error ? <p className="rn-err" role="alert">{error}</p> : null}
        </>
      ) : null}
    </main>
  );
}
