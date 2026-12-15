'use client';

import { classifyCheckpoints, prepareSessionRoute, readActivityFile, type PreparedRoute } from '@runcheer/geo-core';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { formatKm, formatMeters } from '../format';
import { MapSwitch, type MapMode } from '../map-switch';
import { RouteMap } from '../route-map';
import { RouteMap3D } from '../route-map-3d';
import { kindBody, RaceKindFields, type KindDraft } from './race-kind';
import { RunnerShell, useRunner } from './runner-shell';

type Ready = Extract<PreparedRoute, { status: 'READY' }>;
type Picked =
  | { kind: 'idle' }
  /** A run already done (watch file): it belongs to the history, not to a new race. */
  | { kind: 'activity'; fileName: string; startedAt: number; distanceMeters: number }
  | { kind: 'rejected'; fileName: string; errors: { message: string }[] } | ({ kind: 'ready'; fileName: string } & Ready);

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
  const [kind, setKind] = useState<KindDraft>({ otherKm: '', bib: '' });

  const views = useMemo(() => (picked.kind === 'ready' ? classifyCheckpoints(picked.checkpoints, undefined) : []), [picked]);

  async function onFile(file: File) {
    setError(undefined);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const read = readActivityFile(file.name, bytes);
    if (read.kind === 'ACTIVITY') {
      return setPicked({ kind: 'activity', fileName: file.name, startedAt: read.activity.startedAt, distanceMeters: read.activity.distanceMeters });
    }
    // No DEM adapter is wired up yet: a GPX without elevation is sent as "no elevation data", never filled in.
    const prepared = await prepareSessionRoute(bytes, { makeId: newId });
    if (prepared.status === 'REJECTED') return setPicked({ kind: 'rejected', fileName: file.name, errors: prepared.errors });
    setRaceName((cur) => cur || (prepared.route.name ?? ''));
    setPicked({ kind: 'ready', fileName: file.name, ...prepared });
  }

  async function create() {
    if (picked.kind !== 'ready') return;
    const scheduledStartAt = new Date(startLocal).getTime();
    if (!raceName.trim()) return setError('Hãy đặt tên cho race.');
    if (!Number.isFinite(scheduledStartAt)) return setError('Hãy chọn ngày giờ xuất phát.');
    const k = kindBody(kind);
    if (!k.ok) return setError(k.message);
    setBusy(true);
    setError(undefined);
    try {
      const r = await call<{ race: { id: string } }>('/races', { method: 'POST', json: { name: raceName.trim(), scheduledStartAt, ...k.body, ...picked.payload } });
      router.push(`/runs/${r.race.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Có lỗi xảy ra.');
      setBusy(false);
    }
  }

  const elevation = picked.kind === 'ready' ? picked.stats.elevation : undefined;

  const fileInput = (
    <input type="file" accept=".gpx,application/gpx+xml,text/xml" onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />
  );

  return (
    <div className="rn-page nr-page">
      <div className="rn-intro">
        <span className="eyebrow">Chuẩn bị trước ngày chạy</span>
        <h1 className="rn-h1">Race mới</h1>
        <p>
          Chọn file GPX của tuyến và đặt giờ xuất phát. Cự ly, D+/D- tính ngay trên máy bạn từ file này (nhãn ROUTE). Ngày race, mở app điện thoại ở vạch xuất phát, bấm "Sẵn sàng": race tự bắt đầu khi bạn rời vạch sau giờ xuất phát.
        </p>
      </div>

      {picked.kind === 'idle' && (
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
          <b>Chọn file GPX</b>
          <span>hoặc kéo thả vào đây · .gpx</span>
          {fileInput}
        </label>
      )}

      {picked.kind === 'activity' && (
        <div className="nr-hint" role="alert">
          <b>
            File này là buổi đã chạy ngày {new Date(picked.startedAt).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' })},{' '}
            {(picked.distanceMeters / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km · {picked.fileName}
          </b>
          <span>Tạo race dùng file tuyến của race sắp tới. Buổi đã chạy thì thêm vào Lịch sử để xem pace từng km và bản đồ.</span>
          <div className="rn-actions">
            <Link href="/history/import" className="sp-btn primary">Thêm vào Lịch sử</Link>
            <label className="sp-btn rn-file">
              Chọn file khác
              {fileInput}
            </label>
          </div>
        </div>
      )}

      {picked.kind === 'rejected' && (
        <div className="rn-reject" role="alert">
          <b>File bị từ chối · {picked.fileName}</b>
          <ul>{picked.errors.map((e, i) => <li key={i}>{e.message}</li>)}</ul>
          <label className="sp-btn rn-file">
            Chọn file khác
            {fileInput}
          </label>
        </div>
      )}

      {picked.kind === 'ready' && (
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
            <MapSwitch mode={mapMode} onChange={setMapMode} />
            {mapMode === '3d' ? <RouteMap3D points={picked.route.points} checkpoints={views.map((v) => ({ name: v.checkpoint.name, lat: v.checkpoint.lat, lon: v.checkpoint.lon, type: v.checkpoint.type, confirmed: v.status === 'CONFIRMED_PASSED' }))} /> : <RouteMap points={picked.route.points} checkpoints={views} highlightIndex={null} onHoverIndex={() => undefined} />}
          </div>

          <div className="nr-right">
            <div className="rn-summary two">
              <div className="sp-stat">
                <small>Cự ly <span className="sp-tag">ROUTE</span></small>
                <b>{formatKm(picked.stats.totalDistanceMeters)}</b>
              </div>
              {elevation?.status === 'AVAILABLE' && (
                <>
                  <div className="sp-stat"><small>D+ / D- <span className="sp-tag">ROUTE</span></small><b>{formatMeters(elevation.gainMeters)} / {formatMeters(elevation.lossMeters)}</b></div>
                  <div className="sp-stat"><small>Nguồn độ cao</small><b className="sm">{elevation.source}{elevation.provider ? ` · ${elevation.provider}` : ''}</b></div>
                </>
              )}
              <div className="sp-stat"><small>Checkpoint</small><b className="sm">{picked.checkpoints.length}</b></div>
            </div>
            {elevation?.status === 'UNAVAILABLE' && <p className="sp-note warn">{elevation.message}</p>}
            {elevation?.status === 'UNRELIABLE' && <p className="sp-note warn">Độ cao không đáng tin, không hiển thị D+/D-. {elevation.reasons.map((r) => r.message).join(' ')}</p>}
            {picked.warnings.map((w, i) => <p className="sp-note warn" key={`w${i}`}>{w.message}</p>)}
            {picked.notes.map((n, i) => <p className="sp-note warn" key={`n${i}`}>{n}</p>)}

            <form
              className="rn-form"
              onSubmit={(e) => {
                e.preventDefault();
                void create();
              }}
            >
              <RaceKindFields value={kind} onChange={setKind} disabled={busy} />
              <div>
                <label htmlFor="race">Tên race <span className="rn-label-note">· cổ động viên thấy tên này</span></label>
                <input id="race" type="text" required maxLength={200} value={raceName} onChange={(e) => setRaceName(e.target.value)} />
              </div>
              <div>
                <label htmlFor="start">Giờ xuất phát <span className="rn-label-note">· theo giờ máy bạn, sửa được tới khi race bắt đầu</span></label>
                <input id="start" type="datetime-local" required value={startLocal} onChange={(e) => setStartLocal(e.target.value)} />
              </div>
              {error && <p className="rn-err" role="alert">{error}</p>}
              <div className="rn-actions">
                <button className="sp-btn primary rn-big" type="submit" disabled={busy}>
                  {busy ? <span className="au-spin" aria-hidden /> : null}
                  {busy ? 'Đang tạo…' : 'Tạo race'}
                </button>
                <Link href="/runs" className="rn-quiet">Huỷ</Link>
              </div>
            </form>
          </div>
        </div>
      )}
      {picked.kind !== 'ready' && (
        <>
          {error && <p className="rn-err" role="alert">{error}</p>}
          <Link href="/runs" className="rn-back">← Race</Link>
        </>
      )}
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
