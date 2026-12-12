'use client';

import {
  analyzeStoredRoute,
  CHECKPOINT_TYPE_LABELS,
  classifyCheckpoints,
  DEFAULT_RACE_START_CONFIG,
  prepareSessionRoute,
  type PreparedRoute,
} from '@runcheer/geo-core';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { SectionHead } from '../chrome';
import { formatKm, formatMeters } from '../format';
import { MapSwitch, type MapMode } from '../map-switch';
import { newId } from '../new-id';
import { PROFILE_OVERLAY_INSET, ProfileOverlay } from '../profile-overlay';
import { RouteMap } from '../route-map';
import { RouteMap3D } from '../route-map-3d';
import type { RaceDetail, RaceSummary } from './api';
import { RunnerShell, useRunner } from './runner-shell';

type Ready = Extract<PreparedRoute, { status: 'READY' }>;
type NewGpx = { kind: 'idle' } | { kind: 'rejected'; fileName: string; errors: { message: string }[] } | ({ kind: 'ready'; fileName: string } & Ready);

const RACE_STATUS: Record<RaceSummary['status'], string> = { DRAFT: 'Chưa chia sẻ', SHARED: 'Đã chia sẻ', LIVE: 'Đang chạy', FINISHED: 'Đã chạy' };
const when = (ms: number) => new Date(ms).toLocaleString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const clock = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
const two = (n: number) => String(n).padStart(2, '0');
/** Epoch ms -> `datetime-local` value in this browser's time zone. */
function toLocalInput(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}

function Stat({ label, value, tag }: { label: string; value: string; tag?: string }) {
  return (
    <div className="sp-stat">
      <small>
        {label} {tag ? <span className="sp-tag route">{tag}</span> : null}
      </small>
      <b>{value}</b>
    </div>
  );
}

