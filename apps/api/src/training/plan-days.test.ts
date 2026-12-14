import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryPlanDaysRepository, PlanDaysService } from './plan-days.js';

const T0 = 1_800_000_000_000;
let days: PlanDaysService;
let seq = 0;

beforeEach(() => {
  seq = 0;
  days = new PlanDaysService(new InMemoryPlanDaysRepository(), () => `p${++seq}`);
});

const week = [
  { date: '2026-12-15', title: ' Interval ', detail: 'KĐ 2 km, 6×1 km @4:40, TL 2 km', plannedKm: 10 },
  { date: '2026-12-16', title: 'Nghỉ', detail: '' },
  { date: '2026-12-17', title: 'Nhẹ', detail: 'Chạy nhẹ 45 phút', plannedKm: 7.456 },
];

describe('personal plan pasted by the Runner', () => {
  it('adds the pasted days, planned, trimmed, km rounded, without the owner', async () => {
    const r = await days.add('A', { days: week }, T0);
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    expect(r.days.map((d) => [d.date, d.title, d.status, d.plannedKm])).toEqual([
      ['2026-12-15', 'Interval', 'PLANNED', 10],
      ['2026-12-16', 'Nghỉ', 'PLANNED', undefined],
      ['2026-12-17', 'Nhẹ', 'PLANNED', 7.46],
    ]);
    expect('runnerId' in r.days[0]!).toBe(false);
    expect((await days.list('A', '2026-12-14', '2026-12-20')).length).toBe(3);
  });

  it('rejects a bad day, naming which one, and saves nothing', async () => {
    const r = await days.add('A', { days: [week[0], { date: '2026-12-16', title: '' }] }, T0);
    expect(r).toMatchObject({ ok: false, error: 'INVALID_INPUT', message: 'Ngày thứ 2: Thiếu tên bài.' });
    expect(await days.add('A', { days: [week[0], week[0]] }, T0)).toMatchObject({ ok: false, message: 'Có hai ngày trùng nhau.' });
    expect(await days.add('A', { days: [] }, T0)).toMatchObject({ ok: false });
    expect(await days.add('A', { days: [{ ...week[0], plannedKm: 500 }] }, T0)).toMatchObject({ ok: false });
    expect(await days.add('A', { days: [{ ...week[0], date: '2026-02-30' }] }, T0)).toMatchObject({ ok: false });
    expect(await days.list('A', '2026-12-01', '2026-12-31')).toEqual([]);
  });

  it('replace: the days pasted before on the same dates go, other dates stay', async () => {
    await days.add('A', { days: week }, T0);
    await days.add('A', { days: [{ date: '2026-12-15', title: 'Tempo', detail: '8 km @5:00' }], replace: true }, T0 + 1000);
    const list = await days.list('A', '2026-12-14', '2026-12-20');
    expect(list.map((d) => [d.date, d.title])).toEqual([
      ['2026-12-15', 'Tempo'],
      ['2026-12-16', 'Nghỉ'],
      ['2026-12-17', 'Nhẹ'],
    ]);
    // Without replace, a second workout is added on that day.
    await days.add('A', { days: [{ date: '2026-12-16', title: 'Core', detail: '' }] }, T0 + 2000);
    expect((await days.list('A', '2026-12-16', '2026-12-16')).length).toBe(2);
  });

  it('marks done or skipped, edits a day, deletes it', async () => {
    const r = await days.add('A', { days: week }, T0);
    const id = r.ok ? r.days[0]!.id : '';
    expect(await days.update('A', id, { status: 'DONE' }, T0 + 1)).toMatchObject({ ok: true, day: { status: 'DONE', title: 'Interval', plannedKm: 10 } });
    expect(await days.update('A', id, { title: 'Interval ngắn', plannedKm: null, date: '2026-12-18' }, T0 + 2)).toMatchObject({ ok: true, day: { title: 'Interval ngắn', date: '2026-12-18', status: 'DONE' } });
    const after = await days.list('A', '2026-12-18', '2026-12-18');
    expect(after[0]?.plannedKm).toBeUndefined();
    expect(await days.update('A', id, { status: 'MAYBE' }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await days.delete('A', id)).toEqual({ ok: true });
    expect(await days.list('A', '2026-12-18', '2026-12-18')).toEqual([]);
  });

  it("another Runner's days answer not found and stay out of their list", async () => {
    const r = await days.add('A', { days: week }, T0);
    const id = r.ok ? r.days[0]!.id : '';
    expect(await days.update('B', id, { status: 'DONE' }, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await days.delete('B', id)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await days.list('B', '2026-12-14', '2026-12-20')).toEqual([]);
  });

  it('limits the days per paste and per Runner (proposed values)', async () => {
    const small = new PlanDaysService(new InMemoryPlanDaysRepository(), () => `q${++seq}`, { maxDaysPerPaste: 2, maxDaysPerRunner: 3 });
    expect(await small.add('A', { days: week }, T0)).toMatchObject({ ok: false, message: 'Mỗi lần tối đa 2 ngày.' });
    expect(await small.add('A', { days: week.slice(0, 2) }, T0)).toMatchObject({ ok: true });
    expect(await small.add('A', { days: week.slice(2).concat([{ date: '2026-12-20', title: 'Dài', detail: '' }]) }, T0)).toMatchObject({ ok: false, error: 'LIMIT' });
  });

  it('deleting the account erases every pasted day', async () => {
    await days.add('A', { days: week }, T0);
    await days.deleteAllOf('A');
    expect(await days.list('A', '2026-12-01', '2026-12-31')).toEqual([]);
  });
});
