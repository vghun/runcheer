'use client';

import { SectionHead } from '../chrome';
import { classifyCheckpoints, prepareSessionRoute, type PreparedRoute } from '@runcheer/geo-core';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { formatKm, formatMeters } from '../format';
import { MapSwitch, type MapMode } from '../map-switch';
import { RouteMap } from '../route-map';
import { RouteMap3D } from '../route-map-3d';
import { RunnerShell, useRunner } from './runner-shell';

type Ready = Extract<PreparedRoute, { status: 'READY' }>;
type Picked = { kind: 'idle' } | { kind: 'rejected'; fileName: string; errors: { message: string }[] } | ({ kind: 'ready'; fileName: string } & Ready);

import { newId } from '../new-id';

function NewRun() {
  const router = useRouter();
  const { call } = useRunner();
  const [picked, setPicked] = useState<Picked>({ kind: 'idle' });
  const [raceName, setRaceName] = useState('');
  /** `datetime-local` value, in this browser's time zone. */
  const [startLocal, setStartLocal] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [mapMode, setMapMode] = useState<MapMode>('2d');

  const views = useMemo(() => (picked.kind === 'ready' ? classifyCheckpoints(picked.checkpoints, undefined) : []), [picked]);

  async function onFile(file: File) {
    setError(undefined);
    // No DEM adapter is wired up yet: a GPX without elevation is sent as "no elevation data", never filled in.
    const prepared = await prepareSessionRoute(new Uint8Array(await file.arrayBuffer()), { makeId: newId });
    if (prepared.status === 'REJECTED') return setPicked({ kind: 'rejected', fileName: file.name, errors: prepared.errors });
    setRaceName((cur) => cur || (prepared.route.name ?? ''));
    setPicked({ kind: 'ready', fileName: file.name, ...prepared });
  }

  async function create() {
    if (picked.kind !== 'ready') return;
    const scheduledStartAt = new Date(startLocal).getTime();
    if (!raceName.trim()) return setError('Hãy đặt tên cho race.');
    if (!Number.isFinite(scheduledStartAt)) return setError('Hãy chọn ngày giờ xuất phát.');
    setBusy(true);
    setError(undefined);
    try {
      const r = await call<{ race: { id: string } }>('/races', { method: 'POST', json: { name: raceName.trim(), scheduledStartAt, ...picked.payload } });
      router.push(`/runs/${r.race.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Có lỗi xảy ra.');
      setBusy(false);
    }
  }

  const elevation = picked.kind === 'ready' ? picked.stats.elevation : undefined;

  return (
    <div className="rn-page">
      <SectionHead eyebrow="Chuẩn bị trước ngày chạy" title="Race mới" />
      <p className="rn-hint" style={{ maxWidth: 620 }}>
        Chọn file GPX của tuyến và đặt giờ xuất phát. Số liệu cự ly, D+/D- tính ngay trên máy bạn từ file này (nhãn ROUTE). Ngày race, mở app điện thoại ở vạch xuất phát, bấm "Sẵn sàng": race tự bắt đầu khi bạn rời vạch sau giờ xuất phát.
      </p>
      <div className="rn-actions" style={{ margin: '14px 0' }}>
        <label className="sp-btn rn-file" style={{ marginTop: 0 }}>
          Chọn file GPX
          <input type="file" accept=".gpx,application/gpx+xml,text/xml" onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />
        </label>
        {picked.kind !== 'idle' && <span className="rn-hint">{picked.fileName}</span>}
        <Link href="/runs" className="rn-link">Quay lại</Link>
      </div>

      {picked.kind === 'rejected' && (
        <div className="rn-err" role="alert">
          <b>File bị từ chối</b>
          <ul>{picked.errors.map((e, i) => <li key={i}>{e.message}</li>)}</ul>
        </div>
      )}

      {picked.kind === 'ready' && (
        <>
          <div className="rn-summary">
            <div className="sp-stat">
              <small>Cự ly <span className="sp-tag route">ROUTE</span></small>
              <b>{formatKm(picked.stats.totalDistanceMeters)}</b>
            </div>
            {elevation?.status === 'AVAILABLE' && (
              <>
                <div className="sp-stat"><small>D+ <span className="sp-tag route">ROUTE</span></small><b>{formatMeters(elevation.gainMeters)}</b></div>
                <div className="sp-stat"><small>D- <span className="sp-tag route">ROUTE</span></small><b>{formatMeters(elevation.lossMeters)}</b></div>
                <div className="sp-stat"><small>Nguồn độ cao</small><b>{elevation.source}{elevation.provider ? ` · ${elevation.provider}` : ''}</b></div>
              </>
            )}
            <div className="sp-stat"><small>Checkpoint</small><b>{picked.checkpoints.length}</b></div>
          </div>
          {elevation?.status === 'UNAVAILABLE' && <p className="sp-note">{elevation.message}</p>}
          {elevation?.status === 'UNRELIABLE' && <p className="sp-note">Độ cao không đáng tin, không hiển thị D+/D-. {elevation.reasons.map((r) => r.message).join(' ')}</p>}
          {picked.warnings.map((w, i) => <p className="sp-note" key={`w${i}`}>{w.message}</p>)}
          {picked.notes.map((n, i) => <p className="sp-note" key={`n${i}`}>{n}</p>)}

          <MapSwitch mode={mapMode} onChange={setMapMode} />
          {mapMode === '3d' ? <RouteMap3D points={picked.route.points} checkpoints={views.map((v) => ({ name: v.checkpoint.name, lat: v.checkpoint.lat, lon: v.checkpoint.lon, type: v.checkpoint.type, confirmed: v.status === 'CONFIRMED_PASSED' }))} /> : <RouteMap points={picked.route.points} checkpoints={views} highlightIndex={null} onHoverIndex={() => undefined} />}

          <form
            className="rn-form"
            style={{ maxWidth: 420, marginTop: 22 }}
            onSubmit={(e) => {
              e.preventDefault();
              void create();
            }}
          >
            <div>
              <label htmlFor="race">Tên race</label>
              <input id="race" type="text" required maxLength={200} value={raceName} onChange={(e) => setRaceName(e.target.value)} />
              <p className="hint">Cổ động viên thấy tên này trên trang theo dõi.</p>
            </div>
            <div>
              <label htmlFor="start">Giờ xuất phát</label>
              <input id="start" type="datetime-local" required value={startLocal} onChange={(e) => setStartLocal(e.target.value)} />
              <p className="hint">Theo giờ của máy bạn. Sửa được cho tới khi race bắt đầu.</p>
            </div>
            {error && <p className="rn-err" role="alert">{error}</p>}
            <div className="rn-actions">
              <button className="sp-btn" type="submit" disabled={busy}>{busy ? 'Đang tạo…' : 'Tạo race'}</button>
            </div>
          </form>
        </>
      )}
      {error && picked.kind !== 'ready' && <p className="rn-err" role="alert">{error}</p>}
    </div>
  );
}

export function NewRunPage() {
  return (
    <RunnerShell active="new">
      <NewRun />
    </RunnerShell>
  );
}
