import { RECORD_LABEL, runEfforts, STANDARD_EFFORTS, type LatLon, type RecordKey } from '@runcheer/geo-core';
import type { SessionSummary } from '../runner/api';
import { analyzeRun, type RunResult } from '../runner/history-page';

export type CertificateKind = 'PR' | 'RACE' | 'RUN';

/** What `GET /certificate/:token` returns (apps/api certificates.service.ts `PublicCertificate`). */
export interface PublicCertificate {
  kind: CertificateKind;
  effortKey?: RecordKey;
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
  path?: { points: LatLon[]; distances?: number[] };
  signatures?: { names: string[]; others: number };
}

/** Every figure the certificate shows, worked out again here with geo-core from the stored run. */
export interface CertificateData {
  kind: CertificateKind;
  effortKey?: RecordKey;
  issuedAt: number;
  runnerName: string;
  title: string;
  startedAt: number;
  file: boolean;
  /** "Từ Garmin · Forerunner 55" or the ESTIMATED wording. */
  sourceLabel: string;
  distanceMeters: number;
  durationSeconds?: number;
  averagePaceSecondsPerKm?: number;
  /** PR: the record itself (time over the distance, or the distance for LONGEST); absent when the data no longer has it. */
  effort?: { meters: number; seconds?: number };
  path?: { points: LatLon[]; distances?: number[] };
  signatures?: { names: string[]; others: number };
}

const dayMonth = (ms: number) => new Date(ms).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });

export function certificateDataOf(c: PublicCertificate): CertificateData {
  const session: SessionSummary = {
    id: 'certificate',
    startedAt: c.run.startedAt,
    ...(c.run.endedAt !== undefined ? { endedAt: c.run.endedAt } : {}),
    ...(c.run.raceName ? { raceName: c.run.raceName } : {}),
    status: 'ENDED',
    source: c.run.source,
  };
  const result: RunResult = {
    session,
    ...(c.run.routeName ? { routeName: c.run.routeName } : {}),
    samples: c.run.samples,
    ...(c.run.import ? { import: { ...c.run.import, routeDistances: [] } } : {}),
  };
  const view = analyzeRun(result);
  let effort: CertificateData['effort'];
  if (c.kind === 'PR' && c.effortKey) {
    const all = runEfforts({
      sessionId: 'certificate',
      startedAt: c.run.startedAt,
      source: view.file ? 'FILE' : 'ESTIMATED',
      samples: c.run.samples,
      distanceMeters: view.distanceMeters,
      ...(view.durationSeconds !== undefined ? { durationSeconds: view.durationSeconds } : {}),
      ...(c.run.import?.timerSeconds !== undefined ? { timerSeconds: c.run.import.timerSeconds } : {}),
    });
    const e = all.find((x) => x.key === c.effortKey);
    if (e) effort = { meters: e.meters, ...(e.seconds !== undefined ? { seconds: e.seconds } : {}) };
  }
  return {
    kind: c.kind,
    ...(c.effortKey ? { effortKey: c.effortKey } : {}),
    issuedAt: c.issuedAt,
    runnerName: c.runnerName,
    title: c.run.raceName ?? c.run.routeName ?? `Buổi chạy ${dayMonth(c.run.startedAt)}`,
    startedAt: c.run.startedAt,
    file: view.file,
    sourceLabel: view.file ? (view.sourceLabel ?? 'Từ file') : 'ESTIMATED · đo dọc tuyến từ app',
    distanceMeters: view.distanceMeters,
    ...(view.durationSeconds !== undefined ? { durationSeconds: view.durationSeconds } : {}),
    ...(view.averagePaceSecondsPerKm !== undefined ? { averagePaceSecondsPerKm: view.averagePaceSecondsPerKm } : {}),
    ...(effort ? { effort } : {}),
    ...(c.path ? { path: c.path } : {}),
    ...(c.signatures ? { signatures: c.signatures } : {}),
  };
}

/** "Kỷ lục cá nhân · 5 km", "Hoàn thành race", "Buổi chạy". */
export function certificateHeading(kind: CertificateKind, key?: RecordKey): string {
  if (kind === 'PR') return `Kỷ lục cá nhân · ${key ? RECORD_LABEL[key] : ''}`;
  return kind === 'RACE' ? 'Hoàn thành race' : 'Chứng nhận buổi chạy';
}

export const effortMeters = (key: RecordKey) => STANDARD_EFFORTS.find((e) => e.key === key)?.meters;
