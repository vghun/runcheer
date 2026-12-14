'use client';

import { activityOverview, activitySourceLabel, readActivityFile, runMap, thinActivity, type ActivityOverview, type ImportPayload } from '@runcheer/geo-core';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { RouteMap3D } from '../route-map-3d';
import { clock } from '../spectator/splits';
import { ApiError, type RaceSummary, type SessionSummary } from './api';
import { dateText, FileTag, km, PaceTable, paceText, timeText } from './history-page';
import { RunnerShell, useRunner } from './runner-shell';

type Picked =
  | { kind: 'idle' }
  | { kind: 'reading'; fileName: string }
  | { kind: 'course'; fileName: string }
  | { kind: 'unreadable'; fileName: string; reason: string }
  | { kind: 'ready'; fileName: string; payload: ImportPayload; overview: ActivityOverview };

interface Duplicate {
  id: string;
  startedAt: number;
  raceName?: string;
}

/** YYYY-MM-DD of a moment on the Vietnamese calendar (the day the Runner sees). */
const vnDay = (ms: number) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });

const ACCEPT = '.tcx,.fit,.gpx,.zip,application/gpx+xml,application/zip,application/octet-stream,text/xml';

function ImportRun() {
  const { call } = useRunner();
  const router = useRouter();
  const [picked, setPicked] = useState<Picked>({ kind: 'idle' });
  const [races, setRaces] = useState<RaceSummary[]>();
  /** A race id, or '' for "a new entry". */
  const [raceId, setRaceId] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [duplicate, setDuplicate] = useState<Duplicate>();

  useEffect(() => {
    call<{ races: RaceSummary[] }>('/races')
      .then((r) => setRaces(r.races))
      .catch(() => setRaces([]));
  }, [call]);

  // Races of the same day that have no run yet and whose start time has passed: the run probably belongs to one.
  const candidates = useMemo(() => {
    if (picked.kind !== 'ready' || !races) return [];
    const day = vnDay(picked.payload.startedAt);
    return races
      .filter((r) => !r.sessionId && r.status !== 'LIVE' && r.status !== 'FINISHED' && r.scheduledStartAt <= Date.now() && vnDay(r.scheduledStartAt) === day)
      .sort((a, b) => Math.abs(a.scheduledStartAt - picked.payload.startedAt) - Math.abs(b.scheduledStartAt - picked.payload.startedAt));
  }, [picked, races]);

  useEffect(() => {
    setRaceId(candidates.length === 1 ? candidates[0]!.id : '');
  }, [candidates]);

  async function onFile(file: File) {
    setError(undefined);
    setDuplicate(undefined);
    setPicked({ kind: 'reading', fileName: file.name });
    try {
      const result = readActivityFile(file.name, new Uint8Array(await file.arrayBuffer()));
      if (result.kind === 'COURSE') return setPicked({ kind: 'course', fileName: file.name });
      if (result.kind === 'UNREADABLE') return setPicked({ kind: 'unreadable', fileName: file.name, reason: result.reason });
      const payload = thinActivity(result.activity);
      setName(payload.name ?? `Buổi chạy ${vnDay(payload.startedAt).slice(8, 10)}/${vnDay(payload.startedAt).slice(5, 7)}`);
      setPicked({ kind: 'ready', fileName: file.name, payload, overview: activityOverview(payload) });
    } catch {
      setPicked({ kind: 'unreadable', fileName: file.name, reason: 'Không đọc được file này.' });
    }
  }

  async function save(replaceSessionId?: string) {
    if (picked.kind !== 'ready') return;
    setBusy(true);
    setError(undefined);
    try {
      const { session } = await call<{ session: SessionSummary }>('/sessions/import', {
        method: 'POST',
        json: {
          activity: picked.payload,
          ...(raceId ? { raceId } : { name: name.trim() || undefined }),
          ...(replaceSessionId ? { replaceSessionId } : {}),
        },
      });
      router.push(`/history/${encodeURIComponent(session.id)}`);
    } catch (e) {
      setBusy(false);
      if (e instanceof ApiError && e.code === 'DUPLICATE' && e.data?.['duplicate']) {
        setDuplicate(e.data['duplicate'] as Duplicate);
        return;
      }
      setError(e instanceof Error ? e.message : 'Có lỗi xảy ra.');
    }
  }

  const fileInput = <input type="file" accept={ACCEPT} onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />;
  const other = (
    <label className="sp-btn rn-file">
      Chọn file khác
      {fileInput}
    </label>
  );

  return (
    <div className="rn-page nr-page">
      <div className="rn-intro">
        <span className="eyebrow">Lịch sử race</span>
        <h1 className="rn-h1">Thêm buổi đã chạy</h1>
        <p>
          Chọn file của buổi chạy tải từ Garmin Connect hoặc Strava (.tcx, .fit, .gpx hay .zip). File được đọc ngay trên máy bạn; chỉ đường chạy, thời gian, nhịp tim và nhịp chân được gửi lên, không gửi nguyên file.
        </p>
      </div>

      {(picked.kind === 'idle' || picked.kind === 'reading') && (
        <>
          <label
            className="rn-drop"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const file = e.dataTransfer.files?.[0];
              if (file) void onFile(file);
            }}
          >
            <span className="rn-drop-plus" aria-hidden>+</span>
            <b>{picked.kind === 'reading' ? 'Đang đọc file…' : 'Chọn file buổi chạy'}</b>
            <span>hoặc kéo thả vào đây · .tcx · .fit · .gpx · .zip</span>
            {fileInput}
          </label>
          <div className="im-how">
            <div>
              <b>Garmin Connect</b>
              <span>Mở hoạt động → biểu tượng bánh răng → "Xuất bản gốc" (file .zip) hoặc "Xuất sang TCX".</span>
            </div>
            <div>
              <b>Strava</b>
              <span>Mở hoạt động trên web → nút "…" → "Xuất GPX" (hoặc "Xuất bản gốc").</span>
            </div>
          </div>
        </>
      )}

      {picked.kind === 'course' && (
        <div className="rn-reject" role="alert">
          <b>File này là tuyến, không phải buổi đã chạy · {picked.fileName}</b>
          <p className="im-p">File tuyến (course) không có giờ chạy từng điểm. Dùng nó để tạo race sắp tới.</p>
          <div className="rn-actions">
            <Link href="/runs/new" className="sp-btn primary">Tạo race với tuyến này</Link>
            {other}
          </div>
        </div>
      )}

      {picked.kind === 'unreadable' && (
        <div className="rn-reject" role="alert">
          <b>Không đọc được · {picked.fileName}</b>
          <p className="im-p">{picked.reason}</p>
          {other}
        </div>
      )}

      {picked.kind === 'ready' && (
        <Preview
          picked={picked}
          fileInput={fileInput}
          candidates={candidates}
          raceId={raceId}
          setRaceId={setRaceId}
          name={name}
          setName={setName}
          busy={busy}
          error={error}
          duplicate={duplicate}
          onSave={save}
        />
      )}

      {picked.kind !== 'ready' && <Link href="/history" className="rn-back">← Lịch sử race</Link>}
    </div>
  );
}

