import { describe, expect, it } from 'vitest';
import { smoothByDistance, sumGainAndLoss } from './smoothing';

describe('FR-042 smoothByDistance', () => {
  it('averages the values inside the distance window', () => {
    // points every 10 m, window 20 m => radius 10 m => neighbours at +-10 m count
    const out = smoothByDistance([0, 10, 20, 30, 40], [0, 10, 0, 10, 0], 20);
    expect(out[0]).toBeCloseTo(5, 9); // (0+10)/2
    expect(out[1]).toBeCloseTo(10 / 3, 9); // (0+10+0)/3
    expect(out[2]).toBeCloseTo(20 / 3, 9); // (10+0+10)/3
  });

  it('leaves values unchanged when the window is smaller than the spacing', () => {
    expect(smoothByDistance([0, 10, 20], [1, 5, 2], 4)).toEqual([1, 5, 2]);
  });

  it('handles points at the same distance', () => {
    expect(smoothByDistance([0, 0, 0], [3, 6, 9], 10)).toEqual([6, 6, 6]);
  });

  it('returns an empty array for no values', () => {
    expect(smoothByDistance([], [], 50)).toEqual([]);
  });
});

describe('FR-042 sumGainAndLoss', () => {
  it('ignores oscillation smaller than the threshold', () => {
    expect(sumGainAndLoss([100, 102, 100, 102, 100, 101], 3)).toEqual({ gain: 0, loss: 0 });
  });

  it('counts a real climb and descent', () => {
    expect(sumGainAndLoss([100, 101, 103, 105, 110, 108, 102, 100], 3)).toEqual({ gain: 10, loss: 8 });
  });

  it('counts a climb made of many small steps once it adds up past the threshold', () => {
    const { gain, loss } = sumGainAndLoss([0, 1, 2, 3, 4, 5, 6], 3);
    expect(gain).toBe(6);
    expect(loss).toBe(0);
  });

  it('is zero for fewer than two values', () => {
    expect(sumGainAndLoss([], 3)).toEqual({ gain: 0, loss: 0 });
    expect(sumGainAndLoss([50], 3)).toEqual({ gain: 0, loss: 0 });
  });
});
