'use client';

import { describeTrigger, reviewReason, type MessageTrigger, type SpectatorView } from '@runcheer/geo-core';
import { useCallback, useEffect, useState } from 'react';
import { blobToBase64, VoiceRecorder, type Recording } from './voice-recorder';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const NAME_KEY = 'runcheer.spectatorName';
/** Random key of this browser: lets it edit or delete its own messages without signing in. Only its hash is stored. */
const CHEER_KEY = 'runcheer.cheerKey';

interface MyMessage {
  id: string;
  kind: 'SCHEDULED' | 'INSTANT';
  text: string;
  authorName?: string;
  trigger?: MessageTrigger;
  audio?: { durationMs: number; url?: string };
  createdAt: number;
  editable: boolean;
}
interface CheerView {
  canSchedule: boolean;
  canSendNow: boolean;
  mine: MyMessage[];
  limits: { maxTextLength: number; maxAuthorNameLength: number; maxScheduledPerBrowser: number; instantIntervalMs: number; maxVoiceMs: number };
  scheduledLeft: number;
}

type When = 'KM' | 'CHECKPOINT' | 'ELAPSED';

export function browserKey(): string {
  let key = window.localStorage.getItem(CHEER_KEY);
  if (!key || !/^[A-Za-z0-9_-]{32,128}$/.test(key)) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    key = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    window.localStorage.setItem(CHEER_KEY, key);
  }
  return key;
}

