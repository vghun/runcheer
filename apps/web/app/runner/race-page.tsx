'use client';

import {
  analyzeStoredRoute,
  CHECKPOINT_TYPE_LABELS,
  classifyCheckpoints,
  DEFAULT_RACE_START_CONFIG,
  describeTrigger,
  reviewReason,
  type MessageTrigger,
  prepareSessionRoute,
  type PreparedRoute,
} from '@runcheer/geo-core';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatKm, formatMeters } from '../format';
import { MapSwitch, type MapMode } from '../map-switch';
import { newId } from '../new-id';
import { PROFILE_OVERLAY_INSET, ProfileOverlay } from '../profile-overlay';
import { RouteMap } from '../route-map';
import { RouteMap3D } from '../route-map-3d';
import type { RaceDetail, RaceSummary } from './api';
import { draftOf, KindChip, KindPrompt, kindBody, RaceKindFields, type KindDraft } from './race-kind';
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
        {label}
        {tag ? <span className="sp-tag">{tag}</span> : null}
      </small>
      <b>{value}</b>
    </div>
  );
}

/** FR-063: one race before race day: what is set, the route in 2D/3D with its profile, and changes until it starts. */
interface RunnerMessage {
  id: string;
  kind: 'SCHEDULED' | 'INSTANT';
  text: string;
  authorName?: string;
  trigger?: MessageTrigger;
  audio?: { durationMs: number; url?: string };
  hidden: boolean;
  createdAt: number;
}

const REVIEW_TEXT = { BEYOND_ROUTE: 'Cần xem lại: mốc km vượt quá tuyến hiện tại, sẽ không hiện.', CHECKPOINT_GONE: 'Cần xem lại: checkpoint không còn trên tuyến, sẽ không hiện.' } as const;

