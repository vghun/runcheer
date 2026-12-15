import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryRaceRepository } from './races/in-memory.js';
import { RacesService } from './races/races.service.js';
import { InMemorySessionRepository, SessionsService } from './sessions/index.js';
import { InMemoryShareLinkRepository, ShareLinksService } from './share-links/index.js';
import { CoachingService, InMemoryCoachingRepository } from './coaching/index.js';
import { InMemoryTrainingRepository, TrainingService } from './training/index.js';
import { InMemorySignatureRepository, SignaturesService } from './signatures/index.js';
import { SpectatorService } from './spectator/spectator.service.js';

/**
 * Each Runner sees and changes only their own data; the server checks it on every call (owner decision
 * 13/12/2026). Another Runner always gets "not found", never a hint that the item exists.
 */
const HOUR = 3_600_000;
const T0 = 1_800_000_000_000;
const route = { name: 'Tuyến', points: [{ lat: 21, lon: 105, ele: 10 }, { lat: 21.001, lon: 105, ele: 12 }], elevationSource: 'GPX' };
const checkpoints = [{ id: 'c1', name: 'Nước', type: 'WATER_STATION', distanceMeters: 50, lat: 21.0005, lon: 105, dataSource: 'ROUTE' }];
const RUN_ID = '0b9f5f3c-1c1e-4f63-9a51-0f7a6d1c2b3e';

let sessions: SessionsService;
let links: ShareLinksService;
let races: RacesService;
let training: TrainingService;
let coaching: CoachingService;
let seq = 0;

beforeEach(() => {
  seq = 0;
  const raceRepo = new InMemoryRaceRepository();
  sessions = new SessionsService(new InMemorySessionRepository(), () => `s${++seq}`);
  links = new ShareLinksService(new InMemoryShareLinkRepository(), sessions, () => `l${++seq}`, {}, {
    getRaceOwner: async (id) => (await raceRepo.findById(id))?.runnerId,
  });
  races = new RacesService(raceRepo, sessions, links, () => `r${++seq}`);
  training = new TrainingService(new InMemoryTrainingRepository(), () => `w${++seq}`);
  coaching = new CoachingService(new InMemoryCoachingRepository(), async (id) => `Tên ${id}`, { record: async () => {}, since: async () => [] }, () => `g${++seq}`);
});

