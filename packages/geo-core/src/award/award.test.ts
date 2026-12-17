import { describe, expect, it } from 'vitest';
import { haversineMeters } from '../shared/haversine';
import {
  awardEligibility,
  awardReasonText,
  fileMatchesRun,
  gapsText,
  progressGaps,
  shareNearRoute,
} from './award';
import { cleanWishText, countPoints, simplifyStrokes, strokesProblem, wishCardOf, wishProblem } from './strokes';

const H = 3_600_000;
const base = { kind: 'EVENT' as const, ended: true, raceCreatedAt: 0, runStartedAt: 48 * H, ranMeters: 10_000, routeMeters: 10_000 };

describe('awardEligibility', () => {
  it('awards a race created the day before and run in full', () => {
    expect(awardEligibility(base)).toEqual({ eligible: true });
  });

  it('refuses a training run and an unclassified old race', () => {
    expect(awardEligibility({ ...base, kind: 'TRAINING' })).toEqual({ eligible: false, reason: 'NOT_EVENT' });
    expect(awardEligibility({ ...base, kind: null })).toEqual({ eligible: false, reason: 'NOT_EVENT' });
  });

  it('refuses a run not ended yet', () => {
    expect(awardEligibility({ ...base, ended: false })).toEqual({ eligible: false, reason: 'NOT_ENDED' });
  });

  it('needs the race created at least 24 hours before the real start', () => {
    expect(awardEligibility({ ...base, runStartedAt: 24 * H })).toEqual({ eligible: true });
    expect(awardEligibility({ ...base, runStartedAt: 24 * H - 1 })).toEqual({ eligible: false, reason: 'RACE_TOO_LATE' });
    expect(awardEligibility({ ...base, runStartedAt: 2 * H })).toEqual({ eligible: false, reason: 'RACE_TOO_LATE' });
  });

  it('needs 95% of the route', () => {
    expect(awardEligibility({ ...base, ranMeters: 9_500 })).toEqual({ eligible: true });
    expect(awardEligibility({ ...base, ranMeters: 9_499 })).toEqual({ eligible: false, reason: 'INCOMPLETE' });
    expect(awardEligibility({ ...base, ranMeters: 8_200 })).toEqual({ eligible: false, reason: 'INCOMPLETE' });
    expect(awardEligibility({ ...base, routeMeters: 0 })).toEqual({ eligible: false, reason: 'INCOMPLETE' });
  });

  it('says how far was run', () => {
    expect(awardReasonText('INCOMPLETE', 8_249, 10_000)).toBe('Đã chạy 8,2/10,0 km, chưa đủ tuyến giải.');
  });
});

/** A straight line north from (10.5, 107.1), one point every `step` meters. */
function line(meters: number, step = 100, offsetEastMeters = 0) {
  const out: { lat: number; lon: number }[] = [];
  const dLat = 1 / 111_195.08;
  const dLon = dLat / Math.cos((10.5 * Math.PI) / 180);
  for (let m = 0; m <= meters; m += step) out.push({ lat: 10.5 + m * dLat, lon: 107.1 + offsetEastMeters * dLon });
  return out;
}

describe('shareNearRoute / fileMatchesRun', () => {
  const route = line(10_000, 500);

  it('finds a track right on the route, even with sparse route points', () => {
    expect(shareNearRoute(line(10_000, 50), route, 50)).toBe(1);
  });

  it('counts a track 30 m off as near, 80 m off as not', () => {
    expect(shareNearRoute(line(10_000, 50, 30), route, 50)).toBe(1);
    expect(shareNearRoute(line(10_000, 50, 80), route, 50)).toBe(0);
  });

  it('agrees with haversine for the distance it measures', () => {
    const a = route[0]!;
    const b = line(0, 1, 49)[0]!;
    expect(haversineMeters(a, b)).toBeGreaterThan(48.9);
    expect(shareNearRoute([b], route, 50)).toBe(1);
  });

  const day = Date.UTC(2026, 11, 14, 23, 0); // 06:00 on 15/12 in Vietnam
  const file = (startedAt: number, offset = 0) => ({ startedAt, points: line(10_000, 50, offset) });

  it('accepts the same day and route, with the watch started late', () => {
    expect(fileMatchesRun(file(day + 25 * 60_000), { startedAt: day, route })).toEqual({ ok: true, share: 1 });
  });

  it('refuses another day (Vietnam time)', () => {
    expect(fileMatchesRun(file(day + 18 * H), { startedAt: day, route })).toEqual({ ok: false, reason: 'NOT_SAME_DAY' });
  });

  it('refuses another route and a file without positions', () => {
    expect(fileMatchesRun(file(day, 500), { startedAt: day, route })).toMatchObject({ ok: false, reason: 'OFF_ROUTE' });
    expect(fileMatchesRun({ startedAt: day, points: [{}, {}, {}] }, { startedAt: day, route })).toEqual({ ok: false, reason: 'NO_POSITIONS' });
  });

  it('accepts a file that is 90% on the route', () => {
    const points = [...line(9_500, 50), ...line(900, 50, 300).map((p) => ({ lat: p.lat + 0.1, lon: p.lon }))];
    const r = fileMatchesRun({ startedAt: day, points }, { startedAt: day, route });
    expect(r.ok).toBe(true);
  });
});

