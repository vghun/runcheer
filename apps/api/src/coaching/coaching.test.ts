import { beforeEach, describe, expect, it } from 'vitest';
import { CoachingService, InMemoryCoachingRepository, vietnamToday } from './index.js';

/** Owner decisions 13/12/2026: groups by invite code, coach pastes a plan, members only mark and reply. */
const T0 = Date.UTC(2026, 11, 14, 3); // Monday 14/12/2026, 10:00 in Vietnam
const NAMES: Record<string, string> = { coach: 'Thầy Long', lan: 'Lan', minh: 'Minh', other: 'Người lạ' };

let coaching: CoachingService;
let attempts: Map<string, number[]>;
let seq = 0;
let codes: string[];

const week = [
  { date: '2026-12-14', title: 'Nghỉ', detail: 'Giãn cơ, tập sức mạnh 20 phút', plannedKm: 0 },
  { date: '2026-12-15', title: 'Interval', detail: 'KĐ 2 km, 6×1 km @4:40 (nghỉ 2 phút), TL 2 km', plannedKm: 10 },
  { date: '2026-12-20', title: 'Chạy dài', detail: '16 km: 12 km nhẹ, 4 km cuối @5:15', plannedKm: 16 },
];

beforeEach(() => {
  seq = 0;
  attempts = new Map();
  codes = ['AAAAAAAA', 'BBBBBBBB', 'CCCCCCCC', 'DDDDDDDD'];
  coaching = new CoachingService(
    new InMemoryCoachingRepository(),
    async (id) => NAMES[id],
    {
      record: async (k, at) => void attempts.set(k, [...(attempts.get(k) ?? []), at]),
      since: async (k, since) => (attempts.get(k) ?? []).filter((t) => t >= since),
    },
    () => `id${++seq}`,
    {},
    () => codes.shift()!,
  );
});

async function groupWith(...members: string[]) {
  const g = await coaching.createGroup('coach', { name: 'CLB Thủ Đức' }, T0);
  if (!g.ok) throw new Error(g.message);
  for (const m of members) expect(await coaching.join(m, { code: g.group.inviteCode }, T0)).toMatchObject({ ok: true });
  return g.group;
}

