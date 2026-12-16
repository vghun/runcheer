'use client';

import { AwardNote, ReplaceWithFileButton, type AwardView, type ResultRace } from './award-note';
import { KindChip } from './race-kind';
import { RunRecords } from './records';
import { ShareImageButton, shareInputOf } from './share-image';
import {
  activitySourceLabel,
  DEFAULT_RACE_START_CONFIG,
  formatPace,
  freeRunOverview,
  runMap,
  runSummary,
  skippedNotice,
  storedImportOverview,
  type KmMetrics,
  type KmSplit,
  type LatLon,
  type MetricSample,
  type ProgressSample,
  type RunMap,
  type RunSummary,
} from '@runcheer/geo-core';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { SectionHead } from '../chrome';
import { RouteMap3D } from '../route-map-3d';
import { clock } from '../spectator/splits';
import { RunnerShell, useRunner } from './runner-shell';

import type { RaceSummary, SessionSummary } from './api';

export interface RunResult {
  session: SessionSummary;
  routeName?: string;
  samples: ProgressSample[];
  /** Sent by API versions from 13/12/2026 on. */
  route?: { points: LatLon[] };
  checkpoints?: Array<LatLon & { name: string; type?: string }>;
  /** A run imported from a watch file (label FILE). */
  import?: { source: 'GARMIN' | 'STRAVA' | 'OTHER' | 'PHONE'; device?: string; timerSeconds?: number; distanceMeters: number; routeDistances: number[] };
  /** Heart rate / cadence: only ever sent to the owner. */
  metrics?: MetricSample[];
  /** The planned route of the race an imported run belongs to. */
  raceRoute?: { points: LatLon[] };
  /** The race this run belongs to, with what the Runner said it is (own results only). */
  race?: ResultRace;
  /** Whether the race earned the award (own results only; the award itself is in the app). */
  award?: AwardView;
}

/** History filter (owner's decision 14/12/2026): races ("Giải chạy") and everything else ("Tập"). */
type Filter = 'ALL' | 'EVENT' | 'TRAINING';
const isEvent = (r: RunResult) => r.race?.kind === 'EVENT';

/** What the history shows for one run: from the app's estimated progress (ESTIMATED) or from a watch file (FILE). */
export interface RunView {
  file: boolean;
  /** A free run ("Chạy ngay" in the app): the phone's GPS, no route (label GPS). `file` is true too: drawn like a file. */
  gps?: boolean;
  /** "Từ Garmin · Forerunner 55" for an imported run. */
  sourceLabel?: string;
  distanceMeters: number;
  durationSeconds?: number;
  averagePaceSecondsPerKm?: number;
  summary: RunSummary;
  metrics?: KmMetrics[];
  map?: RunMap;
}

export function analyzeRun(result: RunResult): RunView {
  const points = result.route?.points ?? [];
  if (result.import?.source === 'PHONE') {
    const o = freeRunOverview({
      startedAt: result.session.startedAt,
      samples: result.samples,
      distanceMeters: result.import.distanceMeters,
      ...(result.import.timerSeconds !== undefined ? { movingSeconds: result.import.timerSeconds } : {}),
    });
    return {
      file: true,
      gps: true,
      sourceLabel: activitySourceLabel('PHONE'),
      distanceMeters: o.distanceMeters,
      durationSeconds: o.durationSeconds,
      ...(o.averagePaceSecondsPerKm !== undefined ? { averagePaceSecondsPerKm: o.averagePaceSecondsPerKm } : {}),
      summary: o.summary,
      ...(points.length >= 2 ? { map: runMap(points, o.summary, result.import.routeDistances) } : {}),
    };
  }
  if (result.import) {
    const o = storedImportOverview({
      startedAt: result.session.startedAt,
      samples: result.samples,
      metrics: result.metrics ?? [],
      distanceMeters: result.import.distanceMeters,
      ...(result.import.timerSeconds !== undefined ? { timerSeconds: result.import.timerSeconds } : {}),
    });
    const hasMetrics = o.metrics.some((m) => m.avgHeartRate !== undefined || m.avgCadence !== undefined);
    return {
      file: true,
      sourceLabel: activitySourceLabel(result.import.source, result.import.device),
      distanceMeters: o.distanceMeters,
      durationSeconds: o.durationSeconds,
      ...(o.averagePaceSecondsPerKm !== undefined ? { averagePaceSecondsPerKm: o.averagePaceSecondsPerKm } : {}),
      summary: o.summary,
      ...(hasMetrics ? { metrics: o.metrics } : {}),
      ...(points.length >= 2 ? { map: runMap(points, o.summary, result.import.routeDistances) } : {}),
    };
  }
  const summary = runSummary(result.samples, result.session.startedAt);
  return {
    file: false,
    distanceMeters: summary.distanceMeters,
    ...(summary.durationSeconds !== undefined ? { durationSeconds: summary.durationSeconds } : {}),
    ...(summary.averagePace ? { averagePaceSecondsPerKm: summary.averagePace.secondsPerKm } : {}),
    summary,
    ...(points.length >= 2 ? { map: runMap(points, summary) } : {}),
  };
}

