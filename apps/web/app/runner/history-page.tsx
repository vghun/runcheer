'use client';

import { formatPace, runMap, runSummary, type KmSplit, type LatLon, type ProgressSample, type RunSummary } from '@runcheer/geo-core';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { SectionHead } from '../chrome';
import { RouteMap3D } from '../route-map-3d';
import { clock } from '../spectator/splits';
import { RunnerShell, useRunner } from './runner-shell';

interface SessionSummary {
  id: string;
  raceName?: string;
  raceId?: string;
  startedAt: number;
  endedAt?: number;
  status: 'LIVE' | 'ENDED';
}

interface RunResult {
  session: SessionSummary;
  routeName?: string;
  samples: ProgressSample[];
  /** Sent by API versions from 13/12/2026 on. */
  route?: { points: LatLon[] };
  checkpoints?: Array<LatLon & { name: string; type?: string }>;
}

const km = (meters: number, digits = 2) => (meters / 1000).toLocaleString('vi-VN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const paceText = (secondsPerKm: number) => formatPace({ secondsPerKm }).replace(' /km', '');
const dateText = (ms: number) => new Date(ms).toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' });
const timeText = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
const titleOf = (r: { session: SessionSummary; routeName?: string }) => r.session.raceName ?? r.routeName ?? 'Buổi chạy';

function EstTag() {
  return <span className="sp-tag est" title="Tính từ tiến độ ước tính dọc tuyến (route matching)">ESTIMATED</span>;
}

/** Every finished run, newest first, each with distance, time and average pace worked out by geo-core. */
export function HistoryPage() {
  return (
    <RunnerShell active="history">
      <HistoryList />
    </RunnerShell>
  );
}

function HistoryList() {
  const { call } = useRunner();
  const [rows, setRows] = useState<Array<{ result: RunResult; summary: RunSummary }>>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    void (async () => {
      try {
        const { sessions } = await call<{ sessions: SessionSummary[] }>('/sessions');
        const ended = sessions.filter((s) => s.status === 'ENDED').sort((a, b) => b.startedAt - a.startedAt).slice(0, 50);
        const results = await Promise.all(ended.map((s) => call<RunResult>(`/sessions/${encodeURIComponent(s.id)}/result`)));
        setRows(results.map((result) => ({ result, summary: runSummary(result.samples, result.session.startedAt) })));
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Không tải được lịch sử.');
      }
    })();
  }, [call]);

  return (
    <>
      <section className="sp-section">
        <SectionHead eyebrow="Đã chạy" title="Lịch sử race" aside={<EstTag />} />
        {error && <p className="rn-err" role="alert">{error}</p>}
        {!rows && !error && <p className="rn-empty">Đang tải…</p>}
        {rows && rows.length === 0 && <p className="rn-empty">Chưa có buổi chạy nào kết thúc. Kết quả sẽ hiện ở đây sau mỗi race.</p>}
        {rows && rows.length > 0 && (
          <ul className="hs-list">
            {rows.map(({ result, summary }) => (
              <li key={result.session.id}>
                <Link href={`/history/${result.session.id}`} className="hs-row">
                  <span className="hs-when">
                    <b>{dateText(result.session.startedAt)}</b>
                    <small>{timeText(result.session.startedAt)}</small>
                  </span>
                  <span className="hs-name">{titleOf(result)}</span>
                  <span className="hs-nums">
                    <span><b>{km(summary.distanceMeters)}</b> km</span>
                    <span><b>{summary.durationSeconds !== undefined ? clock(summary.durationSeconds) : '—'}</b></span>
                    <span><b>{summary.averagePace ? paceText(summary.averagePace.secondsPerKm) : '—'}</b> /km</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <p className="sp-legend">Cự ly đo dọc tuyến GPX từ vị trí GPS đã khớp tuyến, không phải quãng GPS thô; có thể khác số trên đồng hồ.</p>
      </section>
    </>
  );
}

/** One run: totals, pace chart, and the table of each km with the fastest and slowest marked. */
export function RunResultPage({ sessionId }: { sessionId: string }) {
  return (
    <RunnerShell active="history">
      <RunResultView sessionId={sessionId} />
    </RunnerShell>
  );
}

function RunResultView({ sessionId }: { sessionId: string }) {
  const { call } = useRunner();
  const [result, setResult] = useState<RunResult>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    call<RunResult>(`/sessions/${encodeURIComponent(sessionId)}/result`)
      .then(setResult)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Không tải được kết quả.'));
  }, [call, sessionId]);

  if (error) return <section className="sp-section"><p className="rn-err" role="alert">{error}</p><Link href="/history">← Lịch sử race</Link></section>;
  if (!result) return <section className="sp-section"><p className="rn-empty">Đang tải…</p></section>;

  const summary = runSummary(result.samples, result.session.startedAt);
  const live = result.session.status === 'LIVE';
  return (
    <>
      <section className="sp-section">
        <Link href="/history" className="hs-back">← Lịch sử race</Link>
        <h1 className="hs-title">{titleOf(result)}</h1>
        <p className="hs-sub">
          {dateText(result.session.startedAt)} · bắt đầu {timeText(result.session.startedAt)}
          {live ? ' · đang chạy' : ''}
        </p>
        <div className="hs-stats">
          <div className="hs-stat hs-stat-main"><small>Cự ly</small><b>{km(summary.distanceMeters)}</b><em>km</em></div>
          <div className="hs-stat"><small>Tổng thời gian</small><b>{summary.durationSeconds !== undefined ? clock(summary.durationSeconds) : '—'}</b></div>
          <div className="hs-stat"><small>Pace trung bình</small><b>{summary.averagePace ? paceText(summary.averagePace.secondsPerKm) : '—'}</b><em>/km</em></div>
        </div>
        <p className="sp-legend"><EstTag /> Tính dọc tuyến GPX từ tiến độ ước tính. Tổng thời gian tính tới lúc tới điểm xa nhất, không gồm lúc đứng chờ trước khi bấm Kết thúc.</p>
      </section>

      {result.route && result.route.points.length >= 2 ? (
        <section className="sp-section">
          <SectionHead eyebrow="Đã chạy" title="Bản đồ" aside={<EstTag />} />
          <RouteMap3D
            points={result.route.points}
            checkpoints={(result.checkpoints ?? []).map((c) => ({ name: c.name, lat: c.lat, lon: c.lon, ...(c.type ? { type: c.type } : {}) }))}
            run={runMap(result.route.points, summary)}
          />
          <p className="sp-legend">Đoạn xanh là phần tuyến đã chạy, mỗi mốc là cuối một km kèm pace (xanh: nhanh nhất, đỏ: chậm nhất). Vẽ trên tuyến GPX từ tiến độ ước tính; đường GPS thô không được lưu.</p>
        </section>
      ) : null}

      <section className="sp-section">
        <SectionHead eyebrow="Từng km" title="Biểu đồ pace" aside={<EstTag />} />
        <PaceChart summary={summary} />
      </section>

      <section className="sp-section">
        <SectionHead eyebrow="Từng km" title="Bảng pace" aside={<EstTag />} />
        <PaceTable summary={summary} live={live} />
      </section>
    </>
  );
}

const markOf = (s: KmSplit, summary: RunSummary) => (s.index === summary.fastestIndex ? 'fast' : s.index === summary.slowestIndex ? 'slow' : undefined);

/** Columns, one per km: taller is faster (relative to this run). Gaps in the data are shown as gaps. */
function PaceChart({ summary }: { summary: RunSummary }) {
  const known = summary.splits.filter((s) => s.pace);
  if (known.length === 0) return <p className="rn-empty">Chưa đủ dữ liệu để vẽ biểu đồ.</p>;
  const paces = known.map((s) => s.pace!.secondsPerKm);
  const fastest = Math.min(...paces);
  const slowest = Math.max(...paces);
  const span = Math.max(slowest - fastest, 1);
  const H = 160;
  const barW = 36;
  const gap = 14;
  const W = summary.splits.length * (barW + gap) + gap;
  return (
    <div className="hs-chart" role="img" aria-label={`Biểu đồ pace ${summary.splits.length} km`}>
      <svg viewBox={`0 0 ${W} ${H + 46}`} width={W} height={H + 46}>
        <line x1="0" x2={W} y1={H} y2={H} stroke="var(--line-strong)" />
        {summary.splits.map((s, i) => {
          const x = gap + i * (barW + gap);
          const label = s.partial ? `${km(s.toMeters - s.fromMeters)} km` : `KM ${s.index}`;
          if (!s.pace) {
            return (
              <g key={s.index}>
                <rect x={x} y={H - 24} width={barW} height={24} rx="8" fill="none" stroke="var(--line-strong)" strokeDasharray="4 4" />
                <text x={x + barW / 2} y={H + 18} textAnchor="middle" className="hs-chart-x">{label}</text>
                <text x={x + barW / 2} y={H - 32} textAnchor="middle" className="hs-chart-v">?</text>
              </g>
            );
          }
          // 100 % for the fastest km, 30 % for the slowest.
          const h = (H - 26) * (1 - ((s.pace.secondsPerKm - fastest) / span) * 0.7);
          const mark = markOf(s, summary);
          return (
            <g key={s.index}>
              <rect x={x} y={H - h} width={barW} height={h} rx="8" className={`hs-bar${mark ? ` ${mark}` : ''}${s.partial ? ' partial' : ''}`} />
              <text x={x + barW / 2} y={H - h - 8} textAnchor="middle" className="hs-chart-v">{paceText(s.pace.secondsPerKm)}</text>
              <text x={x + barW / 2} y={H + 18} textAnchor="middle" className="hs-chart-x">{label}</text>
            </g>
          );
        })}
      </svg>
      <p className="sp-legend">
        <span className="hs-key fast" /> nhanh nhất <span className="hs-key slow" /> chậm nhất · cột cao hơn là km nhanh hơn · ô viền đứt: không đủ dữ liệu (mất GPS)
      </p>
    </div>
  );
}

function PaceTable({ summary, live }: { summary: RunSummary; live: boolean }) {
  if (summary.splits.length === 0) return <p className="rn-empty">Chưa chạy đủ quãng đường để tính pace từng km.</p>;
  return (
    <table className="hs-table">
      <thead>
        <tr><th>Km</th><th>Quãng</th><th>Thời gian</th><th>Pace</th></tr>
      </thead>
      <tbody>
        {summary.splits.map((s) => {
          const mark = markOf(s, summary);
          return (
            <tr key={s.index} className={mark ?? undefined}>
              <td>
                <b>{s.index}</b>
                {mark === 'fast' ? <span className="hs-badge fast">Nhanh nhất</span> : null}
                {mark === 'slow' ? <span className="hs-badge slow">Chậm nhất</span> : null}
                {s.partial ? <span className="hs-badge">{live ? 'đang chạy' : 'đoạn cuối'} · {km(s.toMeters - s.fromMeters)} km</span> : null}
              </td>
              <td>{km(s.toMeters - s.fromMeters)} km</td>
              {s.status === 'OK' && s.pace && s.seconds !== undefined ? (
                <>
                  <td>{clock(s.seconds)}</td>
                  <td><b>{paceText(s.pace.secondsPerKm)}</b> /km</td>
                </>
              ) : (
                <td colSpan={2} className="hs-none">Không đủ dữ liệu (mất GPS)</td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
