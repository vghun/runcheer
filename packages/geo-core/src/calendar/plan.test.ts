import { describe, expect, it } from 'vitest';
import {
  assignmentProgress,
  ownWorkoutSteps,
  parsePlan,
  planSample,
  planTone,
  planTotals,
  todayFocus,
  isPlanItem,
  validatePlanDay,
  workoutSteps,
  type AssignedWorkout,
  type WorkoutStep,
} from './plan';
import type { Workout } from './workouts';

/** The owner's sample week, pasted as written (13/12/2026). */
const OWNER_SAMPLE = `T2 14/12
Nghỉ
Giãn cơ, tập sức mạnh 20 phút
0
T3 15/12
Interval
KĐ 2 km, 6×1 km @4:40 (nghỉ 2 phút chạy chậm hoặc đi bộ), TL 2 km
10
T4 16/12
Nhẹ
5 km @6:50–7:30, HR dưới 155
5
T5 17/12
Nhẹ + tăng tốc
8 km nhẹ, sau đó 6×100 m tăng tốc
8
T6 18/12
Nghỉ
Tập sức mạnh 20 phút
0
T7 19/12
Nhẹ
4 km thật chậm (mệt thì nghỉ)
4
CN 20/12
Chạy dài
16 km: 12 km nhẹ, 4 km cuối @5:15
16`;

const TODAY = '2026-12-13';

/** Plain reading of a step: pace written as **@4:40**, note in brackets. */
const show = (s: WorkoutStep) => s.segments.map((g) => (g.pace ? `**${g.text}**` : g.text)).join(' ') + (s.note ? ` (${s.note})` : '');

