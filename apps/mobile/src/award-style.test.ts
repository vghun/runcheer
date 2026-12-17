import { describe, expect, it } from 'vitest';
import { AWARD_ACCENTS, AWARD_LAYOUT, AWARD_MAX_SIGNATURES, DEFAULT_AWARD_STYLE, parseAwardStyle, rememberSpots, signatureKey, spotsInOrder } from './award-style';

const a = [[[0.1, 0.2], [0.3, 0.4]]] as Array<Array<[number, number]>>;
const b = [[[0.5, 0.5]], [[0.6, 0.1], [0.7, 0.9]]] as Array<Array<[number, number]>>;

describe('award style kept on the phone', () => {
  it('falls back to the defaults for missing or broken values', () => {
    expect(parseAwardStyle(null)).toEqual(DEFAULT_AWARD_STYLE);
    expect(parseAwardStyle('{oops')).toEqual(DEFAULT_AWARD_STYLE);
    const s = parseAwardStyle(JSON.stringify({ paper: '#000000', accent: AWARD_ACCENTS[2].color, photo: '../x.jpg', layout: AWARD_LAYOUT, spots: { k: { x: 0.1, y: 0.2, w: 0.1 }, bad: { x: 'a' } } }));
    expect(s.paper).toBe(DEFAULT_AWARD_STYLE.paper);
    expect(s.accent).toBe(AWARD_ACCENTS[2].color);
    expect(s.photo).toBeUndefined();
    expect(s.spots).toEqual({ k: { x: 0.1, y: 0.2, w: 0.1 } });
  });

  it('drops places saved on the old 16:9 sheet but keeps the colours', () => {
    const s = parseAwardStyle(JSON.stringify({ paper: '#FFFFFF', accent: '#C9487A', spots: { k: { x: 0.1, y: 0.2, w: 0.1 } } }));
    expect(s.paper).toBe('#FFFFFF');
    expect(s.accent).toBe('#C9487A');
    expect(s.spots).toEqual({});
    expect(s.layout).toBe(AWARD_LAYOUT);
  });

  it('places at most 6 signatures', () => {
    const many = Array.from({ length: 9 }, (_, i) => [[[i / 10, 0.5]]] as Array<Array<[number, number]>>);
    expect(AWARD_MAX_SIGNATURES).toBe(6);
    expect(spotsInOrder(many, {})).toHaveLength(6);
  });

  it('keys a signature by its strokes, not its place in the list', () => {
    expect(signatureKey(a)).toBe(signatureKey(JSON.parse(JSON.stringify(a))));
    expect(signatureKey(a)).not.toBe(signatureKey(b));
    const saved = rememberSpots([a, b], [{ x: 0.5, y: 0.5, w: 0.2 }, null], {});
    expect(spotsInOrder([b, a], saved)).toEqual([null, { x: 0.5, y: 0.5, w: 0.2 }]);
  });
});

describe('signatureKey with a typed wish', () => {
  it('keeps the old key for a drawing alone and tells typed wishes apart', () => {
    const strokes: Array<Array<[number, number]>> = [[[0.1, 0.2], [0.3, 0.4]]];
    expect(signatureKey({ strokes })).toBe(signatureKey(strokes));
    expect(signatureKey({ strokes: [], text: 'Cố lên', font: 'VIBES' })).not.toBe(signatureKey({ strokes: [], text: 'Cố lên', font: 'HAND' }));
    expect(signatureKey({ strokes, text: 'Cố lên' })).not.toBe(signatureKey(strokes));
  });
});

