'use client';

import { useState } from 'react';
import type { EventDistance, RaceKind, RaceKindInfo } from './api';

/**
 * "Giải chạy" or "Buổi tập có người theo dõi" (owner's decision 14/12/2026): the Runner says it when creating the
 * race. A race has a registered distance and maybe a bib; only a race created the day before and run in full gets
 * the award (in the app).
 */
export const EVENT_DISTANCES: Array<{ key: EventDistance; label: string }> = [
  { key: '5K', label: '5K' },
  { key: '10K', label: '10K' },
  { key: 'HALF', label: '21K' },
  { key: 'FULL', label: '42K' },
  { key: 'OTHER', label: 'Khác' },
];

/** "21K", "15 km". */
export function distanceLabel(info: RaceKindInfo): string | undefined {
  if (!info.eventDistance) return undefined;
  if (info.eventDistance === 'OTHER') return info.eventMeters ? `${(info.eventMeters / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km` : undefined;
  return EVENT_DISTANCES.find((d) => d.key === info.eventDistance)?.label;
}

/** "Giải chạy · 21K · BIB 1234", "Tập", or undefined for an old race not classified yet. */
export function kindLabel(info: RaceKindInfo | undefined): string | undefined {
  if (!info?.kind) return undefined;
  if (info.kind === 'TRAINING') return 'Tập';
  return ['Giải chạy', distanceLabel(info), info.bib ? `BIB ${info.bib}` : undefined].filter(Boolean).join(' · ');
}

export function KindChip({ info }: { info: RaceKindInfo | undefined }) {
  const label = kindLabel(info) ?? 'Tập';
  return <span className={`rk-chip${info?.kind === 'EVENT' ? ' event' : ''}`}>{label}</span>;
}

/** The form state: what is sent as `{ kind, eventDistance, eventMeters, bib }`. */
export interface KindDraft {
  kind?: RaceKind;
  eventDistance?: EventDistance;
  /** "Khác": km as typed. */
  otherKm: string;
  bib: string;
}

export const draftOf = (info: RaceKindInfo): KindDraft => ({
  ...(info.kind ? { kind: info.kind } : {}),
  ...(info.eventDistance ? { eventDistance: info.eventDistance } : {}),
  otherKm: info.eventMeters ? String(info.eventMeters / 1000).replace('.', ',') : '',
  bib: info.bib ?? '',
});

/** The body to send, or the message to show. */
export function kindBody(d: KindDraft): { ok: true; body: Record<string, unknown> } | { ok: false; message: string } {
  if (!d.kind) return { ok: false, message: 'Chọn "Giải chạy" hoặc "Buổi tập có người theo dõi".' };
  if (d.kind === 'TRAINING') return { ok: true, body: { kind: 'TRAINING' } };
  if (!d.eventDistance) return { ok: false, message: 'Chọn cự ly đăng ký của giải.' };
  const body: Record<string, unknown> = { kind: 'EVENT', eventDistance: d.eventDistance };
  if (d.eventDistance === 'OTHER') {
    const km = Number(d.otherKm.replace(',', '.'));
    if (!Number.isFinite(km) || km < 0.1 || km > 300) return { ok: false, message: 'Cự ly đăng ký cần từ 0,1 đến 300 km.' };
    body['eventMeters'] = Math.round(km * 1000);
  }
  if (d.bib.trim()) body['bib'] = d.bib.trim();
  return { ok: true, body };
}

/** Two big choices, then distance and bib for a race. */
export function RaceKindFields({ value, onChange, disabled = false }: { value: KindDraft; onChange: (d: KindDraft) => void; disabled?: boolean }) {
  const set = (patch: Partial<KindDraft>) => onChange({ ...value, ...patch });
  return (
    <fieldset className="rk-fields" disabled={disabled}>
      <legend>Loại</legend>
      <div className="rk-kinds">
        <button type="button" className={value.kind === 'EVENT' ? 'on' : ''} aria-pressed={value.kind === 'EVENT'} onClick={() => set({ kind: 'EVENT' })}>
          <b>Giải chạy</b>
          <small>Giải có BTC, số BIB. Chạy đủ tuyến thì có bằng khen.</small>
        </button>
        <button type="button" className={value.kind === 'TRAINING' ? 'on' : ''} aria-pressed={value.kind === 'TRAINING'} onClick={() => set({ kind: 'TRAINING' })}>
          <b>Buổi tập có người theo dõi</b>
          <small>Người thân vẫn xem và gửi cổ vũ. Không có bằng khen.</small>
        </button>
      </div>
      {value.kind === 'EVENT' ? (
        <>
          <div className="rk-dists" role="group" aria-label="Cự ly đăng ký">
            {EVENT_DISTANCES.map((d) => (
              <button key={d.key} type="button" className={value.eventDistance === d.key ? 'on' : ''} aria-pressed={value.eventDistance === d.key} onClick={() => set({ eventDistance: d.key })}>
                {d.label}
              </button>
            ))}
          </div>
          {value.eventDistance === 'OTHER' ? (
            <div>
              <label htmlFor="rk-km">Cự ly đăng ký (km)</label>
              <input id="rk-km" type="text" inputMode="decimal" value={value.otherKm} onChange={(e) => set({ otherKm: e.target.value })} placeholder="Ví dụ 15" />
            </div>
          ) : null}
          <div>
            <label htmlFor="rk-bib">Số BIB <span className="rn-label-note">· không bắt buộc</span></label>
            <input id="rk-bib" type="text" value={value.bib} maxLength={20} onChange={(e) => set({ bib: e.target.value })} placeholder="Ví dụ 21042" />
          </div>
          <p className="rn-hint">Bằng khen chỉ có cho giải chạy tạo trước giờ chạy ít nhất 24 giờ và chạy đủ tuyến. Bằng khen xem trong app RunCheer.</p>
        </>
      ) : null}
    </fieldset>
  );
}

/** For an old race with no kind: asked once, then fixed (the server allows it even after the run). */
export function KindPrompt({ raceName, onSave }: { raceName: string; onSave: (body: Record<string, unknown>) => Promise<void> }) {
  const [draft, setDraft] = useState<KindDraft>({ otherKm: '', bib: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const save = async () => {
    const b = kindBody(draft);
    if (!b.ok) return setError(b.message);
    setBusy(true);
    setError(undefined);
    try {
      await onSave(b.body);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không lưu được.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rk-prompt rn-form">
      <p>
        <b>"{raceName}" là giải chạy hay buổi tập?</b> Chỉ hỏi một lần, chọn rồi không đổi được.
      </p>
      <RaceKindFields value={draft} onChange={setDraft} disabled={busy} />
      {error ? <p className="rn-err" role="alert">{error}</p> : null}
      <div className="rn-actions">
        <button type="button" className="sp-btn primary" disabled={busy || !draft.kind} onClick={() => void save()}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
      </div>
    </div>
  );
}
