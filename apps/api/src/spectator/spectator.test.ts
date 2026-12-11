import { beforeEach, describe, expect, it } from 'vitest';
import { InMemorySessionRepository, SessionsService } from '../sessions/index.js';
import { InMemoryShareLinkRepository, ShareLinksService } from '../share-links/index.js';
import { SessionsCleaner } from '../sessions/sessions-cleaner.js';
import { SpectatorService } from './spectator.service.js';

const HOUR = 3_600_000;
const T0 = 1_800_000_000_000;
const route = {
  name: 'Tuyến thử',
  points: [{ lat: 21, lon: 105, ele: 10 }, { lat: 21.001, lon: 105, ele: 12 }, { lat: 21.002, lon: 105, ele: 15 }],
  elevationSource: 'GPX',
};
const checkpoints = [
  { id: 'c1', name: 'Nước 1', type: 'WATER_STATION', distanceMeters: 100, lat: 21.0009, lon: 105, dataSource: 'ROUTE' },
];
const startBody = { raceName: 'Giải thử', route, checkpoints };

let sessions: SessionsService;
let links: ShareLinksService;
let spectator: SpectatorService;
let names: Map<string, string>;
let seq = 0;

beforeEach(() => {
  seq = 0;
  names = new Map([['runnerA', 'Hùng'], ['runnerB', 'Lan']]);
  sessions = new SessionsService(new InMemorySessionRepository(), () => `s${++seq}`);
  links = new ShareLinksService(new InMemoryShareLinkRepository(), sessions, () => `l${++seq}`);
  spectator = new SpectatorService(links, sessions, async (id) => names.get(id));
});

async function startSession(runner = 'runnerA', at = T0) {
  const r = await sessions.start(runner, startBody, at);
  if (!r.ok) throw new Error(r.message);
  return r.session.id;
}
async function linkFor(runner: string, scope: Parameters<ShareLinksService['createLink']>[1], at = T0) {
  const r = await links.createLink(runner, scope, at);
  if (!r.ok) throw new Error(r.message);
  return r;
}

