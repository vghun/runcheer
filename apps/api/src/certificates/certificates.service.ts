import type { SessionsService } from '../sessions/sessions.service.js';
import { generateToken, hashToken } from '../share-links/token.js';
import { EFFORT_KEYS, type CertificateKind, type CertificateRecord, type CertificateRepository, type CertificatesConfig, type EffortKey, type SignatureSource } from './types.js';

/** Proposed limits, not approved by the owner. */
export const DEFAULT_CERTIFICATES_CONFIG: CertificatesConfig = { maxPerRunner: 200, maxSignatures: 12 };

export type CertificatesError = 'INVALID_INPUT' | 'NOT_FOUND' | 'LIMIT';
export type CertificatesResult<T> = ({ ok: true } & T) | { ok: false; error: CertificatesError; message: string };

/** What the Runner sees of a certificate. Never the token (only its hash is kept). */
export interface CertificateView {
  id: string;
  sessionId: string;
  kind: CertificateKind;
  effortKey?: EffortKey;
  withSignatures: boolean;
  createdAt: number;
  revoked: boolean;
}

/** Names of the people who cheered: at most `maxSignatures` names, and how many others (no name, or over the limit). */
export interface Signatures {
  names: string[];
  others: number;
}

/**
 * What anyone with the link gets. The run's samples (time, progress) let the page work out the figures again with
 * geo-core; the route is only the part chosen when the certificate was made (300 m cut at each end). Never the
 * email, heart rate, cadence, the messages' text or the rest of the route.
 */
export interface PublicCertificate {
  kind: CertificateKind;
  effortKey?: EffortKey;
  issuedAt: number;
  runnerName: string;
  run: {
    startedAt: number;
    endedAt?: number;
    raceName?: string;
    routeName?: string;
    source: 'APP' | 'FILE';
    samples: Array<{ time: number; progressMeters: number }>;
    import?: { source: 'GARMIN' | 'STRAVA' | 'OTHER'; device?: string; timerSeconds?: number; distanceMeters: number };
  };
  path?: { points: Array<{ lat: number; lon: number }>; distances?: number[] };
  signatures?: Signatures;
}

const NOT_FOUND = { ok: false, error: 'NOT_FOUND', message: 'Không tìm thấy chứng nhận.' } as const;
const NO_RUN = { ok: false, error: 'NOT_FOUND', message: 'Không tìm thấy buổi chạy.' } as const;
const bad = (message: string) => ({ ok: false, error: 'INVALID_INPUT', message }) as const;

const view = (c: CertificateRecord): CertificateView => ({
  id: c.id,
  sessionId: c.sessionId,
  kind: c.kind,
  ...(c.effortKey ? { effortKey: c.effortKey } : {}),
  withSignatures: c.withSignatures,
  createdAt: c.createdAt,
  revoked: c.revokedAt !== undefined,
});

/** One person per browser key; a name typed several ways ("Lan", "lan ") counts once. */
export function signaturesOf(messages: readonly SignatureSource[], max: number): Signatures {
  const byAuthor = new Map<string, string | undefined>();
  for (const m of [...messages].filter((x) => !x.hidden).sort((a, b) => a.createdAt - b.createdAt)) {
    const name = m.authorName?.normalize('NFC').replace(/\s+/g, ' ').trim();
    if (!byAuthor.has(m.authorKeyHash) || name) byAuthor.set(m.authorKeyHash, name || byAuthor.get(m.authorKeyHash));
  }
  const names: string[] = [];
  const seen = new Set<string>();
  let others = 0;
  for (const name of byAuthor.values()) {
    if (!name) {
      others++;
      continue;
    }
    const key = name.toLocaleLowerCase('vi');
    if (seen.has(key)) continue;
    seen.add(key);
    if (names.length < max) names.push(name);
    else others++;
  }
  return { names, others };
}

/** Certificates: issued by the Runner for their own finished runs, opened by anyone holding the link. */
export class CertificatesService {
  private readonly config: CertificatesConfig;
  constructor(
    private readonly repo: CertificateRepository,
    private readonly sessions: SessionsService,
    /** Spectators' messages of a run: instant ones of the session, scheduled ones of its race. */
    private readonly messagesOf: (runnerId: string, sessionId: string, raceId?: string) => Promise<SignatureSource[]>,
    private readonly displayNameOf: (accountId: string) => Promise<string | undefined>,
    private readonly newId: () => string,
    config: Partial<CertificatesConfig> = {},
    private readonly newToken: () => string = generateToken,
  ) {
    this.config = { ...DEFAULT_CERTIFICATES_CONFIG, ...config };
  }

