/**
 * Plain helpers of the map pictures on run cards (no React, no files), so they can be tested. A picture is drawn
 * once per run and kept on the phone; its name changes when the line does (a run replaced by a watch file keeps its
 * id but gets a new line), or when the card is drawn at another width.
 */

type LatLon = { lat: number; lon: number };

/** Proposed: points sent to the map page at most (the card is ~340 px wide). */
export const MAP_THUMB_POINTS = 300;

/** Evenly picked points, both ends kept, as [lon, lat]. */
export function thumbPoints(points: readonly LatLon[], max = MAP_THUMB_POINTS): Array<[number, number]> {
  if (points.length <= max) return points.map((p) => [p.lon, p.lat]);
  const step = (points.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => {
    const p = points[Math.round(i * step)]!;
    return [p.lon, p.lat];
  });
}

/** File name of a run's map picture: the run, a fingerprint of its line (FNV-1a) and the size. */
export function thumbName(sessionId: string, line: ReadonlyArray<readonly [number, number]>, width: number, height: number): string {
  const text = line.map(([x, y]) => `${x.toFixed(5)},${y.toFixed(5)}`).join(';');
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${sessionId.replace(/[^A-Za-z0-9-]/g, '')}-${h.toString(36)}-${Math.round(width)}x${Math.round(height)}.png`;
}