describe('sessions: start, update, end', () => {
  it('starts a session and keeps only known fields', async () => {
    const dirty = { ...startBody, secret: 'x', route: { ...route, points: route.points.map((p) => ({ ...p, hr: 150 })) } };
    const r = await sessions.start('runnerA', dirty, T0);
    expect(r).toMatchObject({ ok: true, session: { status: 'LIVE', raceName: 'Giải thử' } });
    if (!r.ok) return;
    const stored = await sessions.getRecord(r.session.id);
    expect(JSON.stringify(stored)).not.toContain('secret');
    expect(JSON.stringify(stored)).not.toContain('"hr"');
  });

  it('rejects a bad route with a specific message', async () => {
    const r = await sessions.start('runnerA', { route: { ...route, points: [{ lat: 91, lon: 105 }, { lat: 21, lon: 105 }] } }, T0);
    expect(r).toMatchObject({ ok: false, error: 'INVALID_INPUT', message: 'Điểm thứ 1 của tuyến có tọa độ không hợp lệ.' });
  });

  it('allows one live session per Runner only', async () => {
    await startSession();
    expect(await sessions.start('runnerA', startBody, T0 + 1)).toMatchObject({ ok: false, error: 'ALREADY_LIVE' });
    expect(await sessions.start('runnerB', startBody, T0 + 1)).toMatchObject({ ok: true });
  });

  it('appends samples and replaces the live state; missing GPS-lost clears it', async () => {
    const id = await startSession();
    await sessions.update('runnerA', id, {
      samples: [{ time: T0 + 1000, progressMeters: 10 }],
      match: { status: 'ON_ROUTE', confidence: { value: 0.9, level: 'HIGH' } },
      lastFix: { lat: 21, lon: 105, time: T0 + 1000 },
      gpsLostSinceMs: T0 + 500,
    }, T0 + 1000);
    await sessions.update('runnerA', id, { samples: [{ time: T0 + 2000, progressMeters: 25 }], match: { status: 'ON_ROUTE' } }, T0 + 2000);
    const rec = await sessions.getRecord(id);
    expect(rec?.samples).toHaveLength(2);
    expect(rec?.gpsLostSinceMs).toBeUndefined();
    expect(rec?.lastFix).toBeUndefined();
    expect(rec?.lastUpdateAt).toBe(T0 + 2000);
  });

  it('refuses progress that goes backwards or time that goes the wrong way (rule 3), keeping old data', async () => {
    const id = await startSession();
    await sessions.update('runnerA', id, { samples: [{ time: T0 + 1000, progressMeters: 50 }] }, T0 + 1000);
    expect(await sessions.update('runnerA', id, { samples: [{ time: T0 + 2000, progressMeters: 40 }] }, T0 + 2000)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    // Inside one upload, time must increase.
    expect(await sessions.update('runnerA', id, { samples: [{ time: T0 + 4000, progressMeters: 60 }, { time: T0 + 3000, progressMeters: 70 }] }, T0 + 4000)).toMatchObject({ ok: false });
    // A bad sample refuses the whole upload: the good one before it is not stored either.
    expect(await sessions.update('runnerA', id, { samples: [{ time: T0 + 2000, progressMeters: 60 }, { time: T0 + 3000, progressMeters: 55 }] }, T0 + 4000)).toMatchObject({ ok: false });
    expect((await sessions.getRecord(id))?.samples).toHaveLength(1);
  });

  it('sending the same samples again is safe: the phone retries after a lost reply', async () => {
    const id = await startSession();
    const batch = [{ time: T0 + 1000, progressMeters: 10 }, { time: T0 + 2000, progressMeters: 20 }];
    await sessions.update('runnerA', id, { samples: batch }, T0 + 2000);
    // Same batch again, and a batch that overlaps the old one and adds a new sample.
    expect(await sessions.update('runnerA', id, { samples: batch }, T0 + 2500)).toMatchObject({ ok: true });
    expect(await sessions.update('runnerA', id, { samples: [...batch, { time: T0 + 3000, progressMeters: 30 }] }, T0 + 3000)).toMatchObject({ ok: true });
    expect((await sessions.getRecord(id))?.samples).toEqual([...batch, { time: T0 + 3000, progressMeters: 30 }]);
  });

  it('another Runner cannot update or end it, and gets "not found"', async () => {
    const id = await startSession();
    expect(await sessions.update('runnerB', id, { samples: [] }, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await sessions.end('runnerB', id, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
  });

  it('ends once, keeps the first end time, and refuses updates afterwards', async () => {
    const id = await startSession();
    await sessions.end('runnerA', id, T0 + HOUR);
    expect(await sessions.end('runnerA', id, T0 + 2 * HOUR)).toMatchObject({ ok: true, session: { endedAt: T0 + HOUR, status: 'ENDED' } });
    expect(await sessions.update('runnerA', id, { samples: [] }, T0 + 3 * HOUR)).toMatchObject({ ok: false, error: 'ENDED' });
  });

  it('caps stored samples', async () => {
    const small = new SessionsService(new InMemorySessionRepository(), () => 'x1', { maxSamplesStored: 2 });
    const r = await small.start('runnerA', startBody, T0);
    if (!r.ok) throw new Error('start');
    const samples = [1, 2, 3].map((i) => ({ time: T0 + i, progressMeters: i }));
    expect(await small.update('runnerA', 'x1', { samples }, T0)).toMatchObject({ ok: false });
  });
});

describe('sessions: Runner confirms checkpoints (CONFIRMED)', () => {
  it('FR-050: confirming marks only that checkpoint, the spectator snapshot shows it, and it is safe to repeat', async () => {
    const id = await startSession();
    const first = await sessions.confirmCheckpoint('runnerA', id, 'c1', {}, T0 + 1000);
    expect(first).toMatchObject({ ok: true, checkpoint: { id: 'c1', confirmed: true, confirmedAt: T0 + 1000 } });
    const again = await sessions.confirmCheckpoint('runnerA', id, 'c1', {}, T0 + 9000);
    expect(again).toMatchObject({ ok: true, checkpoint: { confirmedAt: T0 + 1000 } });
    const link = await linkFor('runnerA', { kind: 'SESSION', sessionId: id });
    const snap = await spectator.snapshotForToken(link.token, T0 + 2000);
    expect(snap).toMatchObject({ ok: true, snapshot: { checkpoints: [{ id: 'c1', confirmed: true }] } });
  });

  it('accepts the phone\'s own time (confirmed offline), but not one before the start or far in the future', async () => {
    const id = await startSession();
    expect(await sessions.confirmCheckpoint('runnerA', id, 'c1', { confirmedAt: T0 - 5 }, T0 + 1000)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await sessions.confirmCheckpoint('runnerA', id, 'c1', { confirmedAt: T0 + 10 * 60_000 }, T0 + 1000)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await sessions.confirmCheckpoint('runnerA', id, 'c1', { confirmedAt: 'x' }, T0 + 1000)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await sessions.confirmCheckpoint('runnerA', id, 'c1', { confirmedAt: T0 + 500 }, T0 + 1000)).toMatchObject({ ok: true, checkpoint: { confirmedAt: T0 + 500 } });
  });

  it('can be undone; unknown checkpoint, other Runner and ended session are refused', async () => {
    const id = await startSession();
    await sessions.confirmCheckpoint('runnerA', id, 'c1', {}, T0 + 1000);
    const undone = await sessions.clearCheckpointConfirmation('runnerA', id, 'c1', T0 + 2000);
    expect(undone).toMatchObject({ ok: true });
    expect(undone.ok && undone.checkpoint.confirmed).toBeUndefined();
    expect(await sessions.confirmCheckpoint('runnerA', id, 'nope', {}, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await sessions.confirmCheckpoint('runnerB', id, 'c1', {}, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    await sessions.end('runnerA', id, T0 + 3000);
    expect(await sessions.confirmCheckpoint('runnerA', id, 'c1', {}, T0 + 4000)).toMatchObject({ ok: false, error: 'ENDED' });
  });
});

describe('spectator: GET /spectator/:token rules', () => {
  it('a session link returns a snapshot with the display name, route and checkpoints', async () => {
    const id = await startSession();
    await sessions.update('runnerA', id, { samples: [{ time: T0 + 1000, progressMeters: 30 }], lastFix: { lat: 21, lon: 105, time: T0 + 1000 } }, T0 + 1000);
    const { token } = await linkFor('runnerA', { kind: 'SESSION', sessionId: id });
    const r = await spectator.snapshotForToken(token, T0 + 2000);
    expect(r).toMatchObject({ ok: true, snapshot: { runnerName: 'Hùng', raceName: 'Giải thử', status: 'LIVE', asOf: T0 + 1000 } });
    if (!r.ok) return;
    expect(r.snapshot.samples).toHaveLength(1);
    expect(r.snapshot.checkpoints[0]?.name).toBe('Nước 1');
    const text = JSON.stringify(r.snapshot);
    expect(text).not.toContain('runnerA');
    expect(text).not.toContain('@');
  });

  it('an "all sessions" link follows the live session, else the latest ended one', async () => {
    const { token } = await linkFor('runnerA', { kind: 'ALL_SESSIONS' });
    expect(await spectator.snapshotForToken(token, T0)).toMatchObject({ ok: false });
    const first = await startSession('runnerA', T0);
    await sessions.end('runnerA', first, T0 + HOUR);
    expect(await spectator.snapshotForToken(token, T0 + HOUR + 1)).toMatchObject({ ok: true, snapshot: { status: 'ENDED' } });
    await startSession('runnerA', T0 + 2 * HOUR);
    expect(await spectator.snapshotForToken(token, T0 + 2 * HOUR + 1)).toMatchObject({ ok: true, snapshot: { status: 'LIVE', startedAt: T0 + 2 * HOUR } });
  });

  it('a session link does not open the Runner\'s other sessions', async () => {
    const first = await startSession();
    const { token } = await linkFor('runnerA', { kind: 'SESSION', sessionId: first });
    await sessions.end('runnerA', first, T0 + HOUR);
    const second = await startSession('runnerA', T0 + 2 * HOUR);
    const r = await spectator.snapshotForToken(token, T0 + 2 * HOUR);
    expect(r).toMatchObject({ ok: true, snapshot: { startedAt: T0 } });
    expect(second).not.toBe(first);
  });

  it('stops 24 h after the session ended', async () => {
    const id = await startSession();
    const { token } = await linkFor('runnerA', { kind: 'SESSION', sessionId: id });
    await sessions.end('runnerA', id, T0 + HOUR);
    expect(await spectator.snapshotForToken(token, T0 + 25 * HOUR)).toMatchObject({ ok: true });
    expect(await spectator.snapshotForToken(token, T0 + 25 * HOUR + 1)).toMatchObject({ ok: false });
  });

  it('a revoked link and an unknown token get the same answer', async () => {
    const id = await startSession();
    const { token, link } = await linkFor('runnerA', { kind: 'SESSION', sessionId: id });
    await links.revokeLink('runnerA', link.id, T0 + 10);
    const revoked = await spectator.snapshotForToken(token, T0 + 20);
    const unknown = await spectator.snapshotForToken('not-a-token', T0 + 20);
    expect(revoked).toEqual(unknown);
    expect(revoked).toEqual({ ok: false, message: 'Liên kết không còn hiệu lực hoặc không hợp lệ.' });
  });

  it('a regenerated link replaces the old one', async () => {
    const id = await startSession();
    const { token, link } = await linkFor('runnerA', { kind: 'SESSION', sessionId: id });
    const next = await links.regenerateLink('runnerA', link.id, T0 + 10);
    if (!next.ok) throw new Error('regen');
    expect(await spectator.snapshotForToken(token, T0 + 20)).toMatchObject({ ok: false });
    expect(await spectator.snapshotForToken(next.token, T0 + 20)).toMatchObject({ ok: true });
  });

  it('a Runner cannot link to someone else\'s session', async () => {
    const id = await startSession('runnerA');
    expect(await links.createLink('runnerB', { kind: 'SESSION', sessionId: id }, T0)).toMatchObject({ ok: false });
  });

  it('fails when the account no longer exists', async () => {
    const id = await startSession();
    const { token } = await linkFor('runnerA', { kind: 'SESSION', sessionId: id });
    names.delete('runnerA');
    expect(await spectator.snapshotForToken(token, T0)).toMatchObject({ ok: false });
  });

  it('account deletion erases sessions (cleaner)', async () => {
    const id = await startSession();
    await new SessionsCleaner(sessions).deleteAllDataOf('runnerA');
    expect(await sessions.getRecord(id)).toBeUndefined();
  });
});