  /**
   * Body: `{ kind: 'PR'|'RACE'|'RUN', effortKey? (PR), withSignatures?, route?: {from, to} }`. Only for the Runner's own
   * finished run. The token is returned once; the server keeps its hash.
   */
  async create(runnerId: string, sessionId: string, raw: unknown, now: number): Promise<CertificatesResult<{ certificate: CertificateView; token: string }>> {
    const body = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    const kind = body['kind'];
    if (kind !== 'PR' && kind !== 'RACE' && kind !== 'RUN') return bad('Loại chứng nhận không hợp lệ.');
    const effortKey = body['effortKey'];
    if (kind === 'PR' && !(typeof effortKey === 'string' && (EFFORT_KEYS as readonly string[]).includes(effortKey))) return bad('Thiếu kỷ lục cho chứng nhận PR.');
    if (kind !== 'PR' && effortKey !== undefined) return bad('Chỉ chứng nhận PR mới có kỷ lục.');
    const withSignatures = body['withSignatures'] === undefined ? true : body['withSignatures'];
    if (typeof withSignatures !== 'boolean') return bad('Tuỳ chọn in tên người cổ vũ không hợp lệ.');

    const result = await this.sessions.getResult(runnerId, sessionId);
    if (!result.ok) return NO_RUN;
    if (result.session.status !== 'ENDED') return bad('Buổi chạy chưa kết thúc.');
    if (kind === 'RACE' && !result.session.raceId) return bad('Buổi chạy này không thuộc race nào.');

    let route: { from: number; to: number } | undefined;
    if (body['route'] !== undefined && body['route'] !== null) {
      const r = body['route'] as Record<string, unknown>;
      const from = r?.['from'];
      const to = r?.['to'];
      const n = result.route.points.length;
      if (!Number.isInteger(from) || !Number.isInteger(to) || (from as number) < 0 || (to as number) <= (from as number) || (to as number) >= n)
        return bad('Đoạn đường chạy không hợp lệ.');
      route = { from: from as number, to: to as number };
    }

    if ((await this.repo.listByRunner(runnerId)).length >= this.config.maxPerRunner)
      return { ok: false, error: 'LIMIT', message: `Bạn đã có ${this.config.maxPerRunner} chứng nhận. Xoá bớt chứng nhận cũ để tạo mới.` };

    const token = this.newToken();
    const record: CertificateRecord = {
      id: this.newId(),
      runnerId,
      sessionId,
      kind,
      ...(kind === 'PR' ? { effortKey: effortKey as EffortKey } : {}),
      withSignatures,
      ...(route ? { routeFrom: route.from, routeTo: route.to } : {}),
      tokenHash: hashToken(token),
      createdAt: now,
    };
    await this.repo.insert(record);
    return { ok: true, certificate: view(record), token };
  }

  async list(runnerId: string): Promise<CertificateView[]> {
    return (await this.repo.listByRunner(runnerId)).map(view);
  }

  /** The link stops working; the certificate stays in the list. */
  async revoke(runnerId: string, id: string, now: number): Promise<CertificatesResult<{ certificate: CertificateView }>> {
    const c = await this.owned(runnerId, id);
    if (!c) return NOT_FOUND;
    if (c.revokedAt === undefined) {
      c.revokedAt = now;
      await this.repo.update(c);
    }
    return { ok: true, certificate: view(c) };
  }

  /** A new link: the old one stops working. Also brings a revoked certificate back. */
  async regenerate(runnerId: string, id: string): Promise<CertificatesResult<{ certificate: CertificateView; token: string }>> {
    const c = await this.owned(runnerId, id);
    if (!c) return NOT_FOUND;
    const token = this.newToken();
    const next: CertificateRecord = { ...c, tokenHash: hashToken(token) };
    delete next.revokedAt;
    await this.repo.update(next);
    return { ok: true, certificate: view(next), token };
  }

  async remove(runnerId: string, id: string): Promise<CertificatesResult<object>> {
    const c = await this.owned(runnerId, id);
    if (!c) return NOT_FOUND;
    await this.repo.delete(id);
    return { ok: true };
  }

  /** For anyone with the link. A wrong, revoked or orphaned link gets the same "not found". */
  async publicView(token: string): Promise<CertificatesResult<{ certificate: PublicCertificate }>> {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return NOT_FOUND;
    const c = await this.repo.findByTokenHash(hashToken(token));
    if (!c || c.revokedAt !== undefined) return NOT_FOUND;
    const result = await this.sessions.getResult(c.runnerId, c.sessionId);
    if (!result.ok || result.session.status !== 'ENDED') return NOT_FOUND;
    const name = (await this.displayNameOf(c.runnerId)) ?? 'Runner';
    const s = result.session;
    const imp = result.import;

    let path: PublicCertificate['path'];
    if (c.routeFrom !== undefined && c.routeTo !== undefined && c.routeTo < result.route.points.length) {
      const points = result.route.points.slice(c.routeFrom, c.routeTo + 1).map((p) => ({ lat: p.lat, lon: p.lon }));
      const d = imp?.routeDistances;
      path = { points, ...(d && d.length === result.route.points.length ? { distances: d.slice(c.routeFrom, c.routeTo + 1) } : {}) };
    }

    const certificate: PublicCertificate = {
      kind: c.kind,
      ...(c.effortKey ? { effortKey: c.effortKey } : {}),
      issuedAt: c.createdAt,
      runnerName: name,
      run: {
        startedAt: s.startedAt,
        ...(s.endedAt !== undefined ? { endedAt: s.endedAt } : {}),
        ...(s.raceName ? { raceName: s.raceName } : {}),
        ...(result.routeName ? { routeName: result.routeName } : {}),
        source: s.source,
        samples: result.samples.map((x) => ({ time: x.time, progressMeters: x.progressMeters })),
        ...(imp
          ? { import: { source: imp.source, ...(imp.device ? { device: imp.device } : {}), ...(imp.timerSeconds !== undefined ? { timerSeconds: imp.timerSeconds } : {}), distanceMeters: imp.distanceMeters } }
          : {}),
      },
      ...(path ? { path } : {}),
      ...(c.withSignatures ? { signatures: signaturesOf(await this.messagesOf(c.runnerId, c.sessionId, s.raceId), this.config.maxSignatures) } : {}),
    };
    return { ok: true, certificate };
  }

  async deleteForSession(sessionId: string): Promise<void> {
    await this.repo.deleteBySession(sessionId);
  }

  async deleteAllOf(runnerId: string): Promise<void> {
    await this.repo.deleteByRunner(runnerId);
  }

  private async owned(runnerId: string, id: string): Promise<CertificateRecord | undefined> {
    const c = await this.repo.findById(id);
    return c && c.runnerId === runnerId ? c : undefined;
  }
}
