import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryShareLinkRepository } from './in-memory-repository.js';
import { ShareLinksService } from './share-links.service.js';
import { normalizeDisplayName } from './display-name.js';
import { buildShareUrl, generateToken, hashToken, tokenFromShareUrl } from './token.js';
import type { SessionDirectory, SessionInfo } from './types.js';

const HOUR = 3_600_000;

class FakeSessions implements SessionDirectory {
  constructor(public sessions: SessionInfo[]) {}
  async getSession(id: string) {
    return this.sessions.find((s) => s.id === id);
  }
}

let seq = 0;
let repo: InMemoryShareLinkRepository;
let sessions: FakeSessions;
let service: ShareLinksService;

beforeEach(() => {
  seq = 0;
  repo = new InMemoryShareLinkRepository();
  sessions = new FakeSessions([
    { id: 's1', runnerId: 'runner-1' },
    { id: 's2', runnerId: 'runner-1', endedAt: 1_000_000 },
    { id: 'other', runnerId: 'runner-2' },
  ]);
  service = new ShareLinksService(repo, sessions, () => `link-${++seq}`);
});

async function create(scope: Parameters<ShareLinksService['createLink']>[1], runnerId = 'runner-1', now = 0) {
  const r = await service.createLink(runnerId, scope, now);
  if (!r.ok) throw new Error(r.message);
  return r;
}

