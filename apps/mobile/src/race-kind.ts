import type { EventDistance, RaceKind, RaceKindInfo } from './api';

/**
 * "Giải chạy" or "Buổi tập có người theo dõi" (owner's decision 14/12/2026), same wording and rules as the web
 * (apps/web/app/runner/race-kind.tsx). A race has a registered distance and maybe a bib; only a race created a day
 * before its run and run in full gets the award.
 */
export const EVENT_DISTANCES: Array<{ key: EventDistance; label: string }> = [
  { key: '5K', label: '5K' },
  { key: '10K', label: '10K' },
  { key: 'HALF', label: '21K' },
  { key: 'FULL', label: '42K' },
  { key: 'OTHER', label: 'Khác' },
];

/** Proposed (same as the API): a bib of at most this many characters. */
export const BIB_MAX = 20;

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

/** The form state: what is sent as `{ kind, eventDistance, eventMeters, bib }`. */
export interface KindDraft {
  kind?: RaceKind;
  eventDistance?: EventDistance;
  /** "Khác": km as typed. */
  otherKm: string;
  bib: string;
}

export const emptyDraft = (): KindDraft => ({ otherKm: '', bib: '' });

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
    if (!d.otherKm.trim() || !Number.isFinite(km) || km < 0.1 || km > 300) return { ok: false, message: 'Cự ly đăng ký cần từ 0,1 đến 300 km.' };
    body['eventMeters'] = Math.round(km * 1000);
  }
  const bib = d.bib.trim();
  if (bib.length > BIB_MAX) return { ok: false, message: `Số BIB tối đa ${BIB_MAX} ký tự.` };
  if (bib) body['bib'] = bib;
  return { ok: true, body };
}

/** The history's filter: a race ("Giải chạy") or everything else (training, unclassified, free runs). */
export type KindFilter = 'ALL' | 'EVENT' | 'TRAINING';
export const matchesFilter = (filter: KindFilter, race: RaceKindInfo | undefined) => filter === 'ALL' || (filter === 'EVENT') === (race?.kind === 'EVENT');
