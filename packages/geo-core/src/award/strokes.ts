/**
 * A handwritten wish + signature drawn by a supporter in the cheer link, printed on the Runner's award.
 * Kept as pen strokes (vectors), not as a picture: small, sharp at any size, recoloured on the award.
 *
 * Coordinates are 0..1 inside a box of fixed shape (`SIGNATURE_ASPECT` wide for 1 high): x across, y down.
 */
export type StrokePoint = [x: number, y: number];
export type Stroke = StrokePoint[];

/** Width / height of the signing box, same on the cheer page and on the award. */
export const SIGNATURE_ASPECT = 2;

export interface StrokeLimits {
  /** Proposed. */
  maxStrokes: number;
  /** Proposed. */
  maxPoints: number;
  /** Simplification tolerance, in box heights. */
  tolerance: number;
}

export const DEFAULT_STROKE_LIMITS: StrokeLimits = { maxStrokes: 40, maxPoints: 3000, tolerance: 0.002 };

const round = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;

/** Ramer–Douglas–Peucker on one stroke, in the box's own proportions (x scaled by the aspect). */
function simplifyOne(points: readonly StrokePoint[], tolerance: number): Stroke {
  if (points.length <= 2) return points.map(([x, y]) => [round(x), round(y)] as StrokePoint);
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    const [ax, ay] = points[i]!;
    const [bx, by] = points[j]!;
    const dx = (bx - ax) * SIGNATURE_ASPECT;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    let worst = -1;
    let at = -1;
    for (let k = i + 1; k < j; k++) {
      const [px, py] = points[k]!;
      const qx = (px - ax) * SIGNATURE_ASPECT;
      const qy = py - ay;
      const d = len === 0 ? Math.hypot(qx, qy) : Math.abs(qx * dy - qy * dx) / len;
      if (d > worst) {
        worst = d;
        at = k;
      }
    }
    if (at >= 0 && worst > tolerance) {
      keep[at] = 1;
      stack.push([i, at], [at, j]);
    }
  }
  const out: Stroke = [];
  points.forEach(([x, y], k) => {
    if (keep[k]) out.push([round(x), round(y)]);
  });
  return out;
}

/** Fewer points, rounded to 3 decimals. Single taps (one point) stay: they are dots of an i or a full stop. */
export function simplifyStrokes(strokes: readonly (readonly StrokePoint[])[], limits: Partial<StrokeLimits> = {}): Stroke[] {
  const cfg = { ...DEFAULT_STROKE_LIMITS, ...limits };
  return strokes.filter((s) => s.length > 0).map((s) => simplifyOne(s, cfg.tolerance));
}

export function countPoints(strokes: readonly (readonly StrokePoint[])[]): number {
  return strokes.reduce((n, s) => n + s.length, 0);
}

/** Checks a signature as it will be sent. Undefined when fine, else the message to show. */
export function strokesProblem(strokes: readonly (readonly StrokePoint[])[], limits: Partial<StrokeLimits> = {}): string | undefined {
  const cfg = { ...DEFAULT_STROKE_LIMITS, ...limits };
  if (strokes.length === 0) return 'Bạn chưa viết gì.';
  if (strokes.length > cfg.maxStrokes) return `Tối đa ${cfg.maxStrokes} nét. Bấm "Vẽ lại" và viết gọn hơn.`;
  if (countPoints(strokes) > cfg.maxPoints) return 'Chữ ký quá dài. Bấm "Vẽ lại" và viết gọn hơn.';
  return undefined;
}

/**
 * Typed wish (owner's request 17/12/2026): a supporter may type a short wish in a handwriting font, sign by hand, or
 * both. One card on the award holds both: the typed line on top, the drawn signature under it.
 */
export const WISH_FONTS = [
  { id: 'DANCING', label: 'Mềm mại' },
  { id: 'VIBES', label: 'Bay bướm' },
  { id: 'HAND', label: 'Viết tay' },
] as const;
export type WishFont = (typeof WISH_FONTS)[number]['id'];
export const DEFAULT_WISH_FONT: WishFont = 'DANCING';
/** Proposed: a card on the award is small, so the typed wish is short. */
export const MAX_WISH_TEXT = 80;

export interface WishCard {
  /** May be empty when the wish is typed only. */
  strokes: Stroke[];
  text?: string;
  font?: WishFont;
}

export const isWishFont = (v: unknown): v is WishFont => typeof v === 'string' && WISH_FONTS.some((f) => f.id === v);

/** One line, no control characters, spaces collapsed, trimmed. */
export function cleanWishText(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A card from what was sent or stored: a bare stroke list (before 17/12/2026) or `{ strokes, text?, font? }`. */
export function wishCardOf(v: unknown): WishCard | undefined {
  if (Array.isArray(v)) return { strokes: v as Stroke[] };
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const strokes = Array.isArray(o['strokes']) ? (o['strokes'] as Stroke[]) : [];
  const text = typeof o['text'] === 'string' ? cleanWishText(o['text']) : '';
  if (strokes.length === 0 && !text) return undefined;
  return { strokes, ...(text ? { text, font: isWishFont(o['font']) ? o['font'] : DEFAULT_WISH_FONT } : {}) };
}

/** Checks a card as it will be sent. Undefined when fine, else the message to show. */
export function wishProblem(card: WishCard, limits: Partial<StrokeLimits> & { maxText?: number } = {}): string | undefined {
  const text = card.text ? cleanWishText(card.text) : '';
  if (card.strokes.length === 0 && !text) return 'Bạn chưa viết gì. Gõ lời chúc hoặc ký tên.';
  const max = limits.maxText ?? MAX_WISH_TEXT;
  if ([...text].length > max) return `Lời chúc tối đa ${max} ký tự.`;
  return card.strokes.length > 0 ? strokesProblem(card.strokes, limits) : undefined;
}