describe('FR-051 tokens', () => {
  it('are random, long and URL-safe', () => {
    const a = generateToken();
    const b = generateToken();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('hash to a stable value that is not the token', () => {
    const t = generateToken();
    expect(hashToken(t)).toBe(hashToken(t));
    expect(hashToken(t)).not.toContain(t);
    expect(hashToken(t)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('build a link and read the token back from it', () => {
    const t = generateToken();
    const url = buildShareUrl('https://runcheer.example/', t);
    expect(url).toBe(`https://runcheer.example/s/${t}`);
    expect(tokenFromShareUrl(url)).toBe(t);
    expect(tokenFromShareUrl(`${url}?x=1`)).toBe(t);
    expect(tokenFromShareUrl(t)).toBe(t);
  });
});

describe('FR-051 creating links', () => {
  it('creates a link for one session and returns the token once, storing only its hash', async () => {
    const { link, token } = await create({ kind: 'SESSION', sessionId: 's1' });
    expect(link).toMatchObject({ id: 'link-1', status: 'ACTIVE', scope: { kind: 'SESSION', sessionId: 's1' } });
    expect(link).not.toHaveProperty('token');
    expect(link).not.toHaveProperty('tokenHash');
    const stored = await repo.findById('link-1');
    expect(stored?.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(stored)).not.toContain(token);
    const listed = await service.listLinks('runner-1');
    expect(JSON.stringify(listed)).not.toContain(token);
  });

  it('creates a link for all sessions of the Runner', async () => {
    const { link } = await create({ kind: 'ALL_SESSIONS' });
    expect(link.scope).toEqual({ kind: 'ALL_SESSIONS' });
  });

  it('refuses a link for a session that is not the Runner own or does not exist', async () => {
    const notMine = await service.createLink('runner-1', { kind: 'SESSION', sessionId: 'other' }, 0);
    expect(notMine).toMatchObject({ ok: false, reason: 'SESSION_NOT_FOUND' });
    const missing = await service.createLink('runner-1', { kind: 'SESSION', sessionId: 'nope' }, 0);
    expect(missing.ok).toBe(false);
  });

  it('gives every link a different token', async () => {
    const a = await create({ kind: 'ALL_SESSIONS' });
    const b = await create({ kind: 'ALL_SESSIONS' });
    expect(a.token).not.toBe(b.token);
  });
});

describe('FR-051 spectator access (AC-012)', () => {
  it('opens the session without any account', async () => {
    const { token } = await create({ kind: 'SESSION', sessionId: 's1' });
    const r = await service.resolveForSession(token, 's1', 10);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.session.id).toBe('s1');
  });

  it('does not open a session the link is not for', async () => {
    const { token } = await create({ kind: 'SESSION', sessionId: 's1' });
    const r = await service.resolveForSession(token, 's2', 10);
    expect(r).toMatchObject({ ok: false, internalReason: 'WRONG_SESSION' });
  });

  it('opens any session of the Runner for an all-sessions link, but never another Runner', async () => {
    const { token } = await create({ kind: 'ALL_SESSIONS' });
    expect((await service.resolveForSession(token, 's1', 10)).ok).toBe(true);
    expect((await service.resolveForSession(token, 's2', 10)).ok).toBe(true);
    expect(await service.resolveForSession(token, 'other', 10)).toMatchObject({ ok: false, internalReason: 'SESSION_NOT_FOUND' });
  });

  it('refuses an unknown token', async () => {
    expect(await service.resolveForSession('not-a-token', 's1', 10)).toMatchObject({ ok: false, internalReason: 'UNKNOWN_TOKEN' });
  });

  it('tells the spectator the same thing whatever the reason', async () => {
    const { token, link } = await create({ kind: 'SESSION', sessionId: 's1' });
    await service.revokeLink('runner-1', link.id, 5);
    const messages = new Set([
      (await service.resolveForSession(token, 's1', 10)).ok === false && (await service.resolveForSession(token, 's1', 10)).ok === false ? 'x' : '',
    ]);
    const revoked = await service.resolveForSession(token, 's1', 10);
    const unknown = await service.resolveForSession('nope', 's1', 10);
    if (revoked.ok || unknown.ok) throw new Error('expected failures');
    expect(revoked.message).toBe(unknown.message);
    expect(messages.size).toBe(1);
  });
});

describe('FR-051 revoking and regenerating', () => {
  it('a revoked link stops working right away', async () => {
    const { token, link } = await create({ kind: 'SESSION', sessionId: 's1' });
    expect((await service.resolveForSession(token, 's1', 10)).ok).toBe(true);
    const revoked = await service.revokeLink('runner-1', link.id, 20);
    expect(revoked).toMatchObject({ ok: true, link: { status: 'REVOKED', revokedAt: 20 } });
    expect(await service.resolveForSession(token, 's1', 21)).toMatchObject({ ok: false, internalReason: 'REVOKED' });
  });

  it('revoking twice is harmless and keeps the first time', async () => {
    const { link } = await create({ kind: 'ALL_SESSIONS' });
    await service.revokeLink('runner-1', link.id, 20);
    const again = await service.revokeLink('runner-1', link.id, 99);
    expect(again).toMatchObject({ ok: true, link: { revokedAt: 20 } });
  });

  it('only the owner can revoke or regenerate', async () => {
    const { link } = await create({ kind: 'ALL_SESSIONS' });
    expect(await service.revokeLink('runner-2', link.id, 1)).toMatchObject({ ok: false, reason: 'LINK_NOT_FOUND' });
    expect(await service.regenerateLink('runner-2', link.id, 1)).toMatchObject({ ok: false, reason: 'LINK_NOT_FOUND' });
    expect((await service.listLinks('runner-1'))[0]!.status).toBe('ACTIVE');
    expect(await service.listLinks('runner-2')).toEqual([]);
  });

  it('regenerating kills the old link and gives a new one with the same scope', async () => {
    const old = await create({ kind: 'SESSION', sessionId: 's1' });
    const next = await service.regenerateLink('runner-1', old.link.id, 30);
    if (!next.ok) throw new Error(next.message);
    expect(next.token).not.toBe(old.token);
    expect(next.link.scope).toEqual({ kind: 'SESSION', sessionId: 's1' });
    expect((await service.resolveForSession(old.token, 's1', 31)).ok).toBe(false);
    expect((await service.resolveForSession(next.token, 's1', 31)).ok).toBe(true);
    const listed = await service.listLinks('runner-1');
    expect(listed.map((l) => l.status)).toEqual(['REVOKED', 'ACTIVE']);
  });
});

describe('FR-051 expiry after the session ends', () => {
  it('keeps opening a live session however long it runs', async () => {
    const { token } = await create({ kind: 'SESSION', sessionId: 's1' });
    expect((await service.resolveForSession(token, 's1', 100 * HOUR)).ok).toBe(true);
  });

  it('opens an ended session for 24 hours, then stops', async () => {
    const { token } = await create({ kind: 'SESSION', sessionId: 's2' });
    const ended = 1_000_000;
    expect((await service.resolveForSession(token, 's2', ended + 24 * HOUR)).ok).toBe(true);
    expect(await service.resolveForSession(token, 's2', ended + 24 * HOUR + 1)).toMatchObject({ ok: false, internalReason: 'EXPIRED' });
  });

  it('applies the expiry per session on an all-sessions link', async () => {
    const { token } = await create({ kind: 'ALL_SESSIONS' });
    const late = 1_000_000 + 25 * HOUR;
    expect(await service.resolveForSession(token, 's2', late)).toMatchObject({ ok: false, internalReason: 'EXPIRED' });
    expect((await service.resolveForSession(token, 's1', late)).ok).toBe(true);
  });

  it('lets the hours be configured', async () => {
    const short = new ShareLinksService(repo, sessions, () => `x-${++seq}`, { expiryHoursAfterSessionEnd: 1 });
    const made = await short.createLink('runner-1', { kind: 'SESSION', sessionId: 's2' }, 0);
    if (!made.ok) throw new Error('create failed');
    expect(await short.resolveForSession(made.token, 's2', 1_000_000 + 2 * HOUR)).toMatchObject({ ok: false, internalReason: 'EXPIRED' });
  });
});

describe('FR-051 spectator display name', () => {
  it('trims and tidies a name', () => {
    expect(normalizeDisplayName('  Bố   Hùng \n')).toEqual({ ok: true, name: 'Bố Hùng' });
    expect(normalizeDisplayName(`A${String.fromCharCode(0)}B${String.fromCharCode(0x200b)}C`)).toEqual({ ok: true, name: 'A B C' });
  });

  it('rejects an empty or too long name', () => {
    expect(normalizeDisplayName('   ')).toMatchObject({ ok: false });
    expect(normalizeDisplayName('x'.repeat(41))).toMatchObject({ ok: false });
    expect(normalizeDisplayName('x'.repeat(40)).ok).toBe(true);
  });

  it('counts characters, not code units', () => {
    expect(normalizeDisplayName('😀'.repeat(40)).ok).toBe(true);
    expect(normalizeDisplayName('😀'.repeat(41)).ok).toBe(false);
  });
});
