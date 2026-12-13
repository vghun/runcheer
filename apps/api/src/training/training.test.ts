import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryTrainingRepository } from './in-memory.js';
import { TrainingService } from './training.service.js';

const T0 = 1_800_000_000_000;
let training: TrainingService;
let seq = 0;

beforeEach(() => {
  seq = 0;
  training = new TrainingService(new InMemoryTrainingRepository(), () => `w${++seq}`);
});

const easy = { date: '2026-12-15', type: 'EASY', distanceMeters: 8000, targetPaceSecondsPerKm: 390, notes: '  Chạy công viên  ' };
const interval = { date: '2026-12-17', type: 'INTERVAL', intervals: { reps: 6, repMeters: 800, repPaceSecondsPerKm: 240, restSeconds: 90 } };

describe('training calendar', () => {
  it('adds a workout, planned by default, notes trimmed', async () => {
    const r = await training.create('A', easy, T0);
    expect(r).toMatchObject({ ok: true, workout: { id: 'w1', date: '2026-12-15', type: 'EASY', distanceMeters: 8000, status: 'PLANNED', notes: 'Chạy công viên', createdAt: T0 } });
    expect(r.ok && 'runnerId' in r.workout).toBe(false);
  });

  it('needs a distance or a duration for a run', async () => {
    expect(await training.create('A', { date: '2026-12-15', type: 'TEMPO' }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT', message: 'Hãy nhập cự ly hoặc thời lượng.' });
    expect(await training.create('A', { date: '2026-12-15', type: 'TEMPO', durationSeconds: 2700 }, T0)).toMatchObject({ ok: true });
  });

  it('needs every rep field for an interval', async () => {
    expect(await training.create('A', { date: '2026-12-17', type: 'INTERVAL' }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await training.create('A', { ...interval, intervals: { reps: 6, repMeters: 800, repPaceSecondsPerKm: 240 } }, T0)).toMatchObject({ ok: false });
    expect(await training.create('A', { ...interval, intervals: { ...interval.intervals, reps: 2.5 } }, T0)).toMatchObject({ ok: false });
    expect(await training.create('A', interval, T0)).toMatchObject({ ok: true, workout: { intervals: { reps: 6, repMeters: 800, repPaceSecondsPerKm: 240, restSeconds: 90 } } });
  });

  it('rejects bad dates, types, statuses and out-of-range values', async () => {
    for (const body of [
      { ...easy, date: '2026-02-30' },
      { ...easy, date: '15/12/2026' },
      { ...easy, type: 'RECOVERY' },
      { ...easy, status: 'MISSED' },
      { ...easy, distanceMeters: 50 },
      { ...easy, targetPaceSecondsPerKm: 60 },
      { ...easy, notes: 'x'.repeat(501) },
      'không phải object',
    ]) expect(await training.create('A', body, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
  });

  it('edits, marks done, clears a field, and keeps the rest', async () => {
    await training.create('A', easy, T0);
    expect(await training.update('A', 'w1', { status: 'DONE' }, T0 + 1)).toMatchObject({ ok: true, workout: { status: 'DONE', distanceMeters: 8000, notes: 'Chạy công viên', updatedAt: T0 + 1, createdAt: T0 } });
    expect(await training.update('A', 'w1', { targetPaceSecondsPerKm: null, notes: '' }, T0 + 2)).toMatchObject({ ok: true });
    const listed = await training.list('A', '2026-12-14', '2026-12-20');
    expect(listed.ok && listed.workouts[0]).toEqual({ id: 'w1', date: '2026-12-15', type: 'EASY', distanceMeters: 8000, status: 'DONE', createdAt: T0, updatedAt: T0 + 2 });
    // Clearing the only amount is refused
    expect(await training.update('A', 'w1', { distanceMeters: null }, T0 + 3)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    // Switching to interval needs the reps; switching away drops them
    expect(await training.update('A', 'w1', { type: 'INTERVAL' }, T0 + 4)).toMatchObject({ ok: false });
    expect(await training.update('A', 'w1', { type: 'INTERVAL', intervals: interval.intervals }, T0 + 4)).toMatchObject({ ok: true, workout: { type: 'INTERVAL' } });
    const back = await training.update('A', 'w1', { type: 'LONG' }, T0 + 5);
    expect(back.ok && back.workout.intervals).toBeUndefined();
  });

  it('lists a date range, by day, and limits the range', async () => {
    await training.create('A', { ...easy, date: '2026-12-20' }, T0);
    await training.create('A', easy, T0 + 1);
    await training.create('A', { ...easy, date: '2027-01-05' }, T0 + 2);
    const week = await training.list('A', '2026-12-14', '2026-12-20');
    expect(week.ok && week.workouts.map((w) => w.date)).toEqual(['2026-12-15', '2026-12-20']);
    expect(await training.list('A', '2026-12-20', '2026-12-14')).toMatchObject({ ok: false });
    expect(await training.list('A', '2026-01-01', '2026-12-31')).toMatchObject({ ok: false });
    expect(await training.list('A', undefined, '2026-12-14')).toMatchObject({ ok: false });
  });

  it('deletes, and deletes everything of an account', async () => {
    await training.create('A', easy, T0);
    await training.create('A', interval, T0);
    expect(await training.delete('A', 'w1')).toEqual({ ok: true });
    expect(await training.delete('A', 'w1')).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    await training.deleteAllOf('A');
    const left = await training.list('A', '2026-12-01', '2026-12-31');
    expect(left.ok && left.workouts).toEqual([]);
  });

  it('caps the number of workouts per Runner', async () => {
    const small = new TrainingService(new InMemoryTrainingRepository(), () => `x${++seq}`, { maxWorkoutsPerRunner: 2 });
    await small.create('A', easy, T0);
    await small.create('A', easy, T0);
    expect(await small.create('A', easy, T0)).toMatchObject({ ok: false, error: 'LIMIT' });
    expect(await small.create('B', easy, T0)).toMatchObject({ ok: true });
  });
});
