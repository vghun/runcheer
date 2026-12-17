import type { Stroke, WishCard } from './api';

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
  { color: '#C9487A', label: 'Hồng' },
] as const;
/** Same as the drawing: the certificate shows this many cards (3 × 2, proposed). */
export const AWARD_MAX_SIGNATURES = 6;
/**
 * The sheet the saved places belong to. Places saved on the old 16:9 sheet (before 15/12/2026) do not fit the
 * upright 4:5 one, so they are dropped and the signatures start at the default places again.
 */
export const AWARD_LAYOUT = '4:5';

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
  /** Which sheet `spots` were placed on. */
  layout: typeof AWARD_LAYOUT;
}

export const DEFAULT_AWARD_STYLE: SavedAwardStyle = { paper: AWARD_PAPERS[0].color, accent: AWARD_ACCENTS[0].color, spots: {}, layout: AWARD_LAYOUT };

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
  if (o.layout === AWARD_LAYOUT && o.spots && typeof o.spots === 'object') for (const [k, v] of Object.entries(o.spots)) if (isSpot(v)) spots[k] = { x: v.x, y: v.y, w: v.w };
  return {
    paper: oneOf(AWARD_PAPERS, o.paper, DEFAULT_AWARD_STYLE.paper),
    accent: oneOf(AWARD_ACCENTS, o.accent, DEFAULT_AWARD_STYLE.accent),
    ...(typeof o.photo === 'string' && /^[A-Za-z0-9._-]+$/.test(o.photo) ? { photo: o.photo } : {}),
    spots,
    layout: AWARD_LAYOUT,
  };
}

type Card = WishCard | readonly Stroke[];
const strokesOf = (c: Card): readonly Stroke[] => (Array.isArray(c) ? c : (c as WishCard).strokes);

/**
 * A short fingerprint of a card (FNV-1a), stable across opens and orderings. A drawing alone keeps the fingerprint
 * it had before typed wishes (17/12/2026), so places saved then still apply.
 */
export function signatureKey(card: Card): string {
  const strokes = strokesOf(card);
  const typed = Array.isArray(card) ? undefined : (card as WishCard).text;
  const text = JSON.stringify(strokes) + (typed ? `|${typed}|${(card as WishCard).font ?? ''}` : '');
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${h.toString(36)}-${strokes.length}`;
}

/** The places the drawing gets, in the order the signatures are drawn; null: default place. */
export function spotsInOrder(signatures: ReadonlyArray<Card>, saved: Record<string, Spot>): Array<Spot | null> {
  return signatures.slice(0, AWARD_MAX_SIGNATURES).map((s) => saved[signatureKey(s)] ?? null);
}

/** The places the page sends back after a drag, kept by signature. */
export function rememberSpots(signatures: ReadonlyArray<Card>, spots: readonly unknown[], saved: Record<string, Spot>): Record<string, Spot> {
  const next = { ...saved };
  signatures.slice(0, AWARD_MAX_SIGNATURES).forEach((s, i) => {
    const spot = spots[i];
    if (isSpot(spot)) next[signatureKey(s)] = { x: spot.x, y: spot.y, w: spot.w };
  });
  return next;
}