describe('progressGaps', () => {
  it('reports the stretch where GPS was lost, never fills it', () => {
    const t0 = 0;
    const samples = [
      { time: 60_000, progressMeters: 200 },
      { time: 120_000, progressMeters: 400 },
      { time: 900_000, progressMeters: 2_900 }, // GPS back much further on
      { time: 960_000, progressMeters: 3_100 },
    ];
    const gaps = progressGaps(samples, t0);
    expect(gaps).toEqual([{ fromMeters: 400, toMeters: 2_900 }]);
    expect(gapsText(gaps)).toBe('Thiếu dữ liệu GPS km 0,4–2,9');
  });

  it('has nothing to say about a clean run', () => {
    const samples = Array.from({ length: 20 }, (_, i) => ({ time: (i + 1) * 30_000, progressMeters: (i + 1) * 100 }));
    expect(progressGaps(samples, 0)).toEqual([]);
    expect(gapsText([])).toBeUndefined();
  });
});

describe('strokes', () => {
  it('drops points on a straight stroke, keeps the corners, rounds', () => {
    const stroke = Array.from({ length: 50 }, (_, i) => [i / 100, 0.5] as [number, number]);
    stroke.push([0.49, 0.9123456]);
    const [s] = simplifyStrokes([stroke]);
    expect(s).toEqual([
      [0, 0.5],
      [0.49, 0.5],
      [0.49, 0.912],
    ]);
  });

  it('keeps a single tap (a dot) and clamps to the box', () => {
    expect(simplifyStrokes([[[1.4, -0.2]], []])).toEqual([[[1, 0]]]);
  });

  it('checks the limits', () => {
    expect(strokesProblem([])).toBe('Bạn chưa viết gì.');
    expect(strokesProblem(Array.from({ length: 41 }, () => [[0, 0]] as [number, number][]))).toMatch(/Tối đa 40 nét/);
    const long = [Array.from({ length: 3001 }, (_, i) => [i / 3001, (i % 2) / 2] as [number, number])];
    expect(countPoints(long)).toBe(3001);
    expect(strokesProblem(long)).toMatch(/quá dài/);
    expect(strokesProblem([[[0, 0], [1, 1]]])).toBeUndefined();
  });
});

describe('typed wish', () => {
  it('reads a bare stroke list (old signatures) and a card', () => {
    expect(wishCardOf([[[0, 0], [1, 1]]])).toEqual({ strokes: [[[0, 0], [1, 1]]] });
    expect(wishCardOf({ strokes: [], text: '  Cố  lên\nnhé ', font: 'VIBES' })).toEqual({ strokes: [], text: 'Cố lên nhé', font: 'VIBES' });
    expect(wishCardOf({ strokes: [], text: 'Về đích nhé', font: 'COMIC' })).toEqual({ strokes: [], text: 'Về đích nhé', font: 'DANCING' });
    expect(wishCardOf({ strokes: [], text: '   ' })).toBeUndefined();
  });

  it('cleans the text to one line', () => {
    expect(cleanWishText('a\u200b\tb\u202e c')).toBe('a b c');
  });

  it('needs a typed wish or a signature, within the limits', () => {
    expect(wishProblem({ strokes: [] })).toMatch(/chưa viết gì/);
    expect(wishProblem({ strokes: [], text: 'Cố lên!' })).toBeUndefined();
    expect(wishProblem({ strokes: [], text: 'x'.repeat(81) })).toMatch(/tối đa 80/);
    expect(wishProblem({ strokes: [[[0, 0], [1, 1]]], text: 'Cố lên!' })).toBeUndefined();
  });
});