function Preview({
  picked,
  fileInput,
  candidates,
  raceId,
  setRaceId,
  name,
  setName,
  busy,
  error,
  duplicate,
  onSave,
}: {
  picked: Extract<Picked, { kind: 'ready' }>;
  fileInput: React.ReactNode;
  candidates: RaceSummary[];
  raceId: string;
  setRaceId: (id: string) => void;
  name: string;
  setName: (v: string) => void;
  busy: boolean;
  error?: string | undefined;
  duplicate?: Duplicate | undefined;
  onSave: (replaceSessionId?: string) => Promise<void>;
}) {
  const { payload, overview: o } = picked;
  const label = activitySourceLabel(payload.source, payload.device);
  const hasMetrics = o.metrics.some((m) => m.avgHeartRate !== undefined || m.avgCadence !== undefined);
  const map = useMemo(() => (o.path.length >= 2 ? runMap(o.path, o.summary, o.pathDistances) : undefined), [o]);

  return (
    <div className="nr-grid">
      <div className="nr-left">
        <div className="rn-filebar">
          <i aria-hidden />
          <span>{picked.fileName}</span>
          <label className="rn-filebar-change">
            Đổi file
            {fileInput}
          </label>
        </div>
        {map ? (
          <>
            <RouteMap3D points={o.path} run={map} />
            <p className="sp-legend">Đường đồng hồ ghi, mỗi mốc là cuối một km theo đồng hồ, kèm pace (xanh: nhanh nhất, đỏ: chậm nhất).</p>
          </>
        ) : (
          <p className="sp-note warn">File không có tọa độ: không vẽ được bản đồ.</p>
        )}
      </div>

      <div className="nr-right">
        <p className="hs-sub">
          {dateText(payload.startedAt)} · bắt đầu {timeText(payload.startedAt)} · <FileTag label={label} />
        </p>
        <div className="rn-summary two">
          <div className="sp-stat"><small>Cự ly</small><b>{km(o.distanceMeters)} km</b></div>
          <div className="sp-stat"><small>{o.timerFromDevice ? 'Thời gian (đồng hồ)' : 'Tổng thời gian'}</small><b>{clock(o.durationSeconds)}</b></div>
          <div className="sp-stat"><small>Pace trung bình</small><b>{o.averagePaceSecondsPerKm !== undefined ? `${paceText(o.averagePaceSecondsPerKm)} /km` : '—'}</b></div>
        </div>
        {payload.distanceFromPositions ? <p className="sp-note warn">File không ghi cự ly của đồng hồ: cự ly cộng từ tọa độ, có thể lệch vài phần trăm.</p> : null}
        {!o.timerFromDevice ? <p className="sp-note warn">File không có thời gian đồng hồ: tính từ điểm đầu tới điểm cuối, gồm cả lúc tạm dừng.</p> : null}

        {duplicate ? (
          <div className="rn-box im-dup" role="alert">
            <div className="rn-box-head">
              <b>Buổi này đã có trong Lịch sử</b>
              <span>
                {duplicate.raceName ? `${duplicate.raceName} · ` : ''}
                {dateText(duplicate.startedAt)} · bắt đầu {timeText(duplicate.startedAt)}. Không thêm dòng thứ hai.
              </span>
            </div>
            <div className="rn-actions">
              <Link href={`/history/${encodeURIComponent(duplicate.id)}`} className="sp-btn">Mở buổi đã có</Link>
              <button type="button" className="sp-btn primary" disabled={busy} onClick={() => void onSave(duplicate.id)}>
                {busy ? 'Đang thay…' : 'Thay bằng file này'}
              </button>
            </div>
          </div>
        ) : (
          <form
            className="rn-form"
            onSubmit={(e) => {
              e.preventDefault();
              void onSave();
            }}
          >
            {candidates.length > 0 ? (
              <fieldset className="im-races">
                <legend>Gắn vào race</legend>
                {candidates.map((r) => (
                  <label key={r.id} className={raceId === r.id ? 'on' : undefined}>
                    <input type="radio" name="race" checked={raceId === r.id} onChange={() => setRaceId(r.id)} />
                    <span><b>{r.name}</b> <small>xuất phát {timeText(r.scheduledStartAt)}</small></span>
                  </label>
                ))}
                <label className={raceId === '' ? 'on' : undefined}>
                  <input type="radio" name="race" checked={raceId === ''} onChange={() => setRaceId('')} />
                  <span><b>Không, tạo mục mới</b></span>
                </label>
              </fieldset>
            ) : null}
            {raceId === '' ? (
              <div>
                <label htmlFor="im-name">Tên buổi chạy</label>
                <input id="im-name" type="text" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
              </div>
            ) : null}
            {error && <p className="rn-err" role="alert">{error}</p>}
            <div className="rn-actions">
              <button className="sp-btn primary rn-big" type="submit" disabled={busy}>
                {busy ? <span className="au-spin" aria-hidden /> : null}
                {busy ? 'Đang thêm…' : 'Thêm vào Lịch sử'}
              </button>
              <Link href="/history" className="rn-quiet">Huỷ</Link>
            </div>
          </form>
        )}
      </div>
      <div className="im-table">
        <PaceTable summary={o.summary} live={false} file {...(hasMetrics ? { metrics: o.metrics } : {})} />
        {hasMetrics ? <p className="sp-legend">Nhịp tim và nhịp chân (bước/phút) chỉ bạn xem được; cổ động viên, HLV và người theo dõi bạn không thấy.</p> : null}
      </div>
    </div>
  );
}

export function ImportPage() {
  return (
    <RunnerShell active="history">
      <ImportRun />
    </RunnerShell>
  );
}
