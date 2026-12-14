import { beforeEach, describe, expect, it } from 'vitest';
import { InMemorySessionRepository } from '../sessions/in-memory.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { CertificatesService, signaturesOf } from './certificates.service.js';
import { InMemoryCertificateRepository } from './in-memory.js';
import type { SignatureSource } from './types.js';

const HOUR = 3_600_000;
const T0 = 1_800_000_000_000;
const RUN_AT = T0 - 24 * HOUR;

function activity(startedAt = RUN_AT) {
  const points = Array.from({ length: 13 }, (_, i) => ({ time: startedAt + i * 30_000, distanceMeters: i * 100, lat: 21 + i * 0.0009, lon: 105, ele: 10, heartRate: 140 + i, cadence: 170 }));
  return { format: 'TCX', source: 'GARMIN', device: 'Forerunner 55', startedAt, timerSeconds: 360, distanceMeters: 1200, distanceFromPositions: false, points };
}

let sessions: SessionsService;
let certs: CertificatesService;
let messages: Record<string, SignatureSource[]>;
let seq = 0;
let tokens: string[];

beforeEach(() => {
  seq = 0;
  messages = {};
  tokens = ['t'.repeat(30) + 'A', 't'.repeat(30) + 'B', 't'.repeat(30) + 'C'];
  sessions = new SessionsService(new InMemorySessionRepository(), () => `s${++seq}`);
  certs = new CertificatesService(
    new InMemoryCertificateRepository(),
    sessions,
    async (_runner, sessionId) => messages[sessionId] ?? [],
    async (id) => ({ runnerA: 'Hùng' })[id],
    () => `c${++seq}`,
    { maxPerRunner: 3 },
    () => tokens.shift()!,
  );
  sessions.onDelete((id) => certs.deleteForSession(id));
});

async function importedRun(runner = 'runnerA', at = RUN_AT) {
  const r = await sessions.importRun(runner, { activity: activity(at) }, T0);
  if (!r.ok) throw new Error(r.message);
  return r.session.id;
}

