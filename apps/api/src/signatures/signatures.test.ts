import { beforeEach, describe, expect, it } from 'vitest';
import { awardFor } from '../award/award.js';
import { InMemoryRaceRepository } from '../races/in-memory.js';
import { RacesService } from '../races/races.service.js';
import { InMemorySessionRepository, SessionsService } from '../sessions/index.js';
import { InMemoryShareLinkRepository, ShareLinksService } from '../share-links/index.js';
import { SpectatorService } from '../spectator/spectator.service.js';
import { InMemorySignatureRepository } from './in-memory.js';
import { SignaturesService } from './signatures.service.js';

const HOUR = 3_600_000;
const T0 = 1_800_000_000_000;
const GUN = T0 + 48 * HOUR;
/** About 222 m north. */
const route = { name: 'Tuyến', points: [{ lat: 21, lon: 105 }, { lat: 21.001, lon: 105 }, { lat: 21.002, lon: 105 }], elevationSource: 'NONE' };
const RUN_ID = '0b9f5f3c-1c1e-4f63-9a51-0f7a6d1c2b3e';
const KEY = 'k'.repeat(40);
const OTHER_KEY = 'o'.repeat(40);
const STROKES = [[[0.1, 0.2], [0.30004, 0.4]]];

let sessions: SessionsService;
let links: ShareLinksService;
let races: RacesService;
let signatures: SignaturesService;
let attempts: number[];
let seq = 0;

beforeEach(() => {
  seq = 0;
  attempts = [];
  const raceRepo = new InMemoryRaceRepository();
  sessions = new SessionsService(new InMemorySessionRepository(), () => `s${++seq}`);
  links = new ShareLinksService(new InMemoryShareLinkRepository(), sessions, () => `l${++seq}`, {}, { getRaceOwner: async (id) => (await raceRepo.findById(id))?.runnerId });
  races = new RacesService(raceRepo, sessions, links, () => `r${++seq}`);
  const resolver = new SpectatorService(links, sessions, async () => 'Hùng', races);
  signatures = new SignaturesService(
    new InMemorySignatureRepository(),
    (t, n) => resolver.resolveTarget(t, n),
    races,
    { record: async (_k, at) => void attempts.push(at), since: async (_k, since) => attempts.filter((t) => t >= since) },
    () => `x${++seq}`,
  );
});

async function race(extra: Record<string, unknown> = { kind: 'EVENT', eventDistance: '5K', bib: '1234' }, createdAt = T0) {
  const r = await races.create('A', { name: 'Giải', scheduledStartAt: GUN, route, checkpoints: [], ...extra }, createdAt);
  if (!r.ok) throw new Error(r.message);
  const link = await links.createLink('A', { kind: 'RACE', raceId: r.race.id }, createdAt);
  if (!link.ok) throw new Error('link');
  return { raceId: r.race.id, token: link.token };
}

