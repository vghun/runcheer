'use client';

import { newRecordsOf, personalRecords, RECORD_KEYS, RECORD_LABEL, recordTime, type Effort, type NewRecord, type RecordRun } from '@runcheer/geo-core';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { SectionHead } from '../chrome';
import type { SessionSummary } from './api';
import { analyzeRun, dateText, EstTag, FileTag, GpsTag, HistoryTabs, km, paceText, type RunResult, type RunView } from './history-page';
import { RunnerShell, useRunner } from './runner-shell';

/**
 * Personal records (PR, owner's decision 14/12/2026): worked out by geo-core from every finished run, each with its
 * source. No certificate of their own (owner 14/12/2026): a new record is printed on the award of the race that set it,
 * and the award is the app's.
 */

export type RunRow = { result: RunResult; view: RunView };

export function recordRunOf({ result, view }: RunRow): RecordRun {
  return {
    sessionId: result.session.id,
    startedAt: result.session.startedAt,
    source: view.gps ? 'GPS' : view.file ? 'FILE' : 'ESTIMATED',
    ...(view.sourceLabel ? { sourceLabel: view.sourceLabel } : {}),
    samples: result.samples,
    distanceMeters: view.distanceMeters,
    ...(view.durationSeconds !== undefined ? { durationSeconds: view.durationSeconds } : {}),
    ...(result.import?.timerSeconds !== undefined ? { timerSeconds: result.import.timerSeconds } : {}),
  };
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
const SourceOf = ({ e }: { e: Effort }) => (e.source === 'GPS' ? <GpsTag /> : e.source === 'FILE' ? <FileTag label={e.sourceLabel} /> : <EstTag />);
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

function Records() {
  const { rows, error } = useRunRows();
  const records = useMemo(() => (rows ? personalRecords(rows.map(recordRunOf)) : undefined), [rows]);
  const byId = useMemo(() => new Map((rows ?? []).map((r) => [r.result.session.id, r])), [rows]);

  return (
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
        Kỷ lục tính từ mọi buổi đã chạy, cả buổi ghi bằng RunCheer (<EstTag />, đo dọc tuyến), buổi thêm từ file đồng hồ (<FileTag />) và buổi chạy tự do đo bằng GPS điện thoại (<GpsTag />). Đoạn nhanh nhất trong buổi dài cũng được tính (ví dụ 5 km nhanh nhất trong buổi 10 km). Đoạn mất dữ liệu, lúc đồng hồ tạm dừng và đoạn nhanh hơn 2:00 /km không được tính. Kỷ lục lập trong một giải chạy được in lên bằng khen của giải đó (trong app).
      </p>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Result page: the records this run set

/** The records a run set, compared with the runs before it only. */
export function useNewRecords(row: RunRow): NewRecord[] {
  const { rows } = useRunRows();
  return useMemo(() => {
    if (!rows) return [];
    const all = rows.map(recordRunOf);
    const me = all.find((r) => r.sessionId === row.result.session.id);
    return me ? newRecordsOf(me, all) : [];
  }, [rows, row]);
}

/** Under a run's figures: "N kỷ lục mới!". */
export function RunRecords({ row }: { row: RunRow }) {
  const fresh = useNewRecords(row);
  if (fresh.length === 0) return null;
  return (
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
  );
}