describe('certificates (owner decision 14/12/2026)', () => {
  it('issues a PR certificate for an own finished run; the link shows the figures source, not email or heart rate', async () => {
    const id = await importedRun();
    messages[id] = [{ authorKeyHash: 'k1', authorName: 'Mẹ', hidden: false, createdAt: 1 }];
    const r = await certs.create('runnerA', id, { kind: 'PR', effortKey: '1K', route: { from: 3, to: 9 } }, T0);
    expect(r).toMatchObject({ ok: true, certificate: { kind: 'PR', effortKey: '1K', withSignatures: true, revoked: false } });
    if (!r.ok) return;
    const open = await certs.publicView(r.token);
    expect(open.ok).toBe(true);
    if (!open.ok) return;
    const c = open.certificate;
    expect(c).toMatchObject({ kind: 'PR', effortKey: '1K', runnerName: 'Hùng', run: { source: 'FILE', import: { source: 'GARMIN', device: 'Forerunner 55', timerSeconds: 360, distanceMeters: 1200 } } });
    // Only the chosen part of the route, with the watch distance of each point.
    expect(c.path!.points).toHaveLength(7);
    expect(c.path!.distances).toEqual([300, 400, 500, 600, 700, 800, 900]);
    expect(c.signatures).toEqual({ names: ['Mẹ'], others: 0 });
    const json = JSON.stringify(c);
    expect(json).not.toContain('heartRate');
    expect(json).not.toContain('cadence');
    expect(json).not.toContain('runnerA');
  });

  it('refuses bad input: unknown kind, PR without record, race certificate for a run without race, route outside the run', async () => {
    const id = await importedRun();
    expect(await certs.create('runnerA', id, { kind: 'GOLD' }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await certs.create('runnerA', id, { kind: 'PR' }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await certs.create('runnerA', id, { kind: 'RUN', effortKey: '5K' }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await certs.create('runnerA', id, { kind: 'RACE' }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await certs.create('runnerA', id, { kind: 'RUN', route: { from: 5, to: 13 } }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await certs.create('runnerA', id, { kind: 'RUN', route: { from: 5, to: 5 } }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
    expect(await certs.create('runnerA', id, { kind: 'RUN', withSignatures: 'yes' }, T0)).toMatchObject({ ok: false, error: 'INVALID_INPUT' });
  });

  it("only the run's owner issues one; someone else's run is not found", async () => {
    const id = await importedRun();
    expect(await certs.create('runnerB', id, { kind: 'RUN' }, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    const r = await certs.create('runnerA', id, { kind: 'RUN' }, T0);
    if (!r.ok) throw new Error();
    expect(await certs.revoke('runnerB', r.certificate.id, T0)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await certs.remove('runnerB', r.certificate.id)).toMatchObject({ ok: false, error: 'NOT_FOUND' });
    expect(await certs.list('runnerB')).toEqual([]);
  });

  it('revoke: the link answers like a wrong one; regenerate gives a new link, the old one stays dead', async () => {
    const id = await importedRun();
    const r = await certs.create('runnerA', id, { kind: 'RUN', withSignatures: false }, T0);
    if (!r.ok) throw new Error();
    expect((await certs.publicView(r.token)) as { certificate?: { signatures?: unknown; path?: unknown } }).toMatchObject({ ok: true });
    const open = await certs.publicView(r.token);
    if (open.ok) {
      expect(open.certificate.signatures).toBeUndefined();
      expect(open.certificate.path).toBeUndefined();
    }
    await certs.revoke('runnerA', r.certificate.id, T0 + 1);
    const wrong = await certs.publicView('x'.repeat(31));
    expect(await certs.publicView(r.token)).toEqual(wrong);
    const again = await certs.regenerate('runnerA', r.certificate.id);
    if (!again.ok) throw new Error();
    expect(again.certificate.revoked).toBe(false);
    expect((await certs.publicView(again.token)).ok).toBe(true);
    expect(await certs.publicView(r.token)).toEqual(wrong);
  });

  it('deleting the run deletes its certificates; the limit per Runner holds', async () => {
    const id = await importedRun();
    const r = await certs.create('runnerA', id, { kind: 'RUN' }, T0);
    if (!r.ok) throw new Error();
    await sessions.deleteSession('runnerA', id);
    expect(await certs.list('runnerA')).toEqual([]);
    expect((await certs.publicView(r.token)).ok).toBe(false);
    const id2 = await importedRun('runnerA', RUN_AT - 5 * HOUR);
    tokens.push('u'.repeat(31), 'v'.repeat(31), 'w'.repeat(31));
    for (let i = 0; i < 3; i++) expect((await certs.create('runnerA', id2, { kind: 'RUN' }, T0)).ok).toBe(true);
    expect(await certs.create('runnerA', id2, { kind: 'RUN' }, T0)).toMatchObject({ ok: false, error: 'LIMIT' });
  });
});

describe('signatures: the names of the people who cheered', () => {
  const m = (authorKeyHash: string, authorName: string | undefined, createdAt: number, hidden = false): SignatureSource => ({ authorKeyHash, hidden, createdAt, ...(authorName !== undefined ? { authorName } : {}) });
  it('one person per browser, their latest name; hidden messages left out; same name once; no name counts as others', () => {
    const s = signaturesOf([m('k1', 'Lan', 1), m('k1', 'Lan Anh', 5), m('k2', ' lan  anh ', 2), m('k3', undefined, 3), m('k4', 'Bố', 4, true), m('k5', 'Minh', 6)], 12);
    expect(s).toEqual({ names: ['Lan Anh', 'Minh'], others: 1 });
  });
  it('over the limit goes to "và N người khác"', () => {
    const s = signaturesOf(Array.from({ length: 15 }, (_, i) => m(`k${i}`, `Người ${i}`, i)), 12);
    expect(s.names).toHaveLength(12);
    expect(s.others).toBe(3);
  });
});
