import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryRaceRepository } from '../races/in-memory.js';
import { RacesService } from '../races/races.service.js';
import { InMemorySessionRepository, SessionsService } from '../sessions/index.js';
import { InMemoryShareLinkRepository, ShareLinksService } from '../share-links/index.js';
import { SpectatorService } from '../spectator/spectator.service.js';
import { InMemoryMessageRepository } from './in-memory.js';
import { MessagesCleaner } from './index.js';
import { MessagesService } from './messages.service.js';

const HOUR = 3_600_000;
const T0 = 1_800_000_000_000;
const GUN = T0 + 48 * HOUR;
const route = {
  name: 'Tuyến thử',
  points: [{ lat: 21, lon: 105, ele: 10 }, { lat: 21.001, lon: 105, ele: 12 }, { lat: 21.002, lon: 105, ele: 15 }],
  elevationSource: 'GPX',
};
const checkpoints = [{ id: 'c1', name: 'Nước 1', type: 'WATER_STATION', distanceMeters: 100, lat: 21.0009, lon: 105, dataSource: 'ROUTE' }];
const RUN_ID = '0b9f5f3c-1c1e-4f63-9a51-0f7a6d1c2b3e';
const KEY_A = 'a'.repeat(40);
const KEY_B = 'b'.repeat(40);

let sessions: SessionsService;
let races: RacesService;
let links: ShareLinksService;
let messages: MessagesService;
let repo: InMemoryMessageRepository;
let raceId: string;
let token: string;
let seq = 0;

beforeEach(async () => {
  seq = 0;
  const raceRepo = new InMemoryRaceRepository();
  sessions = new SessionsService(new InMemorySessionRepository(), () => `s${++seq}`);
  links = new ShareLinksService(new InMemoryShareLinkRepository(), sessions, () => `l${++seq}`, {}, {
    getRaceOwner: async (id) => (await raceRepo.findById(id))?.runnerId,
  });
  races = new RacesService(raceRepo, sessions, links, () => `r${++seq}`);
  const resolver = new SpectatorService(links, sessions, async () => 'Hùng', races);
  repo = new InMemoryMessageRepository();
  messages = new MessagesService(repo, (t, n) => resolver.resolveTarget(t, n), races, sessions, () => `m${++seq}`);
  races.onDelete((id) => messages.deleteForRace(id));
  sessions.onDelete((id) => messages.deleteForSession(id));

  const race = await races.create('runnerA', { name: 'HCMC Marathon', scheduledStartAt: GUN, route, checkpoints }, T0);
  if (!race.ok) throw new Error(race.message);
  raceId = race.race.id;
  const link = await links.createLink('runnerA', { kind: 'RACE', raceId }, T0);
  if (!link.ok) throw new Error(link.message);
  token = link.token;
});

const km = (meters: number) => ({ kind: 'KM', meters });
async function schedule(text: string, key = KEY_A, trigger: unknown = km(100), at = T0 + 1) {
  const r = await messages.postFromSpectator(token, key, { text, authorName: 'Mẹ', trigger }, at);
  if (!r.ok) throw new Error(r.message);
  return r.message.id;
}
async function startRace() {
  const r = await races.start('runnerA', raceId, { sessionId: RUN_ID, startedAt: GUN, startedBy: 'MANUAL' }, GUN);
  if (!r.ok) throw new Error(r.message);
}