describe('parsePlan', () => {
  it("reads the owner's week: 7 days, 43 km, no errors", () => {
    const plan = parsePlan(OWNER_SAMPLE, TODAY);
    expect(plan.stray).toEqual([]);
    expect(plan.days.map((d) => [d.date, d.title, d.plannedKm, d.errors])).toEqual([
      ['2026-12-14', 'Nghỉ', 0, []],
      ['2026-12-15', 'Interval', 10, []],
      ['2026-12-16', 'Nhẹ', 5, []],
      ['2026-12-17', 'Nhẹ + tăng tốc', 8, []],
      ['2026-12-18', 'Nghỉ', 0, []],
      ['2026-12-19', 'Nhẹ', 4, []],
      ['2026-12-20', 'Chạy dài', 16, []],
    ]);
    expect(plan.days[1]!.detail).toBe('KĐ 2 km, 6×1 km @4:40 (nghỉ 2 phút chạy chậm hoặc đi bộ), TL 2 km');
    expect(planTotals(plan.days)).toEqual({ km: 43, days: 7, daysWithoutKm: 0 });
  });

  it('reads rows copied from a spreadsheet, skipping the heading row', () => {
    const text = ['Ngày\tBài\tMô tả\tKm', 'T3 15/12\tInterval\tKĐ 2 km, 6×1 km @4:40\t10', 'T4\t16/12\tNhẹ\t5 km nhẹ\t7,5', ''].join('\n');
    const plan = parsePlan(text, TODAY);
    expect(plan.stray).toEqual([]);
    expect(plan.days.map((d) => [d.date, d.title, d.detail, d.plannedKm, d.errors])).toEqual([
      ['2026-12-15', 'Interval', 'KĐ 2 km, 6×1 km @4:40', 10, []],
      ['2026-12-16', 'Nhẹ', '5 km nhẹ', 7.5, []],
    ]);
  });

  it('keeps blank lines, many description lines and "10 km" as the km', () => {
    const plan = parsePlan('\n\nThứ 3 15/12\n\nInterval\nKĐ 2 km\n6×1 km @4:40\n\n10 km\n', TODAY);
    expect(plan.days).toHaveLength(1);
    expect(plan.days[0]).toMatchObject({ date: '2026-12-15', title: 'Interval', detail: 'KĐ 2 km\n6×1 km @4:40', plannedKm: 10, errors: [] });
  });

  it('flags a weekday that does not match the date, keeping the day', () => {
    const plan = parsePlan('T3 14/12\nNghỉ\n0', TODAY);
    expect(plan.days[0]!.date).toBe('2026-12-14');
    expect(plan.days[0]!.errors).toEqual(['T3 không khớp: 14/12 là Thứ Hai.']);
  });

  it('flags a missing title, a bad date and a repeated day', () => {
    const plan = parsePlan('CN 20/12\nT2 31/2\nNghỉ\nCN 20/12\nChạy dài\n16', TODAY);
    expect(plan.days.map((d) => d.errors)).toEqual([['Thiếu tên bài.'], ['Không đọc được ngày "31/2".'], ['Trùng ngày với dòng 1.']]);
  });

  it('picks the year nearest to today, or the year written', () => {
    expect(parsePlan('5/1\nNhẹ', TODAY).days[0]!.date).toBe('2027-01-05');
    expect(parsePlan('20/11\nNhẹ', TODAY).days[0]!.date).toBe('2026-11-20');
    expect(parsePlan('5/1/2028\nNhẹ', TODAY).days[0]!.date).toBe('2028-01-05');
  });

  it('reports lines before the first day as stray', () => {
    expect(parsePlan('Giáo án tuần 3\nT2 14/12\nNghỉ', TODAY).stray).toEqual([{ line: 1, text: 'Giáo án tuần 3' }]);
  });

  it('the sample for the button parses cleanly next week', () => {
    const plan = parsePlan(planSample(TODAY), TODAY);
    expect(plan.days.map((d) => d.date)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
    expect(plan.days.every((d) => d.errors.length === 0)).toBe(true);
    expect(planTotals(plan.days).km).toBe(43);
  });
});

describe('validatePlanDay', () => {
  it('checks title, detail and km', () => {
    expect(validatePlanDay({ date: '2026-12-15', title: 'Interval', detail: '', plannedKm: 10 })).toEqual([]);
    expect(validatePlanDay({ date: '2026-12-15', title: ' ', detail: '' })).toEqual(['Thiếu tên bài.']);
    expect(validatePlanDay({ date: 'x', title: 'a'.repeat(41), detail: 'b'.repeat(1001), plannedKm: -1 })).toHaveLength(4);
    expect(validatePlanDay({ date: '2026-12-15', title: 'Dài', detail: '', plannedKm: 201 })).toEqual(['Số km lớn quá 200.']);
  });
});

describe('workoutSteps', () => {
  const steps = (text: string) => {
    const s = workoutSteps(text);
    return { summary: s.summary, steps: s.steps.map(show) };
  };

  it("splits every day of the owner's week", () => {
    expect(steps('Giãn cơ, tập sức mạnh 20 phút')).toEqual({ summary: undefined, steps: ['Giãn cơ', 'Tập sức mạnh 20 phút'] });
    expect(steps('KĐ 2 km, 6×1 km @4:40 (nghỉ 2 phút chạy chậm hoặc đi bộ), TL 2 km')).toEqual({
      summary: undefined,
      steps: ['Khởi động 2 km', '6×1 km **@4:40** (nghỉ 2 phút chạy chậm hoặc đi bộ)', 'Thả lỏng 2 km'],
    });
    expect(steps('5 km @6:50–7:30, HR dưới 155')).toEqual({ summary: undefined, steps: ['5 km **@6:50–7:30**', 'Nhịp tim dưới 155'] });
    expect(steps('8 km nhẹ, sau đó 6×100 m tăng tốc')).toEqual({ summary: undefined, steps: ['8 km nhẹ', '6×100 m tăng tốc'] });
    expect(steps('Tập sức mạnh 20 phút')).toEqual({ summary: undefined, steps: ['Tập sức mạnh 20 phút'] });
    expect(steps('4 km thật chậm (mệt thì nghỉ)')).toEqual({ summary: undefined, steps: ['4 km thật chậm (mệt thì nghỉ)'] });
    expect(steps('16 km: 12 km nhẹ, 4 km cuối @5:15')).toEqual({ summary: '16 km', steps: ['12 km nhẹ', '4 km cuối **@5:15**'] });
  });

  it('splits on "rồi" and new lines, never inside brackets', () => {
    expect(steps('3 km nhẹ rồi 5 km @5:00 (rồi đi bộ, uống nước)\nTL 1 km')).toEqual({
      summary: undefined,
      steps: ['3 km nhẹ', '5 km **@5:00** (rồi đi bộ, uống nước)', 'Thả lỏng 1 km'],
    });
  });

  it('keeps text that does not split as one step', () => {
    expect(steps('Chạy theo cảm giác')).toEqual({ summary: undefined, steps: ['Chạy theo cảm giác'] });
    expect(workoutSteps('  ')).toEqual({ steps: [] });
  });

  it('does not expand letters inside a word', () => {
    expect(steps('TLX 2 km, hrm')).toEqual({ summary: undefined, steps: ['TLX 2 km', 'Hrm'] });
  });

  it("reads a numbered list as the owner writes it: one step per number, the video under it as a button", () => {
    const text = [
      'Bài B (thứ 4)',
      '1. Squat: 3 x 12, xuống chậm 3 giây',
      'https://www.youtube.com/results?search_query=tempo+squat+bodyweight+form',
      '2. Bước lùi (reverse lunge): 3 x 10 mỗi chân',
      'https://www.youtube.com/results?search_query=reverse+lunge+proper+form',
      '3. Bước lên ghế đá/bậc thềm: 3 x 10 mỗi chân',
      '4. RDL 1 chân: 3 x 8 mỗi chân, vịn ghế nếu cần',
      'https://www.youtube.com/results?search_query=single+leg+romanian+deadlift+bodyweight+form',
    ].join('\n');
    const r = workoutSteps(text);
    expect(r.summary).toBe('Bài B (thứ 4)');
    expect(r.steps.map(show)).toEqual([
      'Squat: 3 x 12, xuống chậm 3 giây',
      'Bước lùi: 3 x 10 mỗi chân (reverse lunge)',
      'Bước lên ghế đá/bậc thềm: 3 x 10 mỗi chân',
      'RDL 1 chân: 3 x 8 mỗi chân, vịn ghế nếu cần',
    ]);
    expect(r.steps.map((s) => s.links)).toEqual([
      [{ href: 'https://www.youtube.com/results?search_query=tempo+squat+bodyweight+form', label: 'Video trên YouTube' }],
      [{ href: 'https://www.youtube.com/results?search_query=reverse+lunge+proper+form', label: 'Video trên YouTube' }],
      undefined,
      [{ href: 'https://www.youtube.com/results?search_query=single+leg+romanian+deadlift+bodyweight+form', label: 'Video trên YouTube' }],
    ]);
  });

  it('a link never becomes a step: on its own line, in brackets, or without https', () => {
    const r = workoutSteps('KĐ 2 km\nhttps://youtu.be/abc\nSquat 3 x 12 (youtube.com/watch?v=x1)\nTL 1 km (xem vimeo.com/123)');
    expect(r.steps.map(show)).toEqual(['Khởi động 2 km', 'Squat 3 x 12', 'Thả lỏng 1 km (xem)']);
    expect(r.steps.map((s) => s.links?.map((l) => [l.href, l.label]))).toEqual([
      [['https://youtu.be/abc', 'Video trên YouTube']],
      [['https://youtube.com/watch?v=x1', 'Video trên YouTube']],
      [['https://vimeo.com/123', 'vimeo.com']],
    ]);
    expect(workoutSteps('javascript:alert(1)').steps.flatMap((s) => s.links ?? [])).toEqual([]);
  });

  it('keeps a decimal comma and a repeated bracket together', () => {
    expect(workoutSteps('Chạy 5,5 km nhẹ, TL 1 km').steps.map(show)).toEqual(['Chạy 5,5 km nhẹ', 'Thả lỏng 1 km']);
    expect(workoutSteps('KĐ 15 phút\n3×(2 km @4:50 nghỉ 3 phút)\nTL 10 phút').steps.map(show)).toEqual([
      'Khởi động 15 phút',
      '3×2 km **@4:50** nghỉ 3 phút',
      'Thả lỏng 10 phút',
    ]);
  });

  it("gives steps for the Runner's own fixed-field workouts", () => {
    expect(ownWorkoutSteps({ type: 'INTERVAL', intervals: { reps: 6, repMeters: 800, repPaceSecondsPerKm: 240, restSeconds: 90 } }).steps.map(show)).toEqual([
      '6 × 800 m **@4:00**',
      'Nghỉ 1 phút 30 giây giữa các hiệp',
    ]);
    expect(ownWorkoutSteps({ type: 'EASY', distanceMeters: 8000, targetPaceSecondsPerKm: 400 }).steps.map(show)).toEqual(['8 km **@6:40**']);
  });
});

describe('planTone', () => {
  it('colours by words in the title', () => {
    expect(['Nghỉ', 'Interval', 'Nhẹ', 'Nhẹ + tăng tốc', 'Chạy dài', 'Tempo', 'Bơi'].map(planTone)).toEqual(['REST', 'HARD', 'EASY', 'HARD', 'LONG', 'HARD', 'OTHER']);
  });
});

describe('todayFocus and assignmentProgress', () => {
  const assigned = (id: string, date: string, createdAt = 1): AssignedWorkout => ({
    id,
    date,
    title: 'Interval',
    detail: '',
    status: 'PLANNED',
    group: { id: 'g', name: 'CLB', coachName: 'HLV' },
    createdAt,
    updatedAt: createdAt,
  });
  const own = (id: string, date: string): Workout => ({ id, date, type: 'EASY', distanceMeters: 5000, status: 'PLANNED', createdAt: 0, updatedAt: 0 });

  it("puts the coach's workout first today and finds the next day", () => {
    const f = todayFocus([own('o1', '2026-12-15'), own('o2', '2026-12-18')], [assigned('a1', '2026-12-15'), assigned('a2', '2026-12-17')], '2026-12-15');
    expect(f.today.map((i) => i.workout.id)).toEqual(['a1', 'o1']);
    expect(f.next?.workout.id).toBe('a2');
    expect(todayFocus([], [], '2026-12-15')).toEqual({ today: [] });
    const mine = { id: 'p1', date: '2026-12-15', title: 'Tempo', detail: '8 km', status: 'PLANNED' as const, createdAt: 1, updatedAt: 1 };
    const later = { ...mine, id: 'p2', date: '2026-12-16' };
    const g = todayFocus([own('o1', '2026-12-15')], [assigned('a1', '2026-12-15')], '2026-12-15', [later, mine]);
    expect(g.today.map((i) => `${i.kind}:${i.workout.id}`)).toEqual(['ASSIGNED:a1', 'PERSONAL:p1', 'OWN:o1']);
    expect(g.next).toMatchObject({ kind: 'PERSONAL', workout: { id: 'p2' } });
    expect(g.today.filter(isPlanItem).map((i) => i.workout.title)).toHaveLength(2);
  });

  it('counts a past unmarked workout as missed', () => {
    const targets = [{ status: 'DONE' as const }, { status: 'SKIPPED' as const }, { status: 'PLANNED' as const }];
    expect(assignmentProgress('2026-12-15', targets, '2026-12-15')).toEqual({ total: 3, done: 1, missed: 1, planned: 1 });
    expect(assignmentProgress('2026-12-15', targets, '2026-12-16')).toEqual({ total: 3, done: 1, missed: 2, planned: 0 });
  });
});