/** FR-064: every scheduled message, read before the run; a hidden one never shows on the phone. */
function RaceMessages({ race, totalMeters }: { race: RaceDetail; totalMeters: number }) {
  const { call } = useRunner();
  const [messages, setMessages] = useState<RunnerMessage[]>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string>();

  const load = useCallback(async () => {
    try {
      const r = await call<{ messages: RunnerMessage[] }>(`/races/${encodeURIComponent(race.id)}/messages`);
      setMessages(r.messages.filter((m) => m.kind === 'SCHEDULED' && m.trigger));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được lời nhắn.');
    }
  }, [call, race.id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggle(m: RunnerMessage) {
    setBusy(m.id);
    setError(undefined);
    try {
      await call(`/messages/${encodeURIComponent(m.id)}`, { method: 'PATCH', json: { hidden: !m.hidden } });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không đổi được.');
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <section>
      <h2 className="rn-h3">Lời nhắn hẹn trước{messages && messages.length > 0 ? ` · ${messages.length}` : ''}</h2>
      {messages === undefined && !error ? <p className="rn-empty">Đang tải…</p> : null}
      {messages && messages.length === 0 ? (
        <p className="rd-msg-note">Chưa có lời nhắn. Người thân mở liên kết của race để hẹn lời nhắn tại một km, một checkpoint hoặc sau một khoảng thời gian chạy.</p>
      ) : null}
      {messages && messages.length > 0 ? (
        <ul className="rd-msgs">
          {messages.map((m) => {
            const review = reviewReason(m.trigger!, totalMeters, race.checkpoints);
            return (
              <li key={m.id} className={m.hidden ? 'hidden' : ''}>
                <div>
                  {m.text ? <p>{m.text}</p> : null}
                  {m.audio?.url ? <audio controls preload="none" src={m.audio.url} aria-label={`Ghi âm ${Math.round(m.audio.durationMs / 1000)} giây`} /> : null}
                  <small>
                    {describeTrigger(m.trigger!, race.checkpoints)} · {m.authorName ?? 'Cổ động viên'}
                    {m.hidden ? ' · đã ẩn' : ''}
                  </small>
                  {review ? <small className="bad">{REVIEW_TEXT[review]}</small> : null}
                </div>
                <button type="button" className="sp-btn ghost" disabled={busy !== undefined} onClick={() => void toggle(m)}>
                  {busy === m.id ? '…' : m.hidden ? 'Hiện lại' : 'Ẩn'}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {error ? <p className="rn-err" role="alert">{error}</p> : null}
      {messages && messages.length > 0 ? <p className="rd-msg-note">Lời nhắn đã ẩn không bao giờ hiện. Trong lúc chạy, chữ hiện trên màn hình và thông báo của điện thoại (không đọc thành tiếng); ghi âm được phát thành tiếng.</p> : null}
    </section>
  );
}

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
  const [kind, setKind] = useState<KindDraft>({ otherKm: '', bib: '' });

  const load = useCallback(async () => {
    try {
      const r = await call<{ race: RaceDetail }>(`/races/${encodeURIComponent(raceId)}`);
      setRace(r.race);
      setName(r.race.name);
      setStartLocal(toLocalInput(r.race.scheduledStartAt));
      setKind(draftOf(r.race));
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
      setKind(draftOf(r.race));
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
  const kindNow = kindBody(kind);
  const kindChanged = race.kind !== undefined && JSON.stringify(kindNow.ok ? kindNow.body : null) !== JSON.stringify((kindBody(draftOf(race)) as { body?: unknown }).body ?? null);

  const deleteRace = () => {
    if (!confirm(`Xoá race "${race.name}"? Liên kết của race ngừng hoạt động ngay; buổi chạy đã ghi (nếu có) cũng bị xoá. Không khôi phục được.`)) return;
    void call(`/races/${encodeURIComponent(raceId)}`, { method: 'DELETE' })
      .then(() => router.push('/runs'))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Không xoá được.'));
  };
  // Race day, from the start time and the auto-start settings (FR-063). Nothing here is measured.
  const timeline = [
    { at: race.scheduledStartAt - cfg.armWindowBeforeMs, title: 'Mở nút "Sẵn sàng"', sub: `Bấm trong app ở khu xuất phát, từ ${cfg.armWindowBeforeMs / 3_600_000} giờ trước giờ xuất phát.` },
    { at: race.scheduledStartAt - cfg.earlyStartToleranceMs, title: 'Sớm nhất tự bắt đầu', sub: `Khi bạn đã ở vạch (cách điểm đầu tuyến ≤ ${cfg.startZoneMeters} m) rồi chạy được ${cfg.departureMeters} m dọc tuyến.` },
    { at: race.scheduledStartAt, title: 'Giờ xuất phát', sub: 'Race tự chuyển sang "Đang chạy" khi bạn rời vạch. Nút "Bắt đầu ngay" trong app luôn dùng được.' },
  ];

  return (
    <div className="rn-page rd-page">
      <Link href="/runs" className="rn-back">← Danh sách race</Link>
      <div className="rn-top">
        <div className="rd-title">
          <span className={`rd-status s-${race.status.toLowerCase()}`}>Race · {RACE_STATUS[race.status]}</span>
          <h1 className="rn-h1">{race.name}</h1>
          {race.kind ? <KindChip info={race} /> : null}
          <span className="rd-when">
            Xuất phát dự kiến <b>{when(race.scheduledStartAt)}</b>
            {race.startedAt !== undefined && ` · bắt đầu thật lúc ${clock(race.startedAt)} ${race.startedBy === 'AUTO_GPS' ? '(tự động theo GPS)' : '(bấm tay)'}`}
          </span>
        </div>
        {!fresh && race.status !== 'FINISHED' && (
          <button type="button" className="sp-btn primary rn-big" disabled={busy} onClick={() => void createLink()}>Tạo liên kết cổ động viên</button>
        )}
      </div>

      {fresh && (
        <div className="rn-fresh" role="status">
          <div className="rn-fresh-text">
            <span className="rn-fresh-for">Liên kết của race</span>
            <code>{fresh}</code>
            <span className="rn-fresh-hint">Liên kết chỉ hiện một lần này. Mất thì tạo lại ở trang danh sách.</span>
          </div>
          <div className="rn-fresh-actions">
            <button type="button" className="rn-fresh-copy" onClick={() => void navigator.clipboard?.writeText(fresh)}>Sao chép</button>
            <button type="button" className="rn-fresh-close" onClick={() => setFresh(undefined)}>Đóng</button>
          </div>
        </div>
      )}

      {!race.kind ? <KindPrompt raceName={race.name} onSave={(body) => save(body, 'Đã lưu loại race.')} /> : null}

      <div className="rd-grid">
        <div className="rd-map">
          <div className="rd-map-head">
            <h2 className="rn-h3">Xem trước tuyến</h2>
            <MapSwitch mode={mapMode} onChange={setMapMode} />
          </div>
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
        </div>

        <div className="rd-side">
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
          {elevation.status === 'UNAVAILABLE' && <p className="sp-note warn">{elevation.message}</p>}
          {elevation.status === 'UNRELIABLE' && <p className="sp-note warn">Độ cao trong file không đáng tin, không hiển thị D+/D-. {elevation.reasons.map((r) => r.message).join(' ')}</p>}

          {editable && (
            <div>
              <h2 className="rn-h3">Ngày race</h2>
              <ol className="rd-timeline">
                {timeline.map((t, i) => (
                  <li key={t.title} className={i === timeline.length - 1 ? 'last' : ''}>
                    <span className="rd-at">{clock(t.at)}</span>
                    <i aria-hidden />
                    <div>
                      <b>{t.title}</b>
                      <small>{t.sub}</small>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="rn-hint">Cổ động viên: {race.status === 'SHARED' ? 'đã có liên kết đang hiệu lực.' : 'chưa có liên kết nào. Bấm "Tạo liên kết cổ động viên" để gửi.'}</p>
            </div>
          )}
        </div>
      </div>

      {race.checkpoints.length > 0 && (
        <section>
          <h2 className="rn-h3">Checkpoint</h2>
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
        </section>
      )}

      {analyzed ? <RaceMessages race={race} totalMeters={analyzed.route.totalDistanceMeters} /> : null}

      {saved && <p className="rn-ok" role="status">{saved}</p>}
      {error && <p className="rn-err" role="alert">{error}</p>}

      <section className="rd-cards">
        <div className="rn-box">
          <div className="rn-box-head">
            <h2 className="rn-h3">Điều chỉnh</h2>
            <span>{editable ? 'Sửa được tới khi race bắt đầu.' : 'Race đã bắt đầu nên không đổi được giờ hay tuyến nữa.'}</span>
          </div>
          {editable && (
            <>
              <p className="rn-warn">
                Nếu đã bấm "Sẵn sàng" trên điện thoại, sau khi sửa hãy huỷ chờ rồi bấm lại để app dùng giờ và tuyến mới. App tự tải bản mới khi mở trang chủ có mạng.
              </p>
              <form
                className="rn-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!name.trim()) return setError('Hãy đặt tên cho race.');
                  if (!Number.isFinite(newStart)) return setError('Hãy chọn ngày giờ xuất phát.');
                  if (kindChanged && !kindNow.ok) return setError(kindNow.message);
                  void save(
                    { ...(nameChanged ? { name: name.trim() } : {}), ...(startChanged ? { scheduledStartAt: newStart } : {}), ...(kindChanged && kindNow.ok ? kindNow.body : {}) },
                    'Đã lưu thay đổi.',
                  );
                }}
              >
                {race.kind ? <RaceKindFields value={kind} onChange={setKind} disabled={busy} /> : null}
                <div>
                  <label htmlFor="race-name">Tên race</label>
                  <input id="race-name" type="text" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="race-start">Giờ xuất phát <span className="rn-label-note">· theo giờ của máy bạn</span></label>
                  <input id="race-start" type="datetime-local" value={startLocal} onChange={(e) => setStartLocal(e.target.value)} />
                </div>
                <div className="rn-actions">
                  <button className="sp-btn" type="submit" disabled={busy || (!nameChanged && !startChanged && !kindChanged)}>Lưu thay đổi</button>
                </div>
              </form>
            </>
          )}
        </div>

        <div className="rn-box">
          <div className="rn-box-head">
            <h2 className="rn-h3">Tuyến GPX</h2>
            <span>{formatKm(stats.totalDistanceMeters)} · {race.checkpoints.length} checkpoint</span>
          </div>
          {editable && gpx.kind !== 'ready' && (
            <label className="rn-drop small">
              <b>Đổi file GPX</b>
              <span>Checkpoint sẽ thay bằng checkpoint trong file mới</span>
              <input type="file" accept=".gpx,application/gpx+xml,text/xml" onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />
            </label>
          )}
          {gpx.kind === 'rejected' && (
            <div className="rn-err" role="alert">
              <b>File bị từ chối · {gpx.fileName}</b>
              <ul>{gpx.errors.map((x, i) => <li key={i}>{x.message}</li>)}</ul>
            </div>
          )}
          {gpx.kind === 'ready' && (
            <div className="rn-newroute">
              <b>Tuyến mới: {gpx.fileName}</b>
              <span>
                {formatKm(gpx.stats.totalDistanceMeters)} (cũ {formatKm(stats.totalDistanceMeters)})
                {gpx.stats.elevation.status === 'AVAILABLE' ? ` · D+ ${formatMeters(gpx.stats.elevation.gainMeters)} · D- ${formatMeters(gpx.stats.elevation.lossMeters)}` : ' · không có D+/D-'}
                {` · ${gpx.checkpoints.length} checkpoint`} <span className="sp-tag">ROUTE</span>
              </span>
              {gpx.warnings.map((w, i) => <p className="sp-note warn" key={i}>{w.message}</p>)}
              <span>Checkpoint của race sẽ thay bằng checkpoint trong file mới.</span>
              <div className="rn-actions">
                <button type="button" className="sp-btn primary" disabled={busy} onClick={() => void save({ ...gpx.payload }, 'Đã đổi tuyến.')}>Dùng tuyến này</button>
                <button type="button" className="rn-quiet" onClick={() => setGpx({ kind: 'idle' })}>Bỏ</button>
              </div>
            </div>
          )}
          {race.status !== 'LIVE' && (
            <div className="rn-danger-row">
              <span>Xoá race là xoá luôn buổi chạy đã ghi và liên kết. Không khôi phục được.</span>
              <button type="button" className="sp-btn rn-danger" disabled={busy} onClick={deleteRace}>Xoá race</button>
            </div>
          )}
        </div>
      </section>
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