describe('authorization: Runner B cannot read, change or delete Runner A\'s data', () => {
  it('races', async () => {
    const created = await races.create('A', { name: 'Race A', scheduledStartAt: T0 + 48 * HOUR, route, checkpoints }, T0);
    if (!created.ok) throw new Error(created.message);
    const id = created.race.id;
    expect(await races.list('B')).toEqual([]);
    expect(await races.get('B', id)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await races.update('B', id, { name: 'Đổi tên' }, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await races.start('B', id, { sessionId: RUN_ID, startedAt: T0, startedBy: 'MANUAL' }, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await races.delete('B', id, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await races.get('A', id)).toMatchObject({ ok: true, race: { name: 'Race A' } });
  });

  it('runs (sessions) and checkpoint confirmations', async () => {
    const run = await sessions.start('A', { raceName: 'Chạy', route, checkpoints }, T0);
    if (!run.ok) throw new Error(run.message);
    const id = run.session.id;
    expect(await sessions.listForRunner('B')).toEqual([]);
    expect(await sessions.update('B', id, { samples: [{ time: T0 + 1, progressMeters: 1 }] }, T0 + 1)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await sessions.confirmCheckpoint('B', id, 'c1', {}, T0 + 2)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await sessions.end('B', id, T0 + 3)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    await sessions.end('A', id, T0 + 3);
    expect(await sessions.getResult('B', id)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await sessions.getResult('A', id)).toMatchObject({ ok: true, session: { id, status: 'ENDED' }, samples: [] });
    expect(await sessions.deleteSession('B', id)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await sessions.listForRunner('A')).toHaveLength(1);
  });

  it('signatures on the award, and replacing a run with a file', async () => {
    const resolver = new SpectatorService(links, sessions, async () => undefined, races);
    const signatures = new SignaturesService(new InMemorySignatureRepository(), (t, n) => resolver.resolveTarget(t, n), races, { record: async () => {}, since: async () => [] }, () => `x${++seq}`);
    const created = await races.create('A', { name: 'Giải A', scheduledStartAt: T0 + 48 * HOUR, route, checkpoints, kind: 'EVENT', eventDistance: '5K' }, T0);
    if (!created.ok) throw new Error(created.message);
    const link = await links.createLink('A', { kind: 'RACE', raceId: created.race.id }, T0);
    if (!link.ok) throw new Error('link');
    await signatures.signFromSpectator(link.token, 'k'.repeat(40), { strokes: [[[0, 0], [1, 1]]] }, T0 + 1);
    const own = await signatures.listForRace('A', created.race.id);
    if (!own.ok) throw new Error(own.message);
    expect(await signatures.listForRace('B', created.race.id)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await signatures.setHidden('B', own.signatures[0]!.id, { hidden: true }, T0 + 2)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await signatures.reorder('B', created.race.id, { ids: [own.signatures[0]!.id] })).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    // Another browser cannot delete a supporter's signature.
    expect(await signatures.deleteFromSpectator(link.token, 'z'.repeat(40), T0 + 3)).toMatchObject({ ok: false, error: 'NOT_FOUND' });

    const run = await sessions.start('A', { raceName: 'Chạy', route, checkpoints }, T0);
    if (!run.ok) throw new Error(run.message);
    await sessions.end('A', run.session.id, T0 + 3);
    expect(await sessions.replaceWithFile('B', run.session.id, { activity: {} }, T0 + 4)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
  });

  it('share links', async () => {
    const link = await links.createLink('A', { kind: 'ALL_SESSIONS' }, T0);
    if (!link.ok) throw new Error('link');
    expect(await links.listLinks('B')).toEqual([]);
    expect(await links.revokeLink('B', link.link.id, T0)).toMatchObject({ ok: false });
    expect(await links.regenerateLink('B', link.link.id, T0)).toMatchObject({ ok: false });
    expect(await links.deleteLink('B', link.link.id)).toMatchObject({ ok: false });
    expect(await links.listLinks('A')).toHaveLength(1);
  });

  it('training calendar', async () => {
    const created = await training.create('A', { date: '2026-12-15', type: 'EASY', distanceMeters: 8000 }, T0);
    if (!created.ok) throw new Error(created.message);
    const id = created.workout.id;
    expect(await training.list('B', '2026-12-01', '2026-12-31')).toEqual({ ok: true, workouts: [] });
    expect(await training.update('B', id, { status: 'DONE' }, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await training.delete('B', id)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    await training.deleteAllOf('B');
    const mine = await training.list('A', '2026-12-01', '2026-12-31');
    expect(mine.ok && mine.workouts).toMatchObject([{ id, status: 'PLANNED' }]);
  });

  it('coach groups: only the coach manages a group; a member sees only their own copy; the coach sees no own workouts', async () => {
    const g = await coaching.createGroup('A', { name: 'Nhóm A' }, T0);
    if (!g.ok) throw new Error(g.message);
    const gid = g.group.id;
    await coaching.join('M1', { code: g.group.inviteCode }, T0);
    await coaching.join('M2', { code: g.group.inviteCode }, T0);
    const plan = await coaching.assignPlan('A', gid, { days: [{ date: '2026-12-15', title: 'Interval', detail: '6×1 km' }] }, T0);
    if (!plan.ok) throw new Error(plan.message);
    const aid = plan.assignments[0]!.id;

    // Someone outside, and a member, cannot manage the group.
    for (const who of ['B', 'M1']) {
      expect(await coaching.listGroups(who)).toEqual({ ok: true, groups: [] });
      expect(await coaching.groupDetail(who, gid, '2026-12-01', '2026-12-31')).toMatchObject({ ok: false, error: 'NOT_FOUND' });
      expect(await coaching.renameGroup(who, gid, { name: 'X' }, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
      expect(await coaching.renewCode(who, gid, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
      expect(await coaching.assignPlan(who, gid, { days: [{ date: '2026-12-16', title: 'Nhẹ', detail: '' }] }, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
      expect(await coaching.copyWeek(who, gid, { fromMonday: '2026-12-14', toMonday: '2026-12-21' }, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
      expect(await coaching.updateAssignment(who, aid, { title: 'Nghỉ' }, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
      expect(await coaching.deleteAssignment(who, aid)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
      expect(await coaching.removeMember(who, gid, 'M2')).toMatchObject({ ok: false, error: 'NOT_FOUND' });
      expect(await coaching.deleteGroup(who, gid)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    }
    // B is not a member: no copy to mark, nothing to leave.
    expect(await coaching.updateMyStatus('B', aid, { status: 'DONE' }, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await coaching.leave('B', gid)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await coaching.assignedTo('B', '2026-12-01', '2026-12-31')).toEqual([]);

    // M1 marks; M2's copy is untouched and M2 cannot see M1's feedback.
    await coaching.updateMyStatus('M1', aid, { status: 'DONE', feedback: 'riêng tư' }, T0);
    const m2 = await coaching.assignedTo('M2', '2026-12-01', '2026-12-31');
    expect(m2).toMatchObject([{ id: aid, status: 'PLANNED' }]);
    expect(JSON.stringify(m2)).not.toContain('riêng tư');
    // Only the coach gets the reply as a notification.
    for (const who of ['B', 'M1', 'M2']) expect(await coaching.coachFeedback(who, '0', T0)).toMatchObject({ ok: true, items: [] });
    expect(await coaching.coachFeedback('A', '0', T0)).toMatchObject({ ok: true, items: [{ runnerId: 'M1', feedback: 'riêng tư' }] });

    // The coach's view holds names and statuses only: no emails, no own workouts of members.
    await training.create('M1', { date: '2026-12-15', type: 'EASY', distanceMeters: 5000, notes: 'bài riêng' }, T0);
    const detail = await coaching.groupDetail('A', gid, '2026-12-01', '2026-12-31');
    expect(JSON.stringify(detail)).not.toContain('bài riêng');
    expect(JSON.stringify(detail)).not.toContain('@');
  });
});
