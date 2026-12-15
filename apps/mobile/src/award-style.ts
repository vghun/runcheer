import type { Stroke } from './api';

/**
 * The Runner's own look of a finisher certificate, kept only on this phone (owner's decision 15/12/2026): paper and
 * accent colours, a photo behind it, and where each signature card sits. Same colour choices as the web drawing
 * (apps/web/app/award/award-draw.ts).
 */
export const AWARD_PAPERS = [
  { color: '#FBFBF8', label: 'Trắng ngà' },
  { color: '#F2F5F3', label: 'Xám sương' },
  { color: '#FFFFFF', label: 'Trắng' },
] as const;
export const AWARD_ACCENTS = [
  { color: '#1B4D3E', label: 'Xanh rêu' },
  { color: '#1F3A7A', label: 'Xanh navy' },
  { color: '#7A1F2B', label: 'Đỏ rượu' },
  { color: '#111418', label: 'Đen' },
] as const;
/** Same as the drawing: the certificate shows this many cards. */
export const AWARD_MAX_SIGNATURES = 12;

/** Top-left corner and width of a card, as shares of the certificate's width and height. */
export interface Spot {
  x: number;
  y: number;
  w: number;
}

export interface SavedAwardStyle {
  paper: string;
  accent: string;
  /** File name of the background photo in the app's documents folder. */
  photo?: string;
  /** By signature (see `signatureKey`): a signature drawn again is new and starts at the default place. */
  spots: Record<string, Spot>;
}

export const DEFAULT_AWARD_STYLE: SavedAwardStyle = { paper: AWARD_PAPERS[0].color, accent: AWARD_ACCENTS[0].color, spots: {} };

const isSpot = (v: unknown): v is Spot =>
  !!v && typeof v === 'object' && ['x', 'y', 'w'].every((k) => typeof (v as Record<string, unknown>)[k] === 'number' && Number.isFinite((v as Record<string, number>)[k]));

const oneOf = (list: ReadonlyArray<{ color: string }>, v: unknown, fallback: string) => (typeof v === 'string' && list.some((x) => x.color === v) ? v : fallback);

/** What was stored, made safe (an older or broken value falls back to the defaults). */
export function parseAwardStyle(raw: string | null | undefined): SavedAwardStyle {
  let o: Record<string, unknown> = {};
  try {
    const v: unknown = raw ? JSON.parse(raw) : {};
    if (v && typeof v === 'object') o = v as Record<string, unknown>;
  } catch {
    /* defaults */
  }
  const spots: Record<string, Spot> = {};
  if (o.spots && typeof o.spots === 'object') for (const [k, v] of Object.entries(o.spots)) if (isSpot(v)) spots[k] = { x: v.x, y: v.y, w: v.w };
  return {
    paper: oneOf(AWARD_PAPERS, o.paper, DEFAULT_AWARD_STYLE.paper),
    accent: oneOf(AWARD_ACCENTS, o.accent, DEFAULT_AWARD_STYLE.accent),
    ...(typeof o.photo === 'string' && /^[A-Za-z0-9._-]+$/.test(o.photo) ? { photo: o.photo } : {}),
    spots,
  };
}

/** A short fingerprint of a signature's pen strokes (FNV-1a), stable across opens and orderings. */
export function signatureKey(strokes: readonly Stroke[]): string {
  const text = JSON.stringify(strokes);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${h.toString(36)}-${strokes.length}`;
}

/** The places the drawing gets, in the order the signatures are drawn; null: default place. */
export function spotsInOrder(signatures: ReadonlyArray<readonly Stroke[]>, saved: Record<string, Spot>): Array<Spot | null> {
  return signatures.slice(0, AWARD_MAX_SIGNATURES).map((s) => saved[signatureKey(s)] ?? null);
}

/** The places the page sends back after a drag, kept by signature. */
export function rememberSpots(signatures: ReadonlyArray<readonly Stroke[]>, spots: readonly unknown[], saved: Record<string, Spot>): Record<string, Spot> {
  const next = { ...saved };
  signatures.slice(0, AWARD_MAX_SIGNATURES).forEach((s, i) => {
    const spot = spots[i];
    if (isSpot(spot)) next[signatureKey(s)] = { x: spot.x, y: spot.y, w: spot.w };
  });
  return next;
}
