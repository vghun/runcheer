'use client';

import {
  newRecordsOf,
  personalRecords,
  publicRouteRange,
  RECORD_KEYS,
  RECORD_LABEL,
  recordTime,
  type Effort,
  type NewRecord,
  type RecordKey,
  type RecordRun,
} from '@runcheer/geo-core';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { certificateDataOf, certificateHeading, type CertificateKind, type PublicCertificate } from '../certificate/certificate-data';
import { CertificateCanvas, sharePng } from '../certificate/certificate-view';
import { SectionHead } from '../chrome';
import { API_URL, type SessionSummary } from './api';
import { analyzeRun, dateText, EstTag, FileTag, HistoryTabs, km, paceText, type RunResult, type RunView } from './history-page';
import { Sheet } from './plan-ui';
import { RunnerShell, useRunner } from './runner-shell';

/**
 * Personal records (PR) and certificates (owner's decisions 14/12/2026): records worked out by geo-core from every
 * finished run, each with its source; a certificate is issued for a record, a race or any run, and shared by a link.
 */

export type RunRow = { result: RunResult; view: RunView };

/** Proposed: the public route leaves out this much at each end, so the start and finish (often home) stay private. */
export const CERTIFICATE_TRIM_METERS = 300;

export function recordRunOf({ result, view }: RunRow): RecordRun {
  return {
    sessionId: result.session.id,
    startedAt: result.session.startedAt,
    source: view.file ? 'FILE' : 'ESTIMATED',
    ...(view.sourceLabel ? { sourceLabel: view.sourceLabel } : {}),
    samples: result.samples,
    distanceMeters: view.distanceMeters,
    ...(view.durationSeconds !== undefined ? { durationSeconds: view.durationSeconds } : {}),
    ...(result.import?.timerSeconds !== undefined ? { timerSeconds: result.import.timerSeconds } : {}),
  };
}

/** The route points a certificate link may show: the part run, less 300 m at each end. */
export function publicRangeOf({ result, view }: RunRow): { from: number; to: number } | undefined {
  const points = result.route?.points ?? [];
  if (view.file) {
    const d = result.import?.routeDistances;
    return publicRouteRange(points, { meters: CERTIFICATE_TRIM_METERS, ...(d && d.length === points.length ? { distances: d } : {}) });
  }
  return publicRouteRange(points, { meters: CERTIFICATE_TRIM_METERS, coveredMeters: view.distanceMeters });
}

/** Every finished run of the Runner with its result (the same list as the history), newest first. */
export function useRunRows(): { rows?: RunRow[]; error?: string } {
  const { call } = useRunner();
  const [rows, setRows] = useState<RunRow[]>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    void (async () => {
      try {
        const { sessions } = await call<{ sessions: SessionSummary[] }>('/sessions');
        const ended = sessions.filter((s) => s.status === 'ENDED').sort((a, b) => b.startedAt - a.startedAt).slice(0, 200);
        const results = await Promise.all(ended.map((s) => call<RunResult>(`/sessions/${encodeURIComponent(s.id)}/result`)));
        setRows(results.map((result) => ({ result, view: analyzeRun(result) })));
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Không tải được các buổi chạy.');
      }
    })();
  }, [call]);
  return { ...(rows ? { rows } : {}), ...(error ? { error } : {}) };
}

/** "24:10" for a distance, "12,40 km" for the longest run. */
export const effortValue = (e: Effort) => (e.key === 'LONGEST' ? `${km(e.meters)} km` : e.seconds !== undefined ? recordTime(e.seconds) : '—');
const effortPace = (e: Effort) => (e.key !== 'LONGEST' && e.seconds !== undefined ? `${paceText((e.seconds / e.meters) * 1000)} /km` : e.seconds !== undefined ? recordTime(e.seconds) : '');
const SourceOf = ({ e }: { e: Effort }) => (e.source === 'FILE' ? <FileTag label={e.sourceLabel} /> : <EstTag />);
const titleOf = (r: RunResult) => r.session.raceName ?? r.routeName ?? 'Buổi chạy';

// ---------------------------------------------------------------------------------------------------------------
// /history/records

export function RecordsPage() {
  return (
    <RunnerShell active="history">
      <Records />
    </RunnerShell>
  );
}