describe('FR-064 scheduled messages', () => {
  it('a spectator writes before the start and sees only their own messages', async () => {
    await schedule('Cố lên con!');
    await schedule('Km 0,1 rồi', KEY_B);
    const view = await messages.viewForSpectator(token, KEY_A, T0 + 2);
    expect(view).toMatchObject({ ok: true, view: { canSchedule: true, canSendNow: false, scheduledLeft: 9 } });
    if (view.ok) expect(view.view.mine.map((m) => m.text)).toEqual(['Cố lên con!']);
  });

  it('checks text, key and trigger', async () => {
    const post = (body: unknown, key = KEY_A) => messages.postFromSpectator(token, key, body, T0);
    expect(await post({ text: ' ', trigger: km(100) })).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await post({ text: 'x'.repeat(201), trigger: km(100) })).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await post({ text: 'ok', trigger: km(100) }, 'short')).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await post({ text: 'ok', trigger: km(0) })).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await post({ text: 'ok', trigger: { kind: 'CHECKPOINT', checkpointId: 'nope' } })).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await post({ text: 'ok', trigger: { kind: 'CHECKPOINT', checkpointId: 'c1' } })).toMatchObject({ ok: true });
    expect(await post({ text: 'ok', trigger: { kind: 'ELAPSED', ms: 30 * 60_000 } })).toMatchObject({ ok: true });
  });

  it('allows 10 per browser per race', async () => {
    for (let i = 0; i < 10; i++) await schedule(`Lời ${i}`);
    expect(await messages.postFromSpectator(token, KEY_A, { text: 'thêm', trigger: km(100) }, T0 + 2)).toMatchObject({ ok: false, error: 'LIMIT' });
    expect(await messages.postFromSpectator(token, KEY_B, { text: 'người khác', trigger: km(100) }, T0 + 2)).toMatchObject({ ok: true });
  });

  it('only the same browser edits or deletes, and only until the race is live', async () => {
    const id = await schedule('Cố lên');
    expect(await messages.editFromSpectator(token, KEY_B, id, { text: 'Sửa' }, T0 + 2)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await messages.editFromSpectator(token, KEY_A, id, { text: 'Sửa', trigger: km(200) }, T0 + 2)).toMatchObject({
      ok: true,
      message: { text: 'Sửa', trigger: { kind: 'KM', meters: 200 } },
    });
    expect(await messages.deleteFromSpectator(token, KEY_B, id, T0 + 3)).toMatchObject({ ok: false, error: 'NOT_FOUND' });

    await startRace();
    expect(await messages.editFromSpectator(token, KEY_A, id, { text: 'Muộn' }, GUN + 1)).toMatchObject({ ok: false, error: 'CLOSED' });
    expect(await messages.deleteFromSpectator(token, KEY_A, id, GUN + 1)).toMatchObject({ ok: false, error: 'CLOSED' });
    expect(await messages.postFromSpectator(token, KEY_A, { text: 'Muộn', trigger: km(100) }, GUN + 1)).toMatchObject({ ok: false, error: 'CLOSED' });
  });

  it('the Runner sees all, hides one; other Runners cannot', async () => {
    const id = await schedule('Cố lên');
    await schedule('Không hay', KEY_B);
    expect(await messages.setHidden('runnerB', id, { hidden: true }, T0 + 2)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await messages.setHidden('runnerA', id, { hidden: true }, T0 + 2)).toMatchObject({ ok: true, message: { hidden: true } });
    const list = await messages.listForRace('runnerA', raceId);
    expect(list).toMatchObject({ ok: true });
    if (list.ok) expect(list.messages.map((m) => [m.text, m.hidden])).toEqual([['Cố lên', true], ['Không hay', false]]);
    expect(await messages.listForRace('runnerB', raceId)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
  });

  it('never leaks the browser key or its hash', async () => {
    await schedule('Cố lên');
    const list = await messages.listForRace('runnerA', raceId);
    const view = await messages.viewForSpectator(token, KEY_A, T0 + 2);
    expect(JSON.stringify([list, view])).not.toMatch(/authorKeyHash|aaaaaaaa/);
  });

  it('a revoked link writes nothing', async () => {
    const all = await links.listLinks('runnerA');
    for (const l of all) await links.revokeLink('runnerA', l.id, T0);
    expect(await messages.postFromSpectator(token, KEY_A, { text: 'x', trigger: km(100) }, T0 + 1)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
  });
});

describe('FR-066 instant messages', () => {
  it('only while live, at most one per 30 s per browser; the phone fetches after a cursor', async () => {
    expect(await messages.postFromSpectator(token, KEY_A, { text: 'Sớm quá' }, T0)).toMatchObject({ ok: false, error: 'CLOSED' });
    await startRace();
    expect(await messages.viewForSpectator(token, KEY_A, GUN + 1)).toMatchObject({ ok: true, view: { canSchedule: false, canSendNow: true } });
    const first = await messages.postFromSpectator(token, KEY_A, { text: 'Cố lên!' }, GUN + 1000);
    expect(first).toMatchObject({ ok: true });
    expect(await messages.postFromSpectator(token, KEY_A, { text: 'Nữa' }, GUN + 11_000)).toMatchObject({ ok: false, error: 'TOO_SOON', message: 'Chờ 20 giây rồi gửi tiếp.' });
    expect(await messages.postFromSpectator(token, KEY_B, { text: 'Bố đây' }, GUN + 11_000)).toMatchObject({ ok: true });
    expect(await messages.postFromSpectator(token, KEY_A, { text: 'Nữa' }, GUN + 31_000)).toMatchObject({ ok: true });

    const all = await messages.instantForSession('runnerA', RUN_ID, undefined);
    expect(all.ok && all.messages.map((m) => m.text)).toEqual(['Cố lên!', 'Bố đây', 'Nữa']);
    const later = await messages.instantForSession('runnerA', RUN_ID, String(GUN + 11_000));
    expect(later.ok && later.messages.map((m) => m.text)).toEqual(['Nữa']);
    expect(await messages.instantForSession('runnerB', RUN_ID, undefined)).toMatchObject({ ok: false, error: 'NOT_FOUND' });

    if (first.ok) await messages.setHidden('runnerA', first.message.id, { hidden: true }, GUN + 40_000);
    const shown = await messages.instantForSession('runnerA', RUN_ID, undefined);
    expect(shown.ok && shown.messages.map((m) => m.text)).toEqual(['Bố đây', 'Nữa']);
  });

  it('closes when the run ends', async () => {
    await startRace();
    await sessions.end('runnerA', RUN_ID, GUN + HOUR);
    expect(await messages.postFromSpectator(token, KEY_A, { text: 'Muộn' }, GUN + HOUR + 1)).toMatchObject({ ok: false, error: 'CLOSED' });
  });
});

describe('FR-067 clean-up', () => {
  it('deleting the race deletes its messages and the run’s', async () => {
    await schedule('Cố lên');
    await startRace();
    await messages.postFromSpectator(token, KEY_A, { text: 'Tức thời' }, GUN + 1000);
    await sessions.end('runnerA', RUN_ID, GUN + HOUR);
    expect(await races.delete('runnerA', raceId, GUN + 2 * HOUR)).toMatchObject({ ok: true });
    expect(await repo.listByRace(raceId)).toEqual([]);
    expect(await repo.listBySession(RUN_ID)).toEqual([]);
  });

  it('deleting the account deletes every message to that Runner', async () => {
    await schedule('Cố lên');
    await new MessagesCleaner(messages).deleteAllDataOf('runnerA');
    expect(await repo.listByRace(raceId)).toEqual([]);
  });
});