describe('coach groups', () => {
  it('uses the Vietnam calendar day', () => {
    expect(vietnamToday(Date.UTC(2026, 11, 13, 17, 30))).toBe('2026-12-14'); // 00:30 in Vietnam
  });

  it('creates a group with an invite code; a code typed in lower case with spaces still works', async () => {
    const g = await coaching.createGroup('coach', { name: '  CLB Thủ Đức ' }, T0);
    expect(g).toMatchObject({ ok: true, group: { name: 'CLB Thủ Đức', inviteCode: 'AAAAAAAA', memberCount: 0 } });
    expect(await coaching.previewCode('lan', 'aaaa aaaa', T0)).toEqual({
      ok: true,
      group: { name: 'CLB Thủ Đức', coachName: 'Thầy Long', memberCount: 0, joined: false, isCoach: false },
    });
    expect(await coaching.join('lan', { code: 'aaaa-aaaa' }, T0)).toMatchObject({ ok: true, group: { coachName: 'Thầy Long' } });
    expect(await coaching.join('lan', { code: 'AAAAAAAA' }, T0 + 1)).toMatchObject({ ok: true, group: { joinedAt: T0 } }); // twice is fine
    expect(await coaching.join('coach', { code: 'AAAAAAAA' }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await coaching.myGroups('lan')).toMatchObject({ ok: true, groups: [{ name: 'CLB Thủ Đức', coachName: 'Thầy Long' }] });
  });

  it('a renewed code replaces the old one', async () => {
    const g = await groupWith();
    expect(await coaching.renewCode('coach', g.id, T0)).toMatchObject({ ok: true, group: { inviteCode: 'BBBBBBBB' } });
    expect(await coaching.join('lan', { code: 'AAAAAAAA' }, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await coaching.join('lan', { code: 'BBBBBBBB' }, T0)).toMatchObject({ ok: true });
  });

  it('stops guessing codes after 20 wrong tries in an hour', async () => {
    await groupWith();
    for (let i = 0; i < 20; i++) expect(await coaching.join('lan', { code: 'ZZZZZZZZ' }, T0 + i)).toMatchObject({ error: 'NOT_FOUND' });
    expect(await coaching.join('lan', { code: 'AAAAAAAA' }, T0 + 30)).toMatchObject({ ok: false, error: 'TOO_MANY_TRIES' });
    expect(await coaching.join('lan', { code: 'AAAAAAAA' }, T0 + 3_600_001)).toMatchObject({ ok: true });
  });
});

describe('plans', () => {
  it('gives a pasted week to the whole group; each member sees it with the group and coach names', async () => {
    const g = await groupWith('lan', 'minh');
    const plan = await coaching.assignPlan('coach', g.id, { days: week }, T0);
    expect(plan.ok && plan.assignments.map((a) => [a.date, a.title, a.plannedKm, a.targets.length])).toEqual([
      ['2026-12-14', 'Nghỉ', 0, 2],
      ['2026-12-15', 'Interval', 10, 2],
      ['2026-12-20', 'Chạy dài', 16, 2],
    ]);
    const lan = await coaching.assignedTo('lan', '2026-12-14', '2026-12-20');
    expect(lan.map((w) => [w.date, w.title, w.status, w.group.name, w.group.coachName])).toEqual([
      ['2026-12-14', 'Nghỉ', 'PLANNED', 'CLB Thủ Đức', 'Thầy Long'],
      ['2026-12-15', 'Interval', 'PLANNED', 'CLB Thủ Đức', 'Thầy Long'],
      ['2026-12-20', 'Chạy dài', 'PLANNED', 'CLB Thủ Đức', 'Thầy Long'],
    ]);
  });

  it('refuses a bad day with its date in the message, and gives nothing', async () => {
    const g = await groupWith('lan');
    const r = await coaching.assignPlan('coach', g.id, { days: [week[0], { date: '2026-12-16', title: '', detail: '' }] }, T0);
    expect(r).toEqual({ ok: false, error: 'INVALID_INPUT', message: 'Ngày 2026-12-16: Thiếu tên bài.' });
    expect(await coaching.assignedTo('lan', '2026-12-01', '2026-12-31')).toEqual([]);
    expect(await coaching.assignPlan('coach', g.id, { days: [{ ...week[0], plannedKm: 201 }] }, T0)).toMatchObject({ ok: false });
  });

  it('gives to chosen members only, and only to members', async () => {
    const g = await groupWith('lan', 'minh');
    expect(await coaching.assignPlan('coach', g.id, { days: [week[1]], runnerIds: ['other'] }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await coaching.assignPlan('coach', g.id, { days: [week[1]], runnerIds: ['minh'] }, T0)).toMatchObject({ ok: true });
    expect(await coaching.assignedTo('lan', '2026-12-01', '2026-12-31')).toEqual([]);
    expect(await coaching.assignedTo('minh', '2026-12-01', '2026-12-31')).toHaveLength(1);
  });

  it('replace swaps the workouts already on those days', async () => {
    const g = await groupWith('lan');
    await coaching.assignPlan('coach', g.id, { days: week }, T0);
    await coaching.assignPlan('coach', g.id, { days: [{ date: '2026-12-15', title: 'Tempo', detail: '6 km @5:00', plannedKm: 8 }], replace: true }, T0 + 1);
    expect((await coaching.assignedTo('lan', '2026-12-14', '2026-12-20')).map((w) => w.title)).toEqual(['Nghỉ', 'Tempo', 'Chạy dài']);
  });

  it('someone joining later gets the group workouts from today on, not the past ones', async () => {
    const g = await groupWith('lan');
    await coaching.assignPlan('coach', g.id, { days: week }, T0);
    await coaching.join('minh', { code: g.inviteCode }, Date.UTC(2026, 11, 15, 3)); // Tuesday
    expect((await coaching.assignedTo('minh', '2026-12-01', '2026-12-31')).map((w) => w.date)).toEqual(['2026-12-15', '2026-12-20']);
  });

  it('the coach edits a workout and members see it; their status stays', async () => {
    const g = await groupWith('lan');
    const plan = await coaching.assignPlan('coach', g.id, { days: [week[1]] }, T0);
    const id = plan.ok ? plan.assignments[0]!.id : '';
    await coaching.updateMyStatus('lan', id, { status: 'DONE' }, T0 + 1);
    expect(await coaching.updateAssignment('coach', id, { detail: '8×800 m @4:20', plannedKm: null }, T0 + 2)).toMatchObject({ ok: true });
    const [w] = await coaching.assignedTo('lan', '2026-12-15', '2026-12-15');
    expect(w).toMatchObject({ detail: '8×800 m @4:20', status: 'DONE' });
    expect(w!.plannedKm).toBeUndefined();
  });

  it('copies a week to the next one for the same people', async () => {
    const g = await groupWith('lan');
    await coaching.assignPlan('coach', g.id, { days: week }, T0);
    expect(await coaching.copyWeek('coach', g.id, { fromMonday: '2026-12-14', toMonday: '2026-12-16' }, T0)).toMatchObject({ ok: false });
    const r = await coaching.copyWeek('coach', g.id, { fromMonday: '2026-12-14', toMonday: '2026-12-21' }, T0 + 1);
    expect(r.ok && r.assignments.map((a) => [a.date, a.title])).toEqual([
      ['2026-12-21', 'Nghỉ'],
      ['2026-12-22', 'Interval'],
      ['2026-12-27', 'Chạy dài'],
    ]);
    expect(await coaching.assignedTo('lan', '2026-12-21', '2026-12-27')).toHaveLength(3);
  });
});

describe('members: mark and reply only', () => {
  it('marks done with feedback; cannot change the content', async () => {
    const g = await groupWith('lan');
    const plan = await coaching.assignPlan('coach', g.id, { days: [week[1]] }, T0);
    const id = plan.ok ? plan.assignments[0]!.id : '';
    expect(await coaching.updateMyStatus('lan', id, { status: 'DONE', feedback: ' Km 5 hơi đuối ' }, T0 + 1)).toEqual({ ok: true, status: 'DONE', feedback: 'Km 5 hơi đuối' });
    expect(await coaching.updateMyStatus('lan', id, { title: 'Nghỉ' }, T0 + 2)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await coaching.updateMyStatus('lan', id, { status: 'LATER' }, T0 + 2)).toMatchObject({ ok: false });
    expect(await coaching.updateMyStatus('lan', id, { feedback: 'x'.repeat(301) }, T0 + 2)).toMatchObject({ ok: false });
    expect(await coaching.updateAssignment('lan', id, { title: 'Nghỉ' }, T0 + 2)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await coaching.deleteAssignment('lan', id)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    const detail = await coaching.groupDetail('coach', g.id, '2026-12-14', '2026-12-20');
    expect(detail.ok && detail.assignments[0]!.targets).toEqual([{ runnerId: 'lan', status: 'DONE', feedback: 'Km 5 hơi đuối', statusAt: T0 + 1 }]);
  });

  it('leaving, or being removed, takes away the workouts and the coach no longer sees the status', async () => {
    const g = await groupWith('lan', 'minh');
    const plan = await coaching.assignPlan('coach', g.id, { days: week }, T0);
    const id = plan.ok ? plan.assignments[1]!.id : '';
    await coaching.updateMyStatus('lan', id, { status: 'DONE' }, T0 + 1);
    expect(await coaching.leave('lan', g.id)).toEqual({ ok: true });
    expect(await coaching.assignedTo('lan', '2026-12-01', '2026-12-31')).toEqual([]);
    expect(await coaching.removeMember('coach', g.id, 'minh')).toEqual({ ok: true });
    expect(await coaching.assignedTo('minh', '2026-12-01', '2026-12-31')).toEqual([]);
    const detail = await coaching.groupDetail('coach', g.id, '2026-12-14', '2026-12-20');
    expect(detail.ok && detail.members).toEqual([]);
    expect(detail.ok && detail.assignments.every((a) => a.targets.length === 0)).toBe(true);
  });

  it('deleting accounts: a coach takes the group away, a member takes their rows away', async () => {
    const g = await groupWith('lan');
    await coaching.assignPlan('coach', g.id, { days: week }, T0);
    await coaching.deleteAllOf('lan');
    expect(await coaching.groupDetail('coach', g.id, '2026-12-14', '2026-12-20')).toMatchObject({ ok: true, members: [] });
    await coaching.join('minh', { code: g.inviteCode }, T0);
    await coaching.deleteAllOf('coach');
    expect(await coaching.myGroups('minh')).toEqual({ ok: true, groups: [] });
    expect(await coaching.assignedTo('minh', '2026-12-01', '2026-12-31')).toEqual([]);
  });
});

describe('coach notifications: replies newer than what the phone saw', () => {
  it('lists a new reply once, with names but no email; changing only the status does not repeat it', async () => {
    const g = await groupWith('lan', 'minh');
    const plan = await coaching.assignPlan('coach', g.id, { days: week }, T0);
    const id = plan.ok ? plan.assignments[1]!.id : '';
    expect(await coaching.coachFeedback('coach', undefined, T0)).toEqual({ ok: true, items: [], now: T0 });
    await coaching.updateMyStatus('lan', id, { status: 'DONE' }, T0 + 1);
    expect(await coaching.coachFeedback('coach', '0', T0 + 2)).toMatchObject({ items: [] });
    await coaching.updateMyStatus('lan', id, { status: 'DONE', feedback: 'Km 5 hơi đuối' }, T0 + 10);
    expect(await coaching.coachFeedback('coach', String(T0), T0 + 11)).toEqual({
      ok: true,
      now: T0 + 11,
      items: [{
        assignmentId: id, groupId: g.id, groupName: 'CLB Thủ Đức', date: '2026-12-15', title: 'Interval',
        runnerId: 'lan', runnerName: 'Lan', status: 'DONE', feedback: 'Km 5 hơi đuối', feedbackAt: T0 + 10,
      }],
    });
    expect(await coaching.coachFeedback('coach', String(T0 + 10), T0 + 12)).toMatchObject({ items: [] });
    // Same text again, or a status change only: no new notification.
    await coaching.updateMyStatus('lan', id, { status: 'SKIPPED', feedback: 'Km 5 hơi đuối' }, T0 + 20);
    expect(await coaching.coachFeedback('coach', String(T0 + 10), T0 + 21)).toMatchObject({ items: [] });
    // A new text is new; clearing it is not.
    await coaching.updateMyStatus('minh', id, { feedback: 'Xong, chân ổn' }, T0 + 30);
    await coaching.updateMyStatus('lan', id, { feedback: '' }, T0 + 31);
    const after = await coaching.coachFeedback('coach', String(T0 + 10), T0 + 32);
    expect(after.ok && after.items.map((i) => [i.runnerName, i.feedback])).toEqual([['Minh', 'Xong, chân ổn']]);
  });

  it('only the coach of the group sees replies; members who left are gone', async () => {
    const g = await groupWith('lan', 'minh');
    const plan = await coaching.assignPlan('coach', g.id, { days: week }, T0);
    const id = plan.ok ? plan.assignments[1]!.id : '';
    await coaching.updateMyStatus('lan', id, { feedback: 'Ổn' }, T0 + 1);
    await coaching.updateMyStatus('minh', id, { feedback: 'Mệt' }, T0 + 2);
    for (const who of ['lan', 'minh', 'other']) expect(await coaching.coachFeedback(who, '0', T0 + 3)).toMatchObject({ ok: true, items: [] });
    await coaching.leave('minh', g.id);
    const left = await coaching.coachFeedback('coach', '0', T0 + 3);
    expect(left.ok && left.items.map((i) => i.runnerId)).toEqual(['lan']);
    expect(await coaching.coachFeedback('coach', 'abc', T0 + 3)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
  });
});