export const km = (meters: number, digits = 2) => (meters / 1000).toLocaleString('vi-VN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const paceText = (secondsPerKm: number) => formatPace({ secondsPerKm }).replace(' /km', '');
export const dateText = (ms: number) => new Date(ms).toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' });
export const timeText = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
const titleOf = (r: { session: SessionSummary; routeName?: string }) => r.session.raceName ?? r.routeName ?? 'Buổi chạy';

export function EstTag() {
  return <span className="sp-tag est" title="Tính từ tiến độ ước tính dọc tuyến (route matching)">ESTIMATED</span>;
}

/** FILE: the numbers are the watch's (or the running app's), read from the file the Runner added. */
export function FileTag({ label }: { label?: string | undefined }) {
  return <span className="sp-tag file" title="Đọc từ file đồng hồ / ứng dụng chạy mà bạn đã thêm">FILE{label ? ` · ${label.replace(/^Từ /, '')}` : ''}</span>;
}

/** GPS: a free run measured by the phone's own GPS (no route). */
export function GpsTag() {
  return <span className="sp-tag" title="Cộng từ các điểm GPS của điện thoại, không có tuyến">GPS · điện thoại</span>;
}

const SourceTag = ({ view }: { view: RunView }) => (view.gps ? <GpsTag /> : view.file ? <FileTag label={view.sourceLabel} /> : <EstTag />);

/** "Lịch sử" has two parts (owner's decision 14/12/2026): the runs, and the personal records. */
export function HistoryTabs({ on }: { on: 'runs' | 'records' }) {
  return (
    <nav className="tt-tabs" aria-label="Lịch sử">
      <Link href="/history" className={on === 'runs' ? 'on' : ''} aria-current={on === 'runs' ? 'page' : undefined}>Các buổi</Link>
      <Link href="/history/records" className={on === 'records' ? 'on' : ''} aria-current={on === 'records' ? 'page' : undefined}>Kỷ lục</Link>
    </nav>
  );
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
  const [rows, setRows] = useState<Array<{ result: RunResult; view: RunView }>>();
  const [error, setError] = useState<string>();
  /** Races whose day passed without a run (3 h after the start time, when auto start gives up); same rule as the app. */
  const [missed, setMissed] = useState<RaceSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [filter, setFilter] = useState<Filter>('ALL');
  const shown = rows?.filter((r) => filter === 'ALL' || (filter === 'EVENT') === isEvent(r.result));

  useEffect(() => {
    void (async () => {
      try {
        const [{ sessions }, { races }] = await Promise.all([call<{ sessions: SessionSummary[] }>('/sessions'), call<{ races: RaceSummary[] }>('/races')]);
        const now = Date.now();
        setMissed(
          races
            .filter((r) => (r.status === 'DRAFT' || r.status === 'SHARED') && now > r.scheduledStartAt + DEFAULT_RACE_START_CONFIG.autoStartGiveUpMs)
            .sort((a, b) => b.scheduledStartAt - a.scheduledStartAt),
        );
        const ended = sessions.filter((s) => s.status === 'ENDED').sort((a, b) => b.startedAt - a.startedAt).slice(0, 50);
        const results = await Promise.all(ended.map((s) => call<RunResult>(`/sessions/${encodeURIComponent(s.id)}/result`)));
        setRows(results.map((result) => ({ result, view: analyzeRun(result) })));
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Không tải được lịch sử.');
      }
    })();
  }, [call, reload]);

  const deleteMissed = async (r: RaceSummary) => {
    if (!confirm(`Xoá race "${r.name}"? Liên kết và lời nhắn của race cũng bị xoá. Không khôi phục được.`)) return;
    setBusy(true);
    try {
      await call(`/races/${encodeURIComponent(r.id)}`, { method: 'DELETE' });
      setReload((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không xoá được.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className="sp-section">
        <SectionHead eyebrow="Đã chạy" title="Lịch sử" aside={<Link href="/history/import" className="sp-btn primary">+ Thêm buổi đã chạy</Link>} />
        <HistoryTabs on="runs" />
        {error && <p className="rn-err" role="alert">{error}</p>}
        {!rows && !error && <p className="rn-empty">Đang tải…</p>}
        {rows && rows.length === 0 && (
          <p className="rn-empty">
            Chưa có buổi chạy nào kết thúc. Kết quả sẽ hiện ở đây sau mỗi race. Buổi đã chạy bằng đồng hồ Garmin hay Strava: <Link href="/history/import">thêm từ file</Link>.
          </p>
        )}
        {rows && rows.length > 0 && (
          <div className="hs-filter" role="group" aria-label="Lọc">
            {(
              [
                ['ALL', 'Tất cả'],
                ['EVENT', 'Giải chạy'],
                ['TRAINING', 'Tập'],
              ] as const
            ).map(([key, label]) => (
              <button key={key} type="button" className={filter === key ? 'on' : ''} aria-pressed={filter === key} onClick={() => setFilter(key)}>
                {label}
              </button>
            ))}
          </div>
        )}
        {shown && shown.length > 0 && <RunRows rows={shown} hrefOf={(id) => `/history/${id}`} />}
        {rows && rows.length > 0 && shown?.length === 0 && <p className="rn-empty">{filter === 'EVENT' ? 'Chưa có giải chạy nào.' : 'Chưa có buổi tập nào.'}</p>}
        <p className="sp-legend">
          <EstTag /> Buổi ghi bằng RunCheer: cự ly đo dọc tuyến GPX từ vị trí GPS đã khớp tuyến, có thể khác số trên đồng hồ. <FileTag /> Buổi thêm từ file: số của đồng hồ. <GpsTag /> Buổi chạy tự do trong app (không có tuyến): cự ly cộng từ GPS điện thoại.
        </p>
      </section>
      {missed.length > 0 && (
        <section className="sp-section">
          <SectionHead eyebrow="Không có buổi chạy" title="Race đã qua, không chạy" />
          <ul className="hs-list">
            {missed.map((r) => (
              <li key={r.id}>
                <div className="hs-row hs-missed">
                  <span className="hs-when">
                    <b>{dateText(r.scheduledStartAt)}</b>
                    <small>{timeText(r.scheduledStartAt)}</small>
                  </span>
                  <span className="hs-name">
                    <Link href={`/runs/${r.id}`}>{r.name}</Link>
                    <small className="hs-src">Dự kiến xuất phát, không bắt đầu</small>
                  </span>
                  <button type="button" className="rl-text-del" disabled={busy} onClick={() => void deleteMissed(r)}>Xoá</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** Finished runs, newest first: date, name, source, distance, time and pace (worked out by `analyzeRun`). */
export function RunRows({ rows, hrefOf }: { rows: Array<{ result: RunResult; view: RunView }>; hrefOf: (sessionId: string) => string }) {
  return (
    <ul className="hs-list">
      {rows.map(({ result, view }) => (
        <li key={result.session.id}>
          <Link href={hrefOf(result.session.id)} className="hs-row">
            <span className="hs-when">
              <b>{dateText(result.session.startedAt)}</b>
              <small>{timeText(result.session.startedAt)}</small>
            </span>
            <span className="hs-name">
              {titleOf(result)}
              <small className="hs-src">
                {result.race || result.award ? <KindChip info={result.race} /> : null} {view.file ? view.sourceLabel : 'Ghi bằng RunCheer · ước tính'}
              </small>
            </span>
            <span className="hs-nums">
              <span><b>{km(view.distanceMeters)}</b> km</span>
              <span><b>{view.durationSeconds !== undefined ? clock(view.durationSeconds) : '—'}</b></span>
              <span><b>{view.averagePaceSecondsPerKm !== undefined ? paceText(view.averagePaceSecondsPerKm) : '—'}</b> /km</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** One run: totals, pace chart, and the table of each km with the fastest and slowest marked. */
export function RunResultPage({ sessionId }: { sessionId: string }) {
  return (
    <RunnerShell active="history">
      <RunResultView path={`/sessions/${encodeURIComponent(sessionId)}/result`} back={{ href: '/history', label: 'Lịch sử' }} own />
    </RunnerShell>
  );
}

/**
 * The result page of one run, read from `path`: the Runner's own (`/sessions/:id/result`) or a followed Runner's
 * (`/people/:id/sessions/:sid/result`, never with heart rate). `own` only changes the wording.
 */
export function RunResultView({ path, back, own = false }: { path: string; back: { href: string; label: string }; own?: boolean }) {
  const { call } = useRunner();
  const [result, setResult] = useState<RunResult>();
  const [error, setError] = useState<string>();
  const [reload, setReload] = useState(0);

  useEffect(() => {
    call<RunResult>(path)
      .then(setResult)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Không tải được kết quả.'));
  }, [call, path, reload]);

  if (error) return <section className="sp-section"><p className="rn-err" role="alert">{error}</p><Link href={back.href}>← {back.label}</Link></section>;
  if (!result) return <section className="sp-section"><p className="rn-empty">Đang tải…</p></section>;

  const view = analyzeRun(result);
  const summary = view.summary;
  const live = result.session.status === 'LIVE';
  const tag = <SourceTag view={view} />;
  const shareInput = own && !live ? shareInputOf(result, view, titleOf(result)) : undefined;
  return (
    <>
      <section className="sp-section">
        <Link href={back.href} className="hs-back">← {back.label}</Link>
        <h1 className="hs-title">{titleOf(result)}</h1>
        {own && (result.race || result.award) ? <KindChip info={result.race} /> : null}
        <p className="hs-sub">
          {dateText(result.session.startedAt)} · bắt đầu {timeText(result.session.startedAt)}
          {live ? ' · đang chạy' : ''}
          {view.file ? ` · ${view.sourceLabel}` : ''}
        </p>
        <div className="hs-stats">
          <div className="hs-stat hs-stat-main"><small>Cự ly</small><b>{km(view.distanceMeters)}</b><em>km</em></div>
          <div className="hs-stat"><small>{view.gps ? 'Thời gian di chuyển' : view.file && result.import?.timerSeconds !== undefined ? 'Thời gian (đồng hồ)' : 'Tổng thời gian'}</small><b>{view.durationSeconds !== undefined ? clock(view.durationSeconds) : '—'}</b></div>
          <div className="hs-stat"><small>Pace trung bình</small><b>{view.averagePaceSecondsPerKm !== undefined ? paceText(view.averagePaceSecondsPerKm) : '—'}</b><em>/km</em></div>
        </div>
        {view.gps ? (
          <p className="sp-legend">{tag} Buổi chạy tự do, không có tuyến: cự ly cộng từ các điểm GPS của điện thoại sau khi bỏ nhiễu. Thời gian di chuyển không tính lúc tạm dừng hay đứng yên; pace từng km cũng vậy.</p>
        ) : view.file ? (
          <p className="sp-legend">
            {tag} {own ? 'Số đọc từ file bạn đã thêm.' : 'Số đọc từ file đồng hồ.'} Thời gian là lúc đồng hồ chạy (không tính lúc tạm dừng); pace từng km cũng bỏ các lúc tạm dừng.
            {result.import?.timerSeconds === undefined ? ' File không có thời gian đồng hồ: tính từ điểm đầu tới điểm cuối.' : ''}
          </p>
        ) : (
          <p className="sp-legend">{tag} Tính dọc tuyến GPX từ tiến độ ước tính. Tổng thời gian tính tới lúc tới điểm xa nhất, không gồm lúc đứng chờ trước khi bấm Kết thúc.</p>
        )}
        {own && !live ? (
          <>
            <AwardNote result={result} view={view} onChanged={() => setReload((n) => n + 1)} />
            <div className="rn-actions hs-share">
              {shareInput ? <ShareImageButton input={shareInput} /> : null}
              {!view.file ? <ReplaceWithFileButton result={result} view={view} onChanged={() => setReload((n) => n + 1)} /> : null}
              <RunRecords row={{ result, view }} />
            </div>
          </>
        ) : null}
      </section>

      {result.route && view.map ? (
        <section className="sp-section">
          <SectionHead eyebrow="Đã chạy" title="Bản đồ" aside={tag} />
          <RouteMap3D
            points={result.route.points}
            checkpoints={(result.checkpoints ?? []).map((c) => ({ name: c.name, lat: c.lat, lon: c.lon, ...(c.type ? { type: c.type } : {}) }))}
            run={view.map}
            {...(result.raceRoute && result.raceRoute.points.length >= 2 ? { plannedRoute: result.raceRoute.points } : {})}
          />
          {view.gps ? (
            <p className="sp-legend">Đường xanh là đường điện thoại ghi, mỗi mốc là cuối một km kèm pace (xanh: nhanh nhất, đỏ: chậm nhất).</p>
          ) : view.file ? (
            <p className="sp-legend">
              Đường xanh là đường đồng hồ ghi, mỗi mốc là cuối một km theo đồng hồ, kèm pace (xanh: nhanh nhất, đỏ: chậm nhất).
              {result.raceRoute ? ' Xám: tuyến race đã đặt.' : ''}
            </p>
          ) : (
            <p className="sp-legend">
              Đoạn xanh là phần tuyến đã chạy, mỗi mốc là cuối một km kèm pace (xanh: nhanh nhất, đỏ: chậm nhất).
              {view.map.skipped.length ? ' Nét đứt đỏ: phần tuyến bỏ qua.' : ''} Vẽ trên tuyến GPX từ tiến độ ước tính; đường GPS thô không được lưu.
            </p>
          )}
          {!view.file && skippedNotice(summary.skipped) ? <p className="hs-skip" role="note">{skippedNotice(summary.skipped)}</p> : null}
        </section>
      ) : null}

      <section className="sp-section">
        <SectionHead eyebrow="Từng km" title="Biểu đồ pace" aside={tag} />
        <PaceChart summary={summary} file={view.file && !view.gps} />
      </section>

      <section className="sp-section">
        <SectionHead eyebrow="Từng km" title="Bảng pace" aside={tag} />
        <PaceTable summary={summary} live={live} file={view.file && !view.gps} {...(view.metrics ? { metrics: view.metrics } : {})} />
        {view.metrics ? <p className="sp-legend">Nhịp tim và nhịp chân (bước/phút) lấy từ file; chỉ bạn xem được; cổ động viên, HLV và người theo dõi bạn không thấy.</p> : null}
      </section>
    </>
  );
}

const markOf = (s: KmSplit, summary: RunSummary) => (s.index === summary.fastestIndex ? 'fast' : s.index === summary.slowestIndex ? 'slow' : undefined);

/** Columns, one per km: taller is faster (relative to this run). Gaps in the data are shown as gaps. */
function PaceChart({ summary, file = false }: { summary: RunSummary; file?: boolean }) {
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
                <rect x={x} y={H - 24} width={barW} height={24} rx="8" fill="none" stroke={s.status === 'SKIPPED' ? 'var(--bad)' : 'var(--line-strong)'} strokeDasharray="4 4" />
                <text x={x + barW / 2} y={H + 18} textAnchor="middle" className="hs-chart-x">{label}</text>
                <text x={x + barW / 2} y={H - 32} textAnchor="middle" className="hs-chart-v">{s.status === 'SKIPPED' ? 'bỏ qua' : '?'}</text>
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
        <span className="hs-key fast" /> nhanh nhất <span className="hs-key slow" /> chậm nhất · cột cao hơn là km nhanh hơn · ô viền đứt: không đủ dữ liệu ({file ? 'file thiếu điểm' : 'mất GPS'}){summary.skipped.length ? ' · viền đỏ: có đoạn bỏ qua' : ''}
      </p>
    </div>
  );
}

export function PaceTable({ summary, live, file = false, metrics }: { summary: RunSummary; live: boolean; file?: boolean; metrics?: KmMetrics[] }) {
  const byKm = new Map((metrics ?? []).map((m) => [m.index, m]));
  const hasHr = (metrics ?? []).some((m) => m.avgHeartRate !== undefined);
  const hasCad = (metrics ?? []).some((m) => m.avgCadence !== undefined);
  if (summary.splits.length === 0) return <p className="rn-empty">Chưa chạy đủ quãng đường để tính pace từng km.</p>;
  return (
    <div className="hs-table-wrap">
    <table className="hs-table">
      <thead>
        <tr><th>Km</th><th>Quãng</th><th>Thời gian</th><th>Pace</th>{hasHr ? <th>Nhịp tim</th> : null}{hasCad ? <th>Nhịp chân</th> : null}</tr>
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
                <td colSpan={2} className="hs-none">{s.status === 'SKIPPED' ? 'Có đoạn bỏ qua (không chạy qua)' : `Không đủ dữ liệu (${file ? 'file thiếu điểm' : 'mất GPS'})`}</td>
              )}
              {hasHr ? <td>{byKm.get(s.index)?.avgHeartRate !== undefined ? <><b>{byKm.get(s.index)!.avgHeartRate}</b> <small>tối đa {byKm.get(s.index)!.maxHeartRate}</small></> : '—'}</td> : null}
              {hasCad ? <td>{byKm.get(s.index)?.avgCadence ?? '—'}</td> : null}
            </tr>
          );
        })}
      </tbody>
    </table>
    </div>
  );
}
