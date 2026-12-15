'use client';

import { SIGNATURE_ASPECT, simplifyStrokes, strokesProblem, type Stroke, type StrokePoint } from '@runcheer/geo-core';
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { drawStrokes } from '../award/award-draw';
import { browserKey } from './cheer-box';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

interface SignatureView {
  canSign: boolean;
  mine?: { strokes: Stroke[]; updatedAt: number };
  limits: { maxStrokes: number; maxPoints: number };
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

/** A signature already sent, drawn read-only. */
function SignaturePreview({ strokes }: { strokes: Stroke[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) paint(canvas.current, strokes);
  }, [strokes]);
  return <canvas ref={canvas} className="sg-pad sg-done" style={{ aspectRatio: `${SIGNATURE_ASPECT} / 1` }} aria-label="Chữ ký bạn đã gửi" />;
}

/**
 * "Ký tặng bằng khen" (owner's decision 14/12/2026): on a race's cheer link, supporters write a wish and sign by hand.
 * It goes on the award the app issues when the Runner finishes the race. Open until the link expires (24 h after
 * the finish). No name is asked: the handwriting is the signature. Hidden when the link is not a race's.
 */
export function SignatureBox({ token, runnerName }: { token: string; runnerName: string }) {
  const [view, setView] = useState<SignatureView | null>(null);
  const [editing, setEditing] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await call<{ view: SignatureView }>(token);
    if (r.ok) setView(r.data.view);
  }, [token]);
  useEffect(() => void load(), [load]);

  if (!view?.canSign) return null;

  const send = async () => {
    const clean = simplifyStrokes(strokes);
    const problem = strokesProblem(clean, view.limits);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    const r = await call<{ signature: { strokes: Stroke[]; updatedAt: number } }>(token, { method: 'PUT', body: JSON.stringify({ strokes: clean }) });
    setBusy(false);
    if (!r.ok) return setError(r.message);
    setView({ ...view, mine: r.data.signature });
    setEditing(false);
    setStrokes([]);
    setDone('Đã gửi. Chữ ký sẽ in trên bằng khen khi Runner hoàn thành giải.');
  };

  const remove = async () => {
    if (!confirm('Xoá chữ ký của bạn khỏi bằng khen?')) return;
    setBusy(true);
    const r = await call<{ ok: true }>(token, { method: 'DELETE' });
    setBusy(false);
    if (!r.ok) return setError(r.message);
    const { mine: _mine, ...rest } = view;
    setView(rest);
    setDone('Đã xoá chữ ký.');
  };

  const showPad = editing || !view.mine;
  return (
    <div className="sg-box">
      <h3>Ký tặng bằng khen</h3>
      <p className="sg-lead">
        Viết một lời chúc và ký tên bằng ngón tay. Khi {runnerName} chạy xong giải, app RunCheer cấp bằng khen có chữ viết tay của bạn.
      </p>
      {showPad ? (
        <>
          <SignaturePad strokes={strokes} onChange={setStrokes} disabled={busy} />
          <div className="sg-actions">
            <button type="button" className="sp-btn ghost" disabled={busy || strokes.length === 0} onClick={() => setStrokes(strokes.slice(0, -1))}>Bỏ nét cuối</button>
            <button type="button" className="sp-btn ghost" disabled={busy || strokes.length === 0} onClick={() => setStrokes([])}>Vẽ lại</button>
            <button type="button" className="sp-btn primary" disabled={busy || strokes.length === 0} onClick={() => void send()}>{busy ? 'Đang gửi…' : 'Gửi chữ ký'}</button>
            {view.mine ? <button type="button" className="sp-btn ghost" onClick={() => { setEditing(false); setStrokes([]); }}>Huỷ</button> : null}
          </div>
        </>
      ) : (
        <>
          <SignaturePreview strokes={view.mine!.strokes} />
          <div className="sg-actions">
            <button type="button" className="sp-btn ghost" disabled={busy} onClick={() => { setEditing(true); setDone(null); }}>Vẽ lại</button>
            <button type="button" className="sp-btn ghost" disabled={busy} onClick={() => void remove()}>Xoá</button>
          </div>
        </>
      )}
      {error ? <p className="sg-err" role="alert">{error}</p> : null}
      {done ? <p className="sg-ok" role="status">{done}</p> : null}
      <p className="sg-note">Chữ ký lưu cùng giải, không kèm tên hay email. Runner có thể ẩn hoặc xếp lại chữ ký trên bằng khen. Ký hoặc vẽ lại được tới 24 giờ sau khi Runner về đích.</p>
    </div>
  );
}