interface CertificateItem {
  id: string;
  sessionId: string;
  kind: CertificateKind;
  effortKey?: RecordKey;
  withSignatures: boolean;
  createdAt: number;
  revoked: boolean;
}

function Records() {
  const { rows, error } = useRunRows();
  const records = useMemo(() => (rows ? personalRecords(rows.map(recordRunOf)) : undefined), [rows]);
  const [issuing, setIssuing] = useState<{ row: RunRow; key: RecordKey }>();
  const [reload, setReload] = useState(0);
  const byId = useMemo(() => new Map((rows ?? []).map((r) => [r.result.session.id, r])), [rows]);

  return (
    <>
      <section className="sp-section">
        <SectionHead eyebrow="Đã chạy" title="Lịch sử" />
        <HistoryTabs on="records" />
        {error && <p className="rn-err" role="alert">{error}</p>}
        {!rows && !error && <p className="rn-empty">Đang tải…</p>}
        {records && (
          <ul className="pr-list">
            {RECORD_KEYS.map((key) => {
              const e = records[key];
              const row = e ? byId.get(e.sessionId) : undefined;
              return (
                <li key={key} className={`pr-row${e ? '' : ' pr-none'}`}>
                  <span className="pr-key">{RECORD_LABEL[key]}</span>
                  {e && row ? (
                    <>
                      <span className="pr-val">
                        <b>{effortValue(e)}</b>
                        <small>{effortPace(e)}</small>
                      </span>
                      <span className="pr-run">
                        <Link href={`/history/${e.sessionId}`}>{titleOf(row.result)}</Link>
                        <small>{dateText(e.startedAt)} <SourceOf e={e} /></small>
                      </span>
                      <button type="button" className="sp-btn ghost pr-cert" onClick={() => setIssuing({ row, key })}>Tạo chứng nhận</button>
                    </>
                  ) : (
                    <span className="pr-empty">{key === 'LONGEST' ? 'Chưa có buổi chạy nào.' : 'Chưa có buổi nào đủ cự ly.'}</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="sp-legend">
          Kỷ lục tính từ mọi buổi đã chạy, cả buổi ghi bằng RunCheer (<EstTag />, đo dọc tuyến) lẫn buổi thêm từ file đồng hồ (<FileTag />). Đoạn nhanh nhất trong buổi dài cũng được tính (ví dụ 5 km nhanh nhất trong buổi 10 km). Đoạn mất dữ liệu, lúc đồng hồ tạm dừng và đoạn nhanh hơn 2:00 /km không được tính.
        </p>
      </section>
      <IssuedCertificates rows={byId} reload={reload} />
      {issuing ? (
        <CertificateSheet
          row={issuing.row}
          choices={[prChoice(issuing.key)]}
          onClose={() => {
            setIssuing(undefined);
            setReload((n) => n + 1);
          }}
        />
      ) : null}
    </>
  );
}

function IssuedCertificates({ rows, reload }: { rows: Map<string, RunRow>; reload: number }) {
  const { call } = useRunner();
  const [items, setItems] = useState<CertificateItem[]>();
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<{ id: string; url: string }>();
  const [error, setError] = useState<string>();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    call<{ certificates: CertificateItem[] }>('/certificates')
      .then((r) => setItems(r.certificates))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Không tải được chứng nhận.'));
  }, [call, reload, tick]);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
      setTick((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không làm được.');
    } finally {
      setBusy(false);
    }
  };

  if (!items || items.length === 0) return error ? <section className="sp-section"><p className="rn-err">{error}</p></section> : null;
  return (
    <section className="sp-section">
      <SectionHead eyebrow="Đã cấp" title="Chứng nhận" />
      {error && <p className="rn-err" role="alert">{error}</p>}
      <ul className="pr-certs">
        {items.map((c) => {
          const row = rows.get(c.sessionId);
          return (
            <li key={c.id} className={c.revoked ? 'off' : ''}>
              <span className="pr-cert-name">
                <b>{certificateHeading(c.kind, c.effortKey)}</b>
                <small>
                  {row ? <Link href={`/history/${c.sessionId}`}>{titleOf(row.result)}</Link> : 'Buổi chạy'} · cấp {dateText(c.createdAt)}
                  {c.revoked ? ' · đã thu hồi' : ''}
                </small>
                {fresh?.id === c.id ? <CopyLink url={fresh.url} /> : null}
              </span>
              <span className="rn-actions">
                {!c.revoked ? (
                  <button type="button" className="rl-text-del" disabled={busy} onClick={() => void act(async () => void (await call(`/certificates/${c.id}/revoke`, { method: 'POST' })))}>Thu hồi</button>
                ) : null}
                <button
                  type="button"
                  className="rl-text-del"
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      const r = await call<{ url: string }>(`/certificates/${c.id}/regenerate`, { method: 'POST' });
                      setFresh({ id: c.id, url: r.url });
                    })
                  }
                >
                  Tạo lại link
                </button>
                <button
                  type="button"
                  className="rl-text-del"
                  disabled={busy}
                  onClick={() => {
                    if (confirm('Xoá chứng nhận này? Link của nó thôi dùng được.')) void act(async () => void (await call(`/certificates/${c.id}`, { method: 'DELETE' })));
                  }}
                >
                  Xoá
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="sp-legend">Thu hồi hoặc tạo lại link thì link cũ thôi mở được. Xoá buổi chạy thì chứng nhận của buổi đó cũng mất.</p>
    </section>
  );
}

function CopyLink({ url }: { url: string }) {
  const [done, setDone] = useState(false);
  return (
    <span className="pr-link">
      <input readOnly value={url} aria-label="Link chứng nhận" onFocus={(e) => e.currentTarget.select()} />
      <button
        type="button"
        className="sp-btn ghost"
        onClick={() => {
          void navigator.clipboard?.writeText(url).then(() => setDone(true));
        }}
      >
        {done ? 'Đã chép' : 'Sao chép'}
      </button>
    </span>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Result page: new records and the "Tạo chứng nhận" button

export interface CertificateChoice {
  kind: CertificateKind;
  effortKey?: RecordKey;
  label: string;
}

const prChoice = (key: RecordKey): CertificateChoice => ({ kind: 'PR', effortKey: key, label: certificateHeading('PR', key) });

/** Under a run's figures: the records it set and the button to issue a certificate. */
export function RunRecords({ row }: { row: RunRow }) {
  const { rows } = useRunRows();
  const [open, setOpen] = useState(false);
  const fresh: NewRecord[] = useMemo(() => {
    if (!rows) return [];
    const all = rows.map(recordRunOf);
    const me = all.find((r) => r.sessionId === row.result.session.id);
    return me ? newRecordsOf(me, all) : [];
  }, [rows, row]);
  const choices: CertificateChoice[] = [
    ...fresh.map((r) => prChoice(r.effort.key)),
    ...(row.result.session.raceId ? [{ kind: 'RACE' as const, label: certificateHeading('RACE') }] : []),
    { kind: 'RUN', label: certificateHeading('RUN') },
  ];

  return (
    <>
      {fresh.length > 0 ? (
        <div className="pr-banner" role="status">
          <b>{fresh.length === 1 ? 'Kỷ lục mới!' : `${fresh.length} kỷ lục mới!`}</b>
          <ul>
            {fresh.map((r) => (
              <li key={r.effort.key}>
                {RECORD_LABEL[r.effort.key]}: <b>{effortValue(r.effort)}</b>
                {r.previous ? <small> (trước: {effortValue(r.previous)})</small> : <small> (lần đầu đạt cự ly này)</small>}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <button type="button" className="sp-btn" onClick={() => setOpen(true)}>Tạo chứng nhận</button>
      {open ? <CertificateSheet row={row} choices={choices} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Issuing a certificate

function CertificateSheet({ row, choices, onClose }: { row: RunRow; choices: CertificateChoice[]; onClose: () => void }) {
  const { call } = useRunner();
  const [choice, setChoice] = useState(0);
  const [withSignatures, setWithSignatures] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [issued, setIssued] = useState<{ url: string; cert: PublicCertificate }>();
  const [png, setPng] = useState<() => Promise<File>>();
  const [note, setNote] = useState<string>();
  const range = useMemo(() => publicRangeOf(row), [row]);
  const data = useMemo(() => (issued ? certificateDataOf(issued.cert) : undefined), [issued]);
  const onReady = useCallback((make: () => Promise<File>) => setPng(() => make), []);

  const issue = async () => {
    const c = choices[choice]!;
    setBusy(true);
    setError(undefined);
    try {
      const r = await call<{ url: string }>(`/sessions/${encodeURIComponent(row.result.session.id)}/certificates`, {
        method: 'POST',
        json: { kind: c.kind, ...(c.effortKey ? { effortKey: c.effortKey } : {}), withSignatures, ...(range ? { route: range } : {}) },
      });
      // The page anyone opens: figures and names exactly as the link shows them.
      const token = r.url.split('/c/')[1] ?? '';
      const res = await fetch(`${API_URL}/certificate/${encodeURIComponent(token)}`);
      if (!res.ok) throw new Error('Đã tạo chứng nhận nhưng chưa mở được. Xem trong Lịch sử › Kỷ lục.');
      setIssued({ url: r.url, cert: ((await res.json()) as { certificate: PublicCertificate }).certificate });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tạo được chứng nhận.');
    } finally {
      setBusy(false);
    }
  };

  const sendLink = async () => {
    if (!issued) return;
    setNote(undefined);
    try {
      if (typeof navigator.share === 'function') await navigator.share({ url: issued.url, title: 'Chứng nhận RunCheer' });
      else {
        await navigator.clipboard.writeText(issued.url);
        setNote('Đã chép link.');
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setNote('Không gửi được. Hãy chép link bên dưới.');
    }
  };
  const saveImage = async () => {
    if (!png) return;
    setNote(undefined);
    try {
      if ((await sharePng(await png(), 'Chứng nhận RunCheer')) === 'downloaded') setNote('Đã tải ảnh chứng nhận.');
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setNote('Không lưu được ảnh.');
    }
  };

  return createPortal(
    <Sheet title="Chứng nhận" onClose={onClose}>
      {!issued ? (
        <div className="pr-form">
          <fieldset className="pr-kinds">
            <legend>Chứng nhận cho</legend>
            {choices.map((c, i) => (
              <label key={`${c.kind}-${c.effortKey ?? ''}`} className={i === choice ? 'on' : ''}>
                <input type="radio" name="cert-kind" checked={i === choice} onChange={() => setChoice(i)} />
                {c.label}
              </label>
            ))}
          </fieldset>
          <label className="si-trim">
            <input type="checkbox" checked={withSignatures} onChange={(e) => setWithSignatures(e.target.checked)} />
            In tên những người đã gửi lời cổ vũ (như chữ ký)
          </label>
          <p className="rn-hint">
            Ai có link đều xem được: tên hiển thị của bạn, số liệu buổi chạy (tính lại từ dữ liệu đã lưu), {range ? 'đường chạy đã cắt 300 m hai đầu' : 'không có đường chạy (quá ngắn sau khi cắt 300 m hai đầu)'}
            {withSignatures ? ' và tên người cổ vũ (không có nội dung lời nhắn)' : ''}. Không có email, nhịp tim. Thu hồi được bất cứ lúc nào.
          </p>
          {error && <p className="rn-err" role="alert">{error}</p>}
          <div className="rn-actions">
            <button type="button" className="sp-btn primary" disabled={busy} onClick={() => void issue()}>{busy ? 'Đang tạo…' : 'Tạo chứng nhận'}</button>
          </div>
        </div>
      ) : (
        <div className="pr-form">
          {data ? <CertificateCanvas data={data} onReady={onReady} /> : null}
          <div className="rn-actions">
            <button type="button" className="sp-btn primary" onClick={() => void sendLink()}>Gửi link</button>
            <button type="button" className="sp-btn" disabled={!png} onClick={() => void saveImage()}>Lưu ảnh</button>
          </div>
          <CopyLink url={issued.url} />
          {note ? <p className="rn-ok" role="status">{note}</p> : null}
          <p className="rn-hint">Link chỉ hiện lần này. Sau này cần link mới thì vào Lịch sử › Kỷ lục, bấm "Tạo lại link".</p>
        </div>
      )}
    </Sheet>,
    document.body,
  );
}