describe('handwritten signatures from the cheer link', () => {
  it('signs a race, signing again replaces it, and the browser can delete its own', async () => {
    const { raceId, token } = await race();
    expect(await signatures.viewForSpectator(token, KEY, T0)).toMatchObject({ ok: true, view: { canSign: true, limits: { maxStrokes: 40 } } });
    expect(await signatures.signFromSpectator(token, KEY, { strokes: STROKES }, T0 + 1)).toMatchObject({ ok: true, signature: { strokes: [[[0.1, 0.2], [0.3, 0.4]]] } });
    await signatures.signFromSpectator(token, OTHER_KEY, { strokes: [[[0.5, 0.5]]] }, T0 + 2);
    await signatures.signFromSpectator(token, KEY, { strokes: [[[0.9, 0.9]]] }, T0 + 3);
    // Redrawn: still first on the award.
    expect(await signatures.forAward(raceId)).toEqual([{ strokes: [[[0.9, 0.9]]] }, { strokes: [[[0.5, 0.5]]] }]);
    expect(await signatures.viewForSpectator(token, KEY, T0 + 4)).toMatchObject({ view: { mine: { strokes: [[[0.9, 0.9]]] } } });
    expect(await signatures.deleteFromSpectator(token, KEY, T0 + 5)).toEqual({ ok: true });
    expect(await signatures.forAward(raceId)).toEqual([{ strokes: [[[0.5, 0.5]]] }]);
  });

  it('needs the browser key and a valid drawing', async () => {
    const { token } = await race();
    expect(await signatures.signFromSpectator(token, undefined, { strokes: STROKES }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    for (const strokes of [[], [[]], [[[0.1, 1.2]]], [[[0.1]]], 'x', Array.from({ length: 41 }, () => [[0, 0]])]) {
      expect(await signatures.signFromSpectator(token, KEY, { strokes }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    }
    const long = [Array.from({ length: 3001 }, (_, i) => [i / 3001, 0.5])];
    expect(await signatures.signFromSpectator(token, KEY, { strokes: long }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
  });

  it('takes a typed wish in a handwriting font, alone or with a drawn signature', async () => {
    const { raceId, token } = await race();
    expect(await signatures.signFromSpectator(token, KEY, { text: '  Cố lên\nem ơi! ', font: 'VIBES' }, T0)).toMatchObject({
      ok: true,
      signature: { strokes: [], text: 'Cố lên em ơi!', font: 'VIBES' },
    });
    await signatures.signFromSpectator(token, OTHER_KEY, { strokes: STROKES, text: 'Về đích nhé' }, T0 + 1);
    expect(await signatures.forAward(raceId)).toEqual([
      { strokes: [], text: 'Cố lên em ơi!', font: 'VIBES' },
      { strokes: [[[0.1, 0.2], [0.3, 0.4]]], text: 'Về đích nhé', font: 'DANCING' },
    ]);
    // Signing again with only a drawing drops the typed wish.
    await signatures.signFromSpectator(token, OTHER_KEY, { strokes: STROKES }, T0 + 2);
    expect((await signatures.forAward(raceId))[1]).toEqual({ strokes: [[[0.1, 0.2], [0.3, 0.4]]] });
    expect(await signatures.viewForSpectator(token, KEY, T0 + 3)).toMatchObject({ view: { mine: { text: 'Cố lên em ơi!', font: 'VIBES' }, limits: { maxText: 80 } } });
    for (const body of [{ text: '   ' }, { text: 'x'.repeat(81) }, { text: 'Hi', font: 'COMIC' }, { text: 5 }, {}]) {
      expect(await signatures.signFromSpectator(token, KEY, body, T0 + 4)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    }
  });

  it('is only for a race ("Giải chạy"), not a training run or an unclassified race', async () => {
    for (const extra of [{ kind: 'TRAINING' }, {}]) {
      const { token } = await race(extra);
      expect(await signatures.viewForSpectator(token, KEY, T0)).toMatchObject({ ok: true, view: { canSign: false } });
      expect(await signatures.signFromSpectator(token, KEY, { strokes: STROKES }, T0)).toMatchObject({ ok: false, error: 'CLOSED' });
    }
  });

  it('works with a link to all runs while the race is run, and stops when the link expires', async () => {
    const { raceId } = await race();
    const all = await links.createLink('A', { kind: 'ALL_SESSIONS' }, GUN);
    if (!all.ok) throw new Error('link');
    await races.start('A', raceId, { sessionId: RUN_ID, startedAt: GUN, startedBy: 'MANUAL' }, GUN);
    expect(await signatures.signFromSpectator(all.token, KEY, { strokes: STROKES }, GUN + HOUR)).toMatchObject({ ok: true });
    await sessions.end('A', RUN_ID, GUN + 2 * HOUR);
    // Until 24 h after the finish (the link's own rule), then never.
    expect(await signatures.signFromSpectator(all.token, OTHER_KEY, { strokes: STROKES }, GUN + 20 * HOUR)).toMatchObject({ ok: true });
    expect(await signatures.signFromSpectator(all.token, 'p'.repeat(40), { strokes: STROKES }, GUN + 27 * HOUR)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
  });

  it('limits redrawing per browser per hour', async () => {
    const { token } = await race();
    for (let i = 0; i < 10; i++) expect(await signatures.signFromSpectator(token, KEY, { strokes: STROKES }, T0 + i)).toMatchObject({ ok: true });
    expect(await signatures.signFromSpectator(token, KEY, { strokes: STROKES }, T0 + 11)).toMatchObject({ ok: false, error: 'TOO_SOON' });
    expect(await signatures.signFromSpectator(token, KEY, { strokes: STROKES }, T0 + HOUR + 20)).toMatchObject({ ok: true });
  });

  it('lets the Runner hide and order them; a stale order is refused', async () => {
    const { raceId, token } = await race();
    for (const [i, k] of [KEY, OTHER_KEY, 'p'.repeat(40)].entries()) await signatures.signFromSpectator(token, k, { strokes: [[[i / 10, 0]]] }, T0 + i);
    const listed = await signatures.listForRace('A', raceId);
    if (!listed.ok) throw new Error(listed.message);
    const [a, b, c] = listed.signatures.map((s) => s.id);
    expect(await signatures.reorder('A', raceId, { ids: [c, a, b] })).toMatchObject({ ok: true });
    await signatures.setHidden('A', a!, { hidden: true }, T0 + 9);
    expect(await signatures.forAward(raceId)).toEqual([{ strokes: [[[0.2, 0]]] }, { strokes: [[[0.1, 0]]] }]);
    expect(await signatures.reorder('A', raceId, { ids: [c, a] })).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await signatures.setHidden('A', a!, { hidden: 'yes' }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
  });

  it('goes with the race', async () => {
    const { raceId, token } = await race();
    races.onDelete((id) => signatures.deleteForRace(id));
    await signatures.signFromSpectator(token, KEY, { strokes: STROKES }, T0);
    await races.delete('A', raceId, T0 + 1);
    expect(await signatures.forAward(raceId)).toEqual([]);
  });
});

describe('the award (bằng khen)', () => {
  async function run(createdAt: number, progress: number, extra?: Record<string, unknown>) {
    const { raceId, token } = await race(extra, createdAt);
    await signatures.signFromSpectator(token, KEY, { strokes: STROKES }, createdAt + 1);
    await races.start('A', raceId, { sessionId: RUN_ID, startedAt: GUN, startedBy: 'AUTO_GPS' }, GUN);
    await sessions.update('A', RUN_ID, { samples: [{ time: GUN + 60_000, progressMeters: progress }] }, GUN + 60_000);
    return { raceId, record: async () => (await sessions.getRecord(RUN_ID))! };
  }
  const award = async (raceId: string, rec: Awaited<ReturnType<typeof sessions.getRecord>>) => awardFor(rec!, await races.getRecord(raceId), (id) => signatures.forAward(id));

  it('is issued for a race made the day before and run in full, with its signatures', async () => {
    const { raceId, record } = await run(T0, 215);
    expect(await award(raceId, await record())).toEqual({ eligible: false, reason: 'NOT_ENDED' });
    await sessions.end('A', RUN_ID, GUN + HOUR);
    expect(await award(raceId, await record())).toEqual({
      eligible: true,
      race: { name: 'Giải', eventDistance: '5K', bib: '1234' },
      signatures: [[[[0.1, 0.2], [0.3, 0.4]]]],
      cards: [{ strokes: [[[0.1, 0.2], [0.3, 0.4]]] }],
    });
  });

  it('says why not', async () => {
    let r = await run(T0, 150);
    await sessions.end('A', RUN_ID, GUN + HOUR);
    expect(await award(r.raceId, await r.record())).toEqual({ eligible: false, reason: 'INCOMPLETE' });

    beforeEachReset();
    r = await run(GUN - 2 * HOUR, 222);
    await sessions.end('A', RUN_ID, GUN + HOUR);
    expect(await award(r.raceId, await r.record())).toEqual({ eligible: false, reason: 'RACE_TOO_LATE' });

    beforeEachReset();
    r = await run(T0, 222, { kind: 'TRAINING' });
    await sessions.end('A', RUN_ID, GUN + HOUR);
    expect(await award(r.raceId, await r.record())).toEqual({ eligible: false, reason: 'NOT_EVENT' });
  });

  it('uses the real start, so moving the planned time does not help', async () => {
    // Made 2 h before the gun: planned time pushed 2 days later, but the run started at the gun.
    const { raceId } = await race({ kind: 'EVENT', eventDistance: '10K' }, GUN - 2 * HOUR);
    await races.update('A', raceId, { scheduledStartAt: GUN + 48 * HOUR }, GUN - HOUR);
    await races.start('A', raceId, { sessionId: RUN_ID, startedAt: GUN, startedBy: 'MANUAL' }, GUN);
    await sessions.update('A', RUN_ID, { samples: [{ time: GUN + 60_000, progressMeters: 222 }] }, GUN + 60_000);
    await sessions.end('A', RUN_ID, GUN + HOUR);
    expect(await award(raceId, await sessions.getRecord(RUN_ID))).toEqual({ eligible: false, reason: 'RACE_TOO_LATE' });
  });
});

/** Fresh services inside one test. */
function beforeEachReset() {
  const raceRepo = new InMemoryRaceRepository();
  sessions = new SessionsService(new InMemorySessionRepository(), () => `s${++seq}`);
  links = new ShareLinksService(new InMemoryShareLinkRepository(), sessions, () => `l${++seq}`, {}, { getRaceOwner: async (id) => (await raceRepo.findById(id))?.runnerId });
  races = new RacesService(raceRepo, sessions, links, () => `r${++seq}`);
  const resolver = new SpectatorService(links, sessions, async () => 'Hùng', races);
  signatures = new SignaturesService(new InMemorySignatureRepository(), (t, n) => resolver.resolveTarget(t, n), races, { record: async () => {}, since: async () => [] }, () => `x${++seq}`);
}
