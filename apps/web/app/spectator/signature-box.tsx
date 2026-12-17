'use client';

import { cleanWishText, DEFAULT_WISH_FONT, SIGNATURE_ASPECT, simplifyStrokes, WISH_FONTS, wishProblem, type Stroke, type StrokePoint, type WishCard, type WishFont } from '@runcheer/geo-core';
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { drawStrokes, drawWishCard, type AwardFonts } from '../award/award-draw';
import { loadWishFonts, WISH_FAMILIES, WISH_WEIGHTS } from '../award/wish-fonts';
import { browserKey } from './cheer-box';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

interface SignatureView {
  canSign: boolean;
  mine?: WishCard & { updatedAt: number };
  limits: { maxStrokes: number; maxPoints: number; maxText?: number };
}

async function call<T>(token: string, init: RequestInit = {}): Promise<{ ok: true; data: T } | { ok: false; message: string }> {
  try {
    const res = await fetch(`${API_URL}/spectator/${encodeURIComponent(token)}/signature`, {
      ...init,
      cache: 'no-store',
      headers: { 'content-type': 'application/json', 'x-cheer-key': browserKey(), ...(init.headers ?? {}) },
    });
    const body = (await res.json().catch(() => ({}))) as T & { message?: string };
    if (!res.ok) return { ok: false, message: body.message ?? 'Không gửi được. Thử lại sau.' };
    return { ok: true, data: body };
  } catch {
    return { ok: false, message: 'Không kết nối được máy chủ. Thử lại sau.' };
  }
}

/** Draws strokes on a canvas sized to its box on screen (sharp on a phone's dense screen). */
function paint(canvas: HTMLCanvasElement, strokes: readonly Stroke[]): void {
  const ratio = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  drawStrokes(ctx, strokes, { x: 0, y: 0, w, h }, '#121314');
}