/** FR-063: one race before race day: what is set, the route in 2D/3D with its profile, and changes until it starts. */
function Race({ raceId }: { raceId: string }) {
  const router = useRouter();
  const { call } = useRunner();
  const [race, setRace] = useState<RaceDetail | null>();
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [mapMode, setMapMode] = useState<MapMode>('3d');
  const [hover, setHover] = useState<number | null>(null);
  const [profileOpen, setProfileOpen] = useState(true);
  const [name, setName] = useState('');
  const [startLocal, setStartLocal] = useState('');
  const [gpx, setGpx] = useState<NewGpx>({ kind: 'idle' });
  const [fresh, setFresh] = useState<string>();

  const load = useCallback(async () => {
    try {
      const r = await call<{ race: RaceDetail }>(`/races/${encodeURIComponent(raceId)}`);
      setRace(r.race);
      setName(r.race.name);
      setStartLocal(toLocalInput(r.race.scheduledStartAt));
    } catch (e) {
      setRace(null);
      setError(e instanceof Error ? e.message : 'Không tải được race.');
    }
  }, [call, raceId]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raceId]);

  const analyzed = useMemo(() => (race ? analyzeStoredRoute(race.route) : undefined), [race]);
  const checkpoints = useMemo(() => (race ? classifyCheckpoints(race.checkpoints, undefined) : []), [race]);

  async function save(body: Record<string, unknown>, done: string) {
    setBusy(true);
    setError(undefined);
    setSaved(undefined);
    try {
      const r = await call<{ race: RaceDetail }>(`/races/${encodeURIComponent(raceId)}`, { method: 'PATCH', json: body });
      setRace(r.race);
      setName(r.race.name);
      setStartLocal(toLocalInput(r.race.scheduledStartAt));
      setGpx({ kind: 'idle' });
      setSaved(done);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không lưu được.');
    } finally {
      setBusy(false);
    }
  }

  async function onFile(file: File) {
    setError(undefined);
    setSaved(undefined);
    // No DEM adapter yet: a GPX without elevation stays "no elevation data", never filled in.
    const prepared = await prepareSessionRoute(new Uint8Array(await file.arrayBuffer()), { makeId: newId });
    if (prepared.status === 'REJECTED') return setGpx({ kind: 'rejected', fileName: file.name, errors: prepared.errors });
    setGpx({ kind: 'ready', fileName: file.name, ...prepared });
  }

  async function createLink() {
    setBusy(true);
    setError(undefined);
    try {
      const r = await call<{ url: string }>('/share-links', { method: 'POST', json: { scope: { kind: 'RACE', raceId } } });
      setFresh(r.url);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tạo được liên kết.');
    } finally {
      setBusy(false);
    }
  }

  if (race === undefined) return <p className="rn-empty">Đang tải…</p>;
  if (race === null || !analyzed) {
    return (
      <div className="rn-page">
        <p className="rn-err" role="alert">{error ?? 'Không tìm thấy race.'}</p>
        <Link href="/runs" className="rn-link">← Danh sách race</Link>
      </div>
    );
  }

  const { stats, route } = analyzed;
  const elevation = stats.elevation;
  const editable = race.status === 'DRAFT' || race.status === 'SHARED';
  const cfg = DEFAULT_RACE_START_CONFIG;
  const inset = profileOpen && elevation.status !== 'UNAVAILABLE' ? PROFILE_OVERLAY_INSET : 0;
  const overlay = <ProfileOverlay elevation={elevation} highlightIndex={hover} onHoverIndex={setHover} open={profileOpen} onToggle={setProfileOpen} />;
  const newStart = new Date(startLocal).getTime();
  const nameChanged = name.trim() !== race.name;
  const startChanged = Number.isFinite(newStart) && newStart !== race.scheduledStartAt;

  return (
    <div className="rn-page">
      <Link href="/runs" className="rn-link">← Danh sách race</Link>
      <SectionHead eyebrow={`Race · ${RACE_STATUS[race.status]}`} title={race.name} />
      <p className="rn-hint" style={{ marginTop: 0 }}>
        Xuất phát dự kiến <b>{when(race.scheduledStartAt)}</b>
        {race.startedAt !== undefined && ` · bắt đầu thật lúc ${clock(race.startedAt)} ${race.startedBy === 'AUTO_GPS' ? '(tự động theo GPS)' : '(bấm tay)'}`}
      </p>

      <SectionHead eyebrow="Đã đặt trước race" title="Thông tin" />
      <div className="rn-summary">
        <Stat label="Cự ly" tag="ROUTE" value={formatKm(stats.totalDistanceMeters)} />
        {elevation.status === 'AVAILABLE' ? (
          <>
            <Stat label="D+" tag="ROUTE" value={formatMeters(elevation.gainMeters)} />
            <Stat label="D-" tag="ROUTE" value={formatMeters(elevation.lossMeters)} />
            <Stat label="Cao nhất" tag="ROUTE" value={formatMeters(elevation.highestMeters)} />
            <Stat label="Thấp nhất" tag="ROUTE" value={formatMeters(elevation.lowestMeters)} />
          </>
        ) : null}
        <Stat label="Checkpoint" value={String(race.checkpoints.length)} />
      </div>
      {elevation.status === 'UNAVAILABLE' && <p className="sp-note">{elevation.message}</p>}
      {elevation.status === 'UNRELIABLE' && <p className="sp-note">Độ cao trong file không đáng tin, không hiển thị D+/D-. {elevation.reasons.map((r) => r.message).join(' ')}</p>}
      {editable && (
        <ul className="rn-facts">
          <li>Nút <b>Sẵn sàng</b> trong app mở từ <b>{clock(race.scheduledStartAt - cfg.armWindowBeforeMs)}</b> (trước giờ xuất phát {cfg.armWindowBeforeMs / 3_600_000} giờ).</li>
          <li>Race tự bắt đầu sớm nhất lúc <b>{clock(race.scheduledStartAt - cfg.earlyStartToleranceMs)}</b>, khi bạn đã đứng ở vạch (cách điểm đầu tuyến ≤ {cfg.startZoneMeters} m) rồi chạy được {cfg.departureMeters} m dọc tuyến.</li>
          <li>Cổ động viên: {race.status === 'SHARED' ? 'đã có liên kết đang hiệu lực.' : 'chưa có liên kết nào. Tạo liên kết bên dưới để gửi.'}</li>
        </ul>
      )}

      <SectionHead eyebrow="Xem trước tuyến" title="Bản đồ" />
      <MapSwitch mode={mapMode} onChange={setMapMode} />
      {mapMode === '3d' ? (
        <RouteMap3D
          points={route.points}
          checkpoints={checkpoints.map((v) => ({ name: v.checkpoint.name, lat: v.checkpoint.lat, lon: v.checkpoint.lon, type: v.checkpoint.type }))}
          overlay={overlay}
          bottomInset={inset}
        />
      ) : (
        <RouteMap points={route.points} checkpoints={checkpoints} highlightIndex={hover} onHoverIndex={setHover} overlay={overlay} bottomInset={inset} />
      )}

      {race.checkpoints.length > 0 && (
        <>
          <SectionHead eyebrow="Theo thứ tự trên tuyến" title="Checkpoint" />
          <ol className="sp-cps">
            {race.checkpoints.map((c, i) => (
              <li key={c.id} className="sp-cp">
                <span className="sp-cp-n">{two(i + 1)}</span>
                <div className="sp-cp-body">
                  <b>{c.name}</b>
                  <small>{CHECKPOINT_TYPE_LABELS[c.type]}</small>
                </div>
                <span className="sp-cp-km">km {formatKm(c.distanceMeters).replace(' km', '')} <span className="sp-tag">ROUTE</span></span>
              </li>
            ))}
          </ol>
        </>
      )}

      <SectionHead eyebrow="Cho cổ động viên" title="Liên kết" />
      {fresh ? (
        <div className="rn-fresh" role="status">
          <b>Liên kết của race</b>
          <code>{fresh}</code>
          <button type="button" className="sp-btn" style={{ marginTop: 4 }} onClick={() => void navigator.clipboard?.writeText(fresh)}>Sao chép</button>
          <p className="rn-hint">Liên kết chỉ hiện một lần này. Mất thì tạo lại ở trang danh sách.</p>
        </div>
      ) : (
        <div className="rn-actions">
          <button type="button" className="sp-btn" disabled={busy} onClick={() => void createLink()}>Tạo liên kết</button>
        </div>
      )}

      <SectionHead eyebrow={editable ? 'Sửa được tới khi race bắt đầu' : 'Race đã bắt đầu'} title="Điều chỉnh" />
      {!editable ? (
        <p className="rn-hint">Race đã bắt đầu nên không đổi được giờ hay tuyến nữa.</p>
      ) : (
        <>
          <p className="rn-hint" style={{ maxWidth: 620 }}>
            Nếu đã bấm "Sẵn sàng" trên điện thoại, sau khi sửa hãy huỷ chờ rồi bấm lại để app dùng giờ và tuyến mới. App tự tải bản mới khi mở trang chủ có mạng.
          </p>
          <form
            className="rn-form"
            style={{ maxWidth: 420, marginTop: 14 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return setError('Hãy đặt tên cho race.');
              if (!Number.isFinite(newStart)) return setError('Hãy chọn ngày giờ xuất phát.');
              void save({ ...(nameChanged ? { name: name.trim() } : {}), ...(startChanged ? { scheduledStartAt: newStart } : {}) }, 'Đã lưu tên và giờ xuất phát.');
            }}
          >
            <div>
              <label htmlFor="race-name">Tên race</label>
              <input id="race-name" type="text" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <label htmlFor="race-start">Giờ xuất phát</label>
              <input id="race-start" type="datetime-local" value={startLocal} onChange={(e) => setStartLocal(e.target.value)} />
              <p className="hint">Theo giờ của máy bạn.</p>
            </div>
            <div className="rn-actions">
              <button className="sp-btn" type="submit" disabled={busy || (!nameChanged && !startChanged)}>Lưu thay đổi</button>
            </div>
          </form>

          <div style={{ marginTop: 28 }}>
            <label className="sp-btn rn-file" style={{ marginTop: 0 }}>
              Đổi file GPX
              <input type="file" accept=".gpx,application/gpx+xml,text/xml" onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />
            </label>
            {gpx.kind === 'rejected' && (
              <div className="rn-err" role="alert">
                <b>File bị từ chối</b>
                <ul>{gpx.errors.map((x, i) => <li key={i}>{x.message}</li>)}</ul>
              </div>
            )}
            {gpx.kind === 'ready' && (
              <div className="rn-fresh" style={{ marginTop: 14 }}>
                <b>Tuyến mới: {gpx.fileName}</b>
                <p className="rn-hint" style={{ marginTop: 4 }}>
                  {formatKm(gpx.stats.totalDistanceMeters)} (cũ {formatKm(stats.totalDistanceMeters)})
                  {gpx.stats.elevation.status === 'AVAILABLE' ? ` · D+ ${formatMeters(gpx.stats.elevation.gainMeters)} · D- ${formatMeters(gpx.stats.elevation.lossMeters)}` : ' · không có D+/D-'}
                  {` · ${gpx.checkpoints.length} checkpoint`} <span className="sp-tag route">ROUTE</span>
                </p>
                {gpx.warnings.map((w, i) => <p className="sp-note" key={i}>{w.message}</p>)}
                <p className="rn-hint">Checkpoint của race sẽ thay bằng checkpoint trong file mới.</p>
                <div className="rn-actions">
                  <button type="button" className="sp-btn" disabled={busy} onClick={() => void save({ ...gpx.payload }, 'Đã đổi tuyến.')}>Dùng tuyến này</button>
                  <button type="button" className="rn-link" onClick={() => setGpx({ kind: 'idle' })}>Bỏ</button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
      {saved && <p className="rn-ok" role="status">{saved}</p>}
      {error && <p className="rn-err" role="alert">{error}</p>}

      {race.status !== 'LIVE' && (
        <div className="rn-actions" style={{ marginTop: 36 }}>
          <button
            type="button"
            className="sp-btn rn-danger"
            disabled={busy}
            onClick={() => {
              if (!confirm(`Xoá race "${race.name}"? Liên kết của race ngừng hoạt động ngay; buổi chạy đã ghi (nếu có) cũng bị xoá. Không khôi phục được.`)) return;
              void call(`/races/${encodeURIComponent(raceId)}`, { method: 'DELETE' })
                .then(() => router.push('/runs'))
                .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Không xoá được.'));
            }}
          >
            Xoá race
          </button>
        </div>
      )}
    </div>
  );
}

export function RacePage({ raceId }: { raceId: string }) {
  return (
    <RunnerShell active="runs">
      <Race raceId={raceId} />
    </RunnerShell>
  );
}
