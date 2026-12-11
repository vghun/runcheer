import { describe, expect, it } from 'vitest';
import { routeProgress } from '../progress/route-progress';
import { clearCheckpointConfirmation, classifyCheckpoints, confirmCheckpoint } from './status';
import { CHECKPOINT_TYPES, CHECKPOINT_TYPE_LABELS, type Checkpoint } from './create-checkpoint';

const cp = (id: string, distanceMeters: number, over: Partial<Checkpoint> = {}): Checkpoint => ({
  id,
  name: id,
  type: 'CHECKPOINT',
  distanceMeters,
  lat: 10,
  lon: 107,
  dataSource: 'ROUTE',
  ...over,
});

describe('FR-050 classifyCheckpoints', () => {
  const list = [cp('c3', 9000), cp('c1', 2000), cp('c2', 5000)];

  it('lists in route order; unconfirmed ones the estimate has passed are "Ước tính đã qua", never "Đã qua"', () => {
    const views = classifyCheckpoints(list, 5000);
    expect(views.map((v) => v.checkpoint.id)).toEqual(['c1', 'c2', 'c3']);
    expect(views.map((v) => v.status)).toEqual(['ESTIMATED_PASSED', 'ESTIMATED_PASSED', 'UPCOMING']);
    expect(views.map((v) => v.label)).toEqual(['Ước tính đã qua', 'Ước tính đã qua', 'Sắp tới']);
    expect(views.some((v) => v.label === 'Đã qua')).toBe(false);
  });

  it('marks only a confirmed checkpoint as "Đã qua"', () => {
    const views = classifyCheckpoints([confirmCheckpoint(cp('c1', 2000), 1000), cp('c2', 5000)], 6000);
    expect(views[0]).toMatchObject({ status: 'CONFIRMED_PASSED', label: 'Đã qua' });
    expect(views[1]).toMatchObject({ status: 'ESTIMATED_PASSED', label: 'Ước tính đã qua' });
  });

  it('flags the first upcoming checkpoint as next, with its distance along the route', () => {
    const views = classifyCheckpoints(list, 3000);
    expect(views.map((v) => v.isNext)).toEqual([false, true, false]);
    expect(views[1]!.distanceToMeters).toBe(2000);
    expect(views[2]!.distanceToMeters).toBe(6000);
    expect(views[0]!.distanceToMeters).toBeUndefined();
  });

  it('agrees with FR-047 on which checkpoint is next', () => {
    for (const progress of [0, 1999, 2000, 4200, 8999, 9000, 9500]) {
      const next = classifyCheckpoints(list, progress).find((v) => v.isNext)?.checkpoint.id;
      const p = routeProgress({ totalDistanceMeters: 10000, match: { progressMeters: progress, hasMatched: true }, checkpoints: list });
      if (p.status !== 'MATCHED') throw new Error('not matched');
      expect(next).toBe(p.nextCheckpoint?.checkpoint.id);
    }
  });

  it('says nothing about unconfirmed checkpoints before there is a progress estimate', () => {
    const views = classifyCheckpoints([confirmCheckpoint(cp('c1', 2000), 1), cp('c2', 5000)], undefined);
    expect(views.map((v) => v.status)).toEqual(['CONFIRMED_PASSED', 'UNKNOWN']);
    expect(views.some((v) => v.isNext)).toBe(false);
    expect(views[1]!.distanceToMeters).toBeUndefined();
  });

  it('has no next checkpoint once everything is passed', () => {
    expect(classifyCheckpoints(list, 9500).some((v) => v.isNext)).toBe(false);
  });
});

describe('FR-050 confirming', () => {
  it('confirms and un-confirms without touching the original', () => {
    const original = cp('c1', 2000);
    const confirmed = confirmCheckpoint(original, 1234);
    expect(confirmed).toMatchObject({ confirmed: true, confirmedAt: 1234 });
    expect(original.confirmed).toBeUndefined();
    const cleared = clearCheckpointConfirmation(confirmed);
    expect(cleared).not.toHaveProperty('confirmed');
    expect(cleared).not.toHaveProperty('confirmedAt');
    expect(classifyCheckpoints([cleared], 5000)[0]!.status).toBe('ESTIMATED_PASSED');
  });
});

describe('FR-050 type labels', () => {
  it('has a Vietnamese name for every type', () => {
    for (const t of CHECKPOINT_TYPES) expect(CHECKPOINT_TYPE_LABELS[t].length).toBeGreaterThan(0);
  });
});
