import { describe, expect, it } from 'vitest';
import { thumbName, thumbPoints } from './route-map-key';

const line = Array.from({ length: 1000 }, (_, i) => ({ lat: 10 + i / 1e4, lon: 106 + i / 1e4 }));

describe('map pictures of run cards', () => {
  it('thins the line keeping both ends', () => {
    const pts = thumbPoints(line, 300);
    expect(pts).toHaveLength(300);
    expect(pts[0]).toEqual([106, 10]);
    expect(pts.at(-1)).toEqual([line.at(-1)!.lon, line.at(-1)!.lat]);
    expect(thumbPoints(line.slice(0, 5))).toHaveLength(5);
  });

  it('names a picture by run, line and size', () => {
    const a = thumbPoints(line);
    const name = thumbName('abc-1', a, 340, 150);
    expect(name).toMatch(/^abc-1-[0-9a-z]+-340x150\.png$/);
    expect(thumbName('abc-1', a, 340, 150)).toBe(name);
    // Same run, another line (replaced by a watch file): another picture.
    expect(thumbName('abc-1', a.slice(1), 340, 150)).not.toBe(name);
    expect(thumbName('abc-1', a, 320, 150)).not.toBe(name);
    expect(thumbName('../x', a, 340, 150).startsWith('x-')).toBe(true);
  });
});