async function call<T>(token: string, path: string, init: RequestInit = {}): Promise<{ ok: true; data: T } | { ok: false; message: string }> {
  try {
    const res = await fetch(`${API_URL}/spectator/${encodeURIComponent(token)}/messages${path}`, {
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

const time = (ms: number) => new Date(ms).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

/**
 * FR-064 / FR-066 for spectators: messages tied to a km, a checkpoint or a running time before the race, and
 * instant messages while the Runner is running. Text only: the phone shows them, it does not read them aloud.
 */
export function CheerBox({ token, view }: { token: string; view: SpectatorView }) {
  const [state, setState] = useState<CheerView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [when, setWhen] = useState<When>('KM');
  const [km, setKm] = useState('');
  const [checkpointId, setCheckpointId] = useState('');
  const [hours, setHours] = useState('0');
  const [minutes, setMinutes] = useState('30');
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [voice, setVoice] = useState<Recording | null>(null);

  const totalMeters = view.stats.totalDistanceMeters;
  const checkpoints = view.checkpoints
    .map((c) => c.checkpoint)
    .filter((c) => c.type !== 'START');

  const load = useCallback(async () => {
    const r = await call<{ view: CheerView }>(token, '');
    if (r.ok) {
      setState(r.data.view);
      setLoadError(null);
    } else setLoadError(r.message);
  }, [token]);

  useEffect(() => {
    setName(window.localStorage.getItem(NAME_KEY) ?? '');
  }, []);
  // Ask again when the run starts or ends: what can be sent changes then.
  useEffect(() => {
    void load();
  }, [load, view.status]);

  function trigger(): MessageTrigger | string {
    if (when === 'KM') {
      const v = Number(km.replace(',', '.'));
      if (!Number.isFinite(v) || v <= 0) return 'Nhập số km lớn hơn 0.';
      const t: MessageTrigger = { kind: 'KM', meters: Math.round(v * 1000) };
      if (reviewReason(t, totalMeters, checkpoints)) return `Tuyến chỉ dài ${(totalMeters / 1000).toFixed(1).replace('.', ',')} km.`;
      return t;
    }
    if (when === 'CHECKPOINT') return checkpointId ? { kind: 'CHECKPOINT', checkpointId } : 'Chọn một checkpoint.';
    const ms = (Number(hours) * 60 + Number(minutes)) * 60_000;
    if (!Number.isFinite(ms) || ms < 60_000) return 'Chọn thời gian chạy từ 1 phút trở lên.';
    return { kind: 'ELAPSED', ms };
  }

  function rememberName(): string | undefined {
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, state?.limits.maxAuthorNameLength ?? 40);
    if (clean) window.localStorage.setItem(NAME_KEY, clean);
    return clean || undefined;
  }

  async function send(scheduled: boolean) {
    setError(null);
    setDone(null);
    const body: Record<string, unknown> = { text: text.trim() };
    const author = rememberName();
    body['authorName'] = author ?? '';
    if (scheduled) {
      const t = trigger();
      if (typeof t === 'string') return setError(t);
      body['trigger'] = t;
    }
    if (voice && !editing) body['audio'] = { wav: await blobToBase64(voice.blob) };
    if (!body['text'] && !body['audio']) return setError('Viết lời nhắn hoặc ghi âm trước đã.');
    setBusy(true);
    const r = editing
      ? await call(token, `/${encodeURIComponent(editing)}`, { method: 'PATCH', body: JSON.stringify(body) })
      : await call(token, '', { method: 'POST', body: JSON.stringify(body) });
    setBusy(false);
    if (!r.ok) return setError(r.message);
    setText('');
    setVoice(null);
    setEditing(null);
    setDone(scheduled ? (editing ? 'Đã lưu thay đổi.' : 'Đã gửi. Lời nhắn sẽ hiện trên điện thoại Runner khi tới mốc.') : 'Đã gửi tới Runner.');
    await load();
  }

  function startEdit(m: MyMessage) {
    setEditing(m.id);
    setText(m.text);
    setDone(null);
    setError(null);
    if (m.trigger?.kind === 'KM') {
      setWhen('KM');
      setKm(String(m.trigger.meters / 1000).replace('.', ','));
    } else if (m.trigger?.kind === 'CHECKPOINT') {
      setWhen('CHECKPOINT');
      setCheckpointId(m.trigger.checkpointId);
    } else if (m.trigger?.kind === 'ELAPSED') {
      setWhen('ELAPSED');
      const total = Math.round(m.trigger.ms / 60_000);
      setHours(String(Math.floor(total / 60)));
      setMinutes(String(total % 60));
    }
  }

  async function remove(m: MyMessage) {
    if (!window.confirm('Xoá lời nhắn này?')) return;
    const r = await call(token, `/${encodeURIComponent(m.id)}`, { method: 'DELETE' });
    if (!r.ok) return setError(r.message);
    if (editing === m.id) {
      setEditing(null);
      setText('');
    }
    await load();
  }

  if (!state) {
    return (
      <div className="sp-cheer">
        <div>
          <span className="eyebrow">Gửi tới Runner</span>
          <h2 className="sp-h2" style={{ marginTop: 10 }}>Lời nhắn</h2>
          <p>{loadError ?? 'Đang tải…'}</p>
        </div>
      </div>
    );
  }

  const max = state.limits.maxTextLength;
  const open = state.canSchedule || state.canSendNow;
  const full = state.canSchedule && state.scheduledLeft <= 0 && !editing;

  return (
    <div className="sp-cheer sp-cheer-msg">
      <div>
        <span className="eyebrow">Gửi tới Runner</span>
        <h2 className="sp-h2" style={{ marginTop: 10 }}>Lời nhắn</h2>
        {state.canSchedule ? (
          <p>
            Hẹn lời nhắn tại một km, một checkpoint hoặc sau một khoảng thời gian chạy. Điện thoại Runner tải sẵn trước giờ chạy và hiện lời nhắn khi tới mốc, kể cả khi mất mạng.
            Sửa hoặc xoá được tới lúc Runner xuất phát. Còn gửi được {state.scheduledLeft}/{state.limits.maxScheduledPerBrowser} lời nhắn.
          </p>
        ) : state.canSendNow ? (
          <p>Runner đang chạy: lời nhắn tới điện thoại trong khoảng 10 giây khi Runner có mạng. Mỗi {Math.round(state.limits.instantIntervalMs / 1000)} giây gửi được một lời nhắn.</p>
        ) : (
          <p>Buổi chạy đã kết thúc, không gửi thêm lời nhắn được.</p>
        )}
        <p>Chữ hiện trên màn hình và thông báo của điện thoại Runner (không đọc thành tiếng); ghi âm được phát thành tiếng. Runner có thể ẩn lời nhắn.</p>
      </div>

      {open ? (
        <form
          className="sp-form sp-msg-form"
          onSubmit={(e) => {
            e.preventDefault();
            void send(state.canSchedule);
          }}
        >
          <label htmlFor="sp-name">Tên của bạn (không bắt buộc)</label>
          <input id="sp-name" value={name} maxLength={state.limits.maxAuthorNameLength} placeholder="Ví dụ: Mẹ, Lan" onChange={(e) => setName(e.target.value)} />

          <label htmlFor="sp-text">Lời nhắn</label>
          <textarea id="sp-text" className="sp-input sp-textarea" value={text} maxLength={max} rows={3} placeholder="Cố lên, sắp tới rồi!" onChange={(e) => setText(e.target.value)} />
          <span className="sp-count">
            {text.length}/{max}
          </span>
          {!editing && (
            <>
              <label>Giọng nói (không bắt buộc)</label>
              <VoiceRecorder maxMs={state.limits.maxVoiceMs} value={voice} onChange={setVoice} />
            </>
          )}

          {state.canSchedule && (
            <>
              <label>Hiện khi</label>
              <div className="sp-seg" role="radiogroup" aria-label="Hiện khi">
                {(
                  [
                    ['KM', 'Tới km'],
                    ['CHECKPOINT', 'Tới checkpoint'],
                    ['ELAPSED', 'Sau thời gian chạy'],
                  ] as const
                ).map(([k, label]) => (
                  <button key={k} type="button" role="radio" aria-checked={when === k} className={when === k ? 'on' : ''} onClick={() => setWhen(k)} disabled={k === 'CHECKPOINT' && checkpoints.length === 0}>
                    {label}
                  </button>
                ))}
              </div>
              {when === 'KM' && (
                <div className="sp-inline">
                  <input aria-label="Số km" inputMode="decimal" value={km} placeholder="Ví dụ: 7 hoặc 10,5" onChange={(e) => setKm(e.target.value)} />
                  <span className="sp-unit">km / {(totalMeters / 1000).toFixed(1).replace('.', ',')} km</span>
                </div>
              )}
              {when === 'CHECKPOINT' && (
                <select aria-label="Checkpoint" className="sp-input" value={checkpointId} onChange={(e) => setCheckpointId(e.target.value)}>
                  <option value="">Chọn checkpoint</option>
                  {checkpoints.map((c) => (
                    <option key={c.id} value={c.id}>
                      {describeTrigger({ kind: 'CHECKPOINT', checkpointId: c.id }, checkpoints).replace(/^Tại /, '')}
                    </option>
                  ))}
                </select>
              )}
              {when === 'ELAPSED' && (
                <div className="sp-inline">
                  <select aria-label="Giờ" className="sp-input" value={hours} onChange={(e) => setHours(e.target.value)}>
                    {Array.from({ length: 13 }, (_, h) => (
                      <option key={h} value={h}>
                        {h} giờ
                      </option>
                    ))}
                  </select>
                  <select aria-label="Phút" className="sp-input" value={minutes} onChange={(e) => setMinutes(e.target.value)}>
                    {Array.from({ length: 12 }, (_, i) => i * 5).map((m) => (
                      <option key={m} value={m}>
                        {m} phút
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}

          {error && <p className="sp-err">{error}</p>}
          {done && <p className="sp-saved">{done}</p>}
          <div className="sp-inline">
            <button className="sp-btn primary" type="submit" disabled={busy || (!text.trim() && !voice) || full}>
              {busy ? 'Đang gửi…' : editing ? 'Lưu thay đổi' : state.canSchedule ? 'Hẹn lời nhắn' : 'Gửi ngay'}
            </button>
            {editing && (
              <button
                className="sp-btn ghost"
                type="button"
                onClick={() => {
                  setEditing(null);
                  setText('');
                }}
              >
                Huỷ sửa
              </button>
            )}
          </div>
          {full && <p className="sp-err">Trình duyệt này đã gửi đủ {state.limits.maxScheduledPerBrowser} lời nhắn hẹn trước cho race này.</p>}
        </form>
      ) : null}

      {state.mine.length > 0 && (
        <div className="sp-mine">
          <h3>Lời nhắn của bạn</h3>
          <ul>
            {state.mine.map((m) => (
              <li key={m.id} className={editing === m.id ? 'editing' : ''}>
                {m.text ? <p className="sp-mine-text">{m.text}</p> : null}
                {m.audio ? (
                  m.audio.url ? (
                    <audio className="sp-mine-audio" controls preload="none" src={m.audio.url} aria-label={`Ghi âm ${Math.round(m.audio.durationMs / 1000)} giây`} />
                  ) : (
                    <p className="sp-mine-text">Ghi âm {Math.round(m.audio.durationMs / 1000)} giây</p>
                  )
                ) : null}
                <small>
                  {m.trigger ? describeTrigger(m.trigger, checkpoints) : `Gửi lúc ${time(m.createdAt)}`}
                  {m.authorName ? ` · ${m.authorName}` : ''}
                  {m.trigger && !m.editable ? ' · đã khoá' : ''}
                </small>
                {m.editable && (
                  <div className="sp-mine-act">
                    <button type="button" className="sp-link" onClick={() => startEdit(m)}>
                      Sửa
                    </button>
                    <button type="button" className="sp-link bad" onClick={() => void remove(m)}>
                      Xoá
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