/** Finger or pen: each touch is a stroke; points in 0..1 of the box. */
function SignaturePad({ strokes, onChange, disabled }: { strokes: Stroke[]; onChange: (s: Stroke[]) => void; disabled: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<Stroke | null>(null);
  const live = useRef<Stroke[]>(strokes);

  useEffect(() => {
    live.current = strokes;
    if (canvas.current) paint(canvas.current, strokes);
  }, [strokes]);

  useEffect(() => {
    const onResize = () => canvas.current && paint(canvas.current, live.current);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const at = (e: ReactPointerEvent<HTMLCanvasElement>): StrokePoint => {
    const r = e.currentTarget.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };

  return (
    <canvas
      ref={canvas}
      className="sg-pad"
      style={{ aspectRatio: `${SIGNATURE_ASPECT} / 1` }}
      aria-label="Khung viết tay: viết lời chúc và ký tên bằng ngón tay hoặc chuột"
      onPointerDown={(e) => {
        if (disabled) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drawing.current = [at(e)];
        live.current = [...live.current, drawing.current];
        paint(e.currentTarget, live.current);
      }}
      onPointerMove={(e) => {
        const s = drawing.current;
        if (!s) return;
        const p = at(e);
        const last = s[s.length - 1]!;
        if (Math.hypot((p[0] - last[0]) * SIGNATURE_ASPECT, p[1] - last[1]) < 0.004) return;
        s.push(p);
        paint(e.currentTarget, live.current);
      }}
      onPointerUp={() => {
        if (!drawing.current) return;
        drawing.current = null;
        onChange([...live.current]);
      }}
      onPointerCancel={() => {
        if (!drawing.current) return;
        drawing.current = null;
        onChange([...live.current]);
      }}
    />
  );
}

const WISH_FONTS_DRAW: NonNullable<AwardFonts['wish']> = {
  DANCING: { family: WISH_FAMILIES.DANCING, weight: WISH_WEIGHTS.DANCING },
  VIBES: { family: WISH_FAMILIES.VIBES, weight: WISH_WEIGHTS.VIBES },
  HAND: { family: WISH_FAMILIES.HAND, weight: WISH_WEIGHTS.HAND },
};

/** The card as it will sit on the award: typed wish on top, signature under it, black ink on paper. */
function CardPreview({ card, label }: { card: WishCard; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => {
    void loadWishFonts().then(() => setFontsReady(true));
  }, []);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const draw = () => {
      const ratio = window.devicePixelRatio || 1;
      const w = c.clientWidth;
      const h = c.clientHeight;
      c.width = Math.round(w * ratio);
      c.height = Math.round(h * ratio);
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, w, h);
      drawWishCard(ctx, card, { x: w * 0.04, y: h * 0.06, w: w * 0.92, h: h * 0.88 }, '#121314', WISH_FONTS_DRAW);
    };
    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [card, fontsReady]);
  return <canvas ref={canvas} className="sg-preview" style={{ aspectRatio: `${SIGNATURE_ASPECT} / 1` }} role="img" aria-label={label} />;
}

/**
 * "Ký tặng bằng khen" (owner's decisions 14/12/2026 and 17/12/2026): on a race's cheer link, supporters type a short
 * wish in a handwriting font, sign by hand, or both. It goes on the award the app issues when the Runner finishes the
 * race. Open until the link expires (24 h after the finish). No name is asked. Hidden when the link is not a race's.
 */
export function SignatureBox({ token, runnerName }: { token: string; runnerName: string }) {
  const [view, setView] = useState<SignatureView | null>(null);
  const [editing, setEditing] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [text, setText] = useState('');
  const [font, setFont] = useState<WishFont>(DEFAULT_WISH_FONT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await call<{ view: SignatureView }>(token);
    if (r.ok) setView(r.data.view);
  }, [token]);
  useEffect(() => void load(), [load]);

  if (!view?.canSign) return null;

  const maxText = view.limits.maxText ?? 80;
  const typed = cleanWishText(text);
  const draft: WishCard = { strokes, ...(typed ? { text: typed, font } : {}) };
  const empty = strokes.length === 0 && !typed;

  const send = async () => {
    const card: WishCard = { ...draft, strokes: simplifyStrokes(strokes) };
    const problem = wishProblem(card, { ...view.limits, maxText });
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    const r = await call<{ signature: WishCard & { updatedAt: number } }>(token, { method: 'PUT', body: JSON.stringify(card) });
    setBusy(false);
    if (!r.ok) return setError(r.message);
    setView({ ...view, mine: r.data.signature });
    setEditing(false);
    setStrokes([]);
    setText('');
    setDone('Đã gửi. Lời chúc sẽ in trên bằng khen khi Runner hoàn thành giải.');
  };

  const remove = async () => {
    if (!confirm('Xoá lời chúc và chữ ký của bạn khỏi bằng khen?')) return;
    setBusy(true);
    const r = await call<{ ok: true }>(token, { method: 'DELETE' });
    setBusy(false);
    if (!r.ok) return setError(r.message);
    const { mine: _mine, ...rest } = view;
    setView(rest);
    setDone('Đã xoá.');
  };

  const edit = () => {
    const mine = view.mine;
    setStrokes(mine?.strokes ?? []);
    setText(mine?.text ?? '');
    setFont(mine?.font ?? DEFAULT_WISH_FONT);
    setEditing(true);
    setDone(null);
  };

  const showForm = editing || !view.mine;
  return (
    <div className="sg-box">
      <h3>Ký tặng bằng khen</h3>
      <p className="sg-lead">
        Gõ một lời chúc, ký tên bằng ngón tay, hoặc cả hai. Khi {runnerName} chạy xong giải, app RunCheer cấp bằng khen có lời chúc của bạn.
      </p>
      {showForm ? (
        <>
          <label className="sg-label" htmlFor="sg-text">Lời chúc</label>
          <input
            id="sg-text"
            className="sp-input sg-text"
            value={text}
            maxLength={maxText}
            placeholder="Ví dụ: Cố lên, về đích nhé!"
            disabled={busy}
            onChange={(e) => setText(e.target.value)}
            style={{ fontFamily: WISH_FAMILIES[font], fontWeight: WISH_WEIGHTS[font] }}
          />
          <div className="sg-text-foot">
            <div className="sg-fonts" role="radiogroup" aria-label="Kiểu chữ">
              {WISH_FONTS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  role="radio"
                  aria-checked={font === f.id}
                  className={font === f.id ? 'sg-font on' : 'sg-font'}
                  disabled={busy}
                  onClick={() => setFont(f.id)}
                  style={{ fontFamily: WISH_FAMILIES[f.id], fontWeight: WISH_WEIGHTS[f.id] }}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <span className="sg-count">{[...text].length}/{maxText}</span>
          </div>

          <label className="sg-label">Chữ ký tay</label>
          <SignaturePad strokes={strokes} onChange={setStrokes} disabled={busy} />
          <div className="sg-actions">
            <button type="button" className="sp-btn ghost" disabled={busy || strokes.length === 0} onClick={() => setStrokes(strokes.slice(0, -1))}>Bỏ nét cuối</button>
            <button type="button" className="sp-btn ghost" disabled={busy || strokes.length === 0} onClick={() => setStrokes([])}>Ký lại</button>
          </div>

          {!empty ? (
            <>
              <p className="sg-label">Trên bằng khen</p>
              <CardPreview card={draft} label="Xem trước lời chúc trên bằng khen" />
            </>
          ) : null}
          <div className="sg-actions">
            <button type="button" className="sp-btn primary" disabled={busy || empty} onClick={() => void send()}>{busy ? 'Đang gửi…' : 'Gửi lời chúc'}</button>
            {view.mine ? <button type="button" className="sp-btn ghost" onClick={() => { setEditing(false); setStrokes([]); setText(''); }}>Huỷ</button> : null}
          </div>
        </>
      ) : (
        <>
          <CardPreview card={view.mine!} label="Lời chúc bạn đã gửi" />
          <div className="sg-actions">
            <button type="button" className="sp-btn ghost" disabled={busy} onClick={edit}>Sửa</button>
            <button type="button" className="sp-btn ghost" disabled={busy} onClick={() => void remove()}>Xoá</button>
          </div>
        </>
      )}
      {error ? <p className="sg-err" role="alert">{error}</p> : null}
      {done ? <p className="sg-ok" role="status">{done}</p> : null}
      <p className="sg-note">Lời chúc lưu cùng giải, không kèm tên hay email. Runner có thể ẩn hoặc xếp lại lời chúc trên bằng khen. Gửi hoặc sửa được tới 24 giờ sau khi Runner về đích.</p>
    </div>
  );
}
