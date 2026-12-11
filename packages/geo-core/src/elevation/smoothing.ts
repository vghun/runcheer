/**
 * Moving average over distance: each value becomes the mean of the values whose
 * distance along the route is within windowMeters / 2 of its own.
 * `distances` must be non-decreasing and the same length as `values`.
 */
export function smoothByDistance(distances: readonly number[], values: readonly number[], windowMeters: number): number[] {
  const n = values.length;
  const radius = Math.max(0, windowMeters) / 2;
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i]! + values[i]!;

  const out: number[] = [];
  let lo = 0;
  let hi = 0; // exclusive
  for (let i = 0; i < n; i++) {
    const d = distances[i]!;
    while (distances[lo]! < d - radius) lo++;
    if (hi < i + 1) hi = i + 1;
    while (hi < n && distances[hi]! <= d + radius) hi++;
    out.push((prefix[hi]! - prefix[lo]!) / (hi - lo));
  }
  return out;
}

/**
 * Sum of climbs and descents, ignoring any movement smaller than `minChangeMeters`
 * (the reference only moves once the change reaches the threshold).
 */
export function sumGainAndLoss(values: readonly number[], minChangeMeters: number): { gain: number; loss: number } {
  let gain = 0;
  let loss = 0;
  if (values.length === 0) return { gain, loss };
  let ref = values[0]!;
  for (const v of values) {
    const delta = v - ref;
    if (delta >= minChangeMeters) {
      gain += delta;
      ref = v;
    } else if (delta <= -minChangeMeters) {
      loss -= delta;
      ref = v;
    }
  }
  return { gain, loss };
}
