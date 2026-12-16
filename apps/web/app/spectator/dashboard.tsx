'use client';

import './spectator.css';
import { CHECKPOINT_TYPE_LABELS, formatPace, type SpectatorView } from '@runcheer/geo-core';
import { useEffect, useState, type ReactNode } from 'react';
import { SectionHead, SiteFooter, SiteNav } from '../chrome';
import { formatKm, formatMeters } from '../format';
import { MapSwitch, type MapMode } from '../map-switch';
import { PROFILE_OVERLAY_INSET, ProfileOverlay } from '../profile-overlay';
import { RouteMap } from '../route-map';
import { RouteMap3D } from '../route-map-3d';
import { CourseTrack } from './course-track';
import { clock, Splits } from './splits';

const NAME_KEY = 'runcheer.spectatorName';
const NAME_MAX = 40;

const STATUS_TEXT = { SCHEDULED: 'Chưa xuất phát', LIVE: 'Đang chạy', ENDED: 'Đã về đích' } as const;

/** Local time of the spectator's browser, e.g. "06:30, 20/12". */
function when(ms: number): string {
  return new Date(ms).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
}

/** Source label of a figure. Solid border: route or GPS. Dashed: estimated. Filled: confirmed by the Runner. */
function Tag({ children }: { children: 'ROUTE' | 'GPS' | 'ESTIMATED' | 'CONFIRMED' | string }) {
  const tone = children === 'ESTIMATED' ? ' est' : children === 'CONFIRMED' ? ' ok' : '';
  return <span className={`sp-tag${tone}`}>{children}</span>;
}

function StatusPill({ status }: { status: SpectatorView['status'] }) {
  return <span className={`sp-pill${status === 'LIVE' ? ' live' : ''}`}>{STATUS_TEXT[status]}</span>;
}

/** Display name of a spectator: kept in this browser only (FR-051). */
function DisplayNameForm() {
  const [name, setName] = useState('');
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    const stored = window.localStorage.getItem(NAME_KEY);
    if (stored) {
      setName(stored);
      setSaved(stored);
    }
  }, []);

  function save() {
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
    if (!clean) return;
    window.localStorage.setItem(NAME_KEY, clean);
    setName(clean);
    setSaved(clean);
  }

  return (
    <div className="sp-form">
      <label htmlFor="sp-name">Tên hiển thị của bạn</label>
      <div className="sp-inline">
        <input id="sp-name" value={name} maxLength={NAME_MAX} placeholder="Ví dụ: Bố Hùng" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
        <button className="sp-btn" type="button" onClick={save} disabled={!name.trim()}>
          Lưu tên
        </button>
      </div>
      {saved ? <p className="sp-saved">Đã lưu trên trình duyệt này: {saved}</p> : null}
    </div>
  );
}

/** A big figure in the black band: number, unit, and where it comes from. */
function Figure({ label, value, unit, source }: { label: string; value?: string; unit: string; source?: string }) {
  return (
    <div className="sp-fig">
      <span className="eyebrow">{label}</span>
      <b>
        {value ?? '—'}
        <em>{unit}</em>
      </b>
      {value && source ? <Tag>{source}</Tag> : <span className="sp-fig-none">{value ? '' : 'chưa có số liệu'}</span>}
    </div>
  );
}

/**
 * A free run ("Chạy ngay" in the app, owner's decision 16/12/2026): no planned route, so no "còn lại", terrain or
 * checkpoints. The map draws the path run so far; distance, moving time and pace come from the phone's GPS (label GPS).
 */
function FreeDashboard({ view, embedded, cheer }: { view: SpectatorView; embedded: boolean; cheer?: ReactNode }) {
  const [hover, setHover] = useState<number | null>(null);
  const [mapMode, setMapMode] = useState<MapMode>('2d');
  const free = view.free!;
  const live = view.status === 'LIVE';
  const raw = view.positions.rawGps;
  const runnerAt = raw ? { raw } : {};
  const avg = free.movingSeconds !== undefined && free.distanceMeters >= 100 ? (free.movingSeconds / free.distanceMeters) * 1000 : undefined;
  const path = view.route.points;
  return (
    <div className="sp-root">
      {embedded ? null : (
        <SiteNav>
          <StatusPill status={view.status} />
        </SiteNav>
      )}

      <header className="sp-wrap sp-hero">
        <div className="sp-hero-name">
          <span className="sp-chip">{view.raceName ?? 'Chạy tự do'}</span>
          <h1 className="sp-display">
            {view.runnerName}
            {live ? <span className="sp-live-dot" aria-label="đang chạy" /> : null}
          </h1>
        </div>
        <div className="sp-hero-now">
          <p className="sp-lede">
            {live ? 'Đang chạy tự do, không theo tuyến định trước' : 'Đã kết thúc buổi chạy tự do'} · {formatKm(free.distanceMeters)} <Tag>GPS</Tag>
          </p>
          {view.startedAt !== undefined && <p className="sp-meta">Bắt đầu lúc {when(view.startedAt)} · Runner bấm bắt đầu</p>}
          {view.progressText.gpsLost && <div className="sp-note">{view.progressText.gpsLost}</div>}
          {view.stale && !view.progressText.gpsLost && view.dataAgeSeconds !== undefined && (
            <div className="sp-note">
              Dữ liệu chưa được cập nhật {Math.round(view.dataAgeSeconds / 60) >= 1 ? `${Math.round(view.dataAgeSeconds / 60)} phút` : `${Math.round(view.dataAgeSeconds)} giây`} (Runner đang tạm dừng hoặc mất mạng), đang hiển thị vị trí cuối cùng.
            </div>
          )}
        </div>
      </header>

      <section className="sp-wrap sp-band" aria-label="Số liệu chính">
        <div className="sp-band-in">
          <div className="sp-figs">
            <Figure label="Đã chạy" value={formatKm(free.distanceMeters).replace(' km', '')} unit="km" source="GPS" />
            <Figure label="Thời gian di chuyển" {...(free.movingSeconds !== undefined ? { value: clock(free.movingSeconds) } : {})} unit="" source="GPS" />
            <Figure label="Pace hiện tại" {...(view.pace.current ? { value: formatPace(view.pace.current).replace(' /km', '') } : {})} unit="/km" source="GPS" />
            <Figure label="Pace trung bình" {...(avg !== undefined ? { value: formatPace({ secondsPerKm: avg }).replace(' /km', '') } : {})} unit="/km" source="GPS" />
          </div>
        </div>
      </section>

      <section className="sp-wrap sp-section">
        <SectionHead eyebrow="Bản đồ trực tiếp" title="Đường đã chạy" aside={<><Tag>GPS</Tag><MapSwitch mode={mapMode} onChange={setMapMode} /></>} />
        {path.length < 2 ? (
          <p className="sp-legend">Chưa có đủ điểm GPS để vẽ đường. Trang tự cập nhật.</p>
        ) : mapMode === '3d' ? (
          <RouteMap3D points={path} checkpoints={[]} runner={runnerAt} />
        ) : (
          <RouteMap points={path} checkpoints={[]} runner={runnerAt} highlightIndex={hover} onHoverIndex={setHover} />
        )}
        <p className="sp-legend">
          <span className="key key-raw" /> vị trí GPS mới nhất &nbsp; Đường đen là đường điện thoại của Runner ghi được (GPS). Buổi chạy tự do không có tuyến định trước, nên không có quãng còn lại, checkpoint hay địa hình phía trước.
        </p>
      </section>

      {view.status !== 'SCHEDULED' && (
        <section className="sp-wrap sp-section">
          <SectionHead eyebrow="Đã chạy" title="Pace từng km" aside={<Tag>GPS</Tag>} />
          <Splits splits={view.splits} live={live} />
          <p className="sp-legend">Tính từ quãng đường GPS; thời gian gồm cả lúc Runner dừng lại. Thanh dài hơn là km nhanh hơn.</p>
        </section>
      )}

      <section className="sp-wrap sp-section">
        {cheer ?? (
          <div className="sp-cheer">
            <div>
              <span className="eyebrow">Gửi tới Runner</span>
              <h2 className="sp-h2" style={{ marginTop: 10 }}>Cổ vũ</h2>
              <p>Tên này giúp Runner biết ai gửi lời nhắn. Gửi lời nhắn được từ liên kết Runner chia sẻ.</p>
            </div>
            <DisplayNameForm />
          </div>
        )}
      </section>

      {embedded ? null : <SiteFooter map />}
    </div>
  );
}

/** `cheer`: the message box of a real share link; without it (replay tool) only the name form shows. */
export function SpectatorDashboard({ view, embedded = false, cheer }: { view: SpectatorView; embedded?: boolean; cheer?: ReactNode }) {
  if (view.free) return <FreeDashboard view={view} embedded={embedded} {...(cheer ? { cheer } : {})} />;
  return <RouteDashboard view={view} embedded={embedded} {...(cheer ? { cheer } : {})} />;
}

function RouteDashboard({ view, embedded = false, cheer }: { view: SpectatorView; embedded?: boolean; cheer?: ReactNode }) {
  const [hover, setHover] = useState<number | null>(null);
  const [mapMode, setMapMode] = useState<MapMode>('2d');
  const [profileOpen, setProfileOpen] = useState(true);
  const runnerAt = { ...(view.positions.matched ? { matched: view.positions.matched } : {}), ...(view.positions.rawGps ? { raw: view.positions.rawGps } : {}) };
  const p = view.progress;
  const matched = p.status === 'MATCHED' ? p : undefined;
  const elevation = view.stats.elevation;
  const live = view.status === 'LIVE';
  const overlay = (
    <ProfileOverlay
      elevation={elevation}
      {...(matched ? { progressMeters: matched.matchedMeters } : {})}
      highlightIndex={hover}
      onHoverIndex={setHover}
      open={profileOpen}
      onToggle={setProfileOpen}
    />
  );
  const inset = profileOpen && elevation.status !== 'UNAVAILABLE' ? PROFILE_OVERLAY_INSET : 0;

  return (
    <div className="sp-root">
      {embedded ? null : (
        <SiteNav>
          <StatusPill status={view.status} />
        </SiteNav>
      )}

      <header className="sp-wrap sp-hero">
        <div className="sp-hero-name">
          <span className="sp-chip">{view.raceName ?? 'Buổi chạy'}</span>
          <h1 className="sp-display">
            {view.runnerName}
            {live ? <span className="sp-live-dot" aria-label="đang chạy" /> : null}
          </h1>
        </div>
        <div className="sp-hero-now">
        <p className="sp-lede">
          {view.status === 'SCHEDULED'
            ? `Chưa xuất phát${view.scheduledStartAt !== undefined ? ` · dự kiến ${when(view.scheduledStartAt)}` : ''}. Trang tự cập nhật khi Runner bắt đầu.`
            : view.progressText.headline}
        </p>
        {view.startedAt !== undefined && (
          <p className="sp-meta">
            Bắt đầu lúc {when(view.startedAt)} {view.startSource === 'GPS' ? <Tag>GPS</Tag> : view.startSource === 'MANUAL' ? '· Runner bấm bắt đầu' : null}
          </p>
        )}
        {view.progressText.gpsLost && <div className="sp-note">{view.progressText.gpsLost}</div>}
        {view.stale && !view.progressText.gpsLost && view.dataAgeSeconds !== undefined && (
          <div className="sp-note">
            Dữ liệu chưa được cập nhật {Math.round(view.dataAgeSeconds / 60) >= 1 ? `${Math.round(view.dataAgeSeconds / 60)} phút` : `${Math.round(view.dataAgeSeconds)} giây`}, đang hiển thị vị trí cuối cùng.
          </div>
        )}
        </div>
      </header>

      <section className="sp-wrap sp-band" aria-label="Số liệu chính">
        <div className="sp-band-in">
          <CourseTrack
            totalMeters={view.stats.totalDistanceMeters}
            {...(matched ? { progressMeters: matched.matchedMeters } : {})}
            live={live}
            ticks={view.checkpoints
              .filter((c) => c.checkpoint.type !== 'START' && c.checkpoint.type !== 'FINISH')
              .map((c) => ({ meters: c.checkpoint.distanceMeters, name: c.checkpoint.name, next: c.isNext, passed: c.status === 'CONFIRMED_PASSED' || c.status === 'ESTIMATED_PASSED' }))}
          />
          <div className="sp-figs">
            <Figure label="Đã chạy" value={matched ? formatKm(matched.matchedMeters).replace(' km', '') : undefined} unit="km" source="ESTIMATED" />
            <Figure label="Còn lại" value={matched ? formatKm(matched.remainingMeters).replace(' km', '') : undefined} unit="km" source="ESTIMATED" />
            <Figure label="Pace hiện tại" value={view.pace.current ? formatPace(view.pace.current).replace(' /km', '') : undefined} unit="/km" source="ESTIMATED" />
            <Figure label="Pace trung bình" value={view.pace.average ? formatPace(view.pace.average).replace(' /km', '') : undefined} unit="/km" source="ESTIMATED" />
          </div>
        </div>
      </section>

      <section className="sp-wrap sp-section">
        <SectionHead
          eyebrow="Bản đồ trực tiếp"
          title="Vị trí"
          aside={
            <>
              <span className="sp-legend-inline">Tuyến {formatKm(view.stats.totalDistanceMeters)} <Tag>ROUTE</Tag></span>
              <MapSwitch mode={mapMode} onChange={setMapMode} />
            </>
          }
        />
        {mapMode === '3d' ? (
          <RouteMap3D
            points={view.route.points}
            checkpoints={view.checkpoints.map((v) => ({ name: v.checkpoint.name, lat: v.checkpoint.lat, lon: v.checkpoint.lon, type: v.checkpoint.type, confirmed: v.status === 'CONFIRMED_PASSED' }))}
            runner={runnerAt}
            overlay={overlay}
            bottomInset={inset}
          />
        ) : (
          <RouteMap points={view.route.points} checkpoints={view.checkpoints} runner={runnerAt} highlightIndex={hover} onHoverIndex={setHover} overlay={overlay} bottomInset={inset} />
        )}
        <p className="sp-legend">
          <span className="key key-dot" /> vị trí đã khớp vào tuyến (ước tính) &nbsp; <span className="key key-raw" /> vị trí GPS thô &nbsp; Chấm xanh trên biểu đồ độ cao: Runner đang ở đây (ước tính); phần tô xanh là quãng đã chạy (ước tính).
        </p>
      </section>

      <section className="sp-wrap sp-section sp-two">
        {view.status !== 'SCHEDULED' && (
          <div>
            <SectionHead eyebrow="Đã chạy" title="Pace từng km" aside={<Tag>ESTIMATED</Tag>} />
            <Splits splits={view.splits} live={live} />
            <p className="sp-legend">Tính từ tiến độ ước tính dọc tuyến; thanh dài hơn là km nhanh hơn, màu nhấn là km nhanh nhất.</p>
          </div>
        )}

        <div>
          <SectionHead eyebrow="Phía trước" title="Địa hình sắp tới" />
          <div className="sp-terrain">
            <div className="sp-terrain-top">
              <span className="sp-terrain-icon" aria-hidden>
                <svg width="24" height="20" viewBox="0 0 24 20" fill="none"><path d="M2 18L10 8l4 4 8-10" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </span>
              <div>
                {view.upcomingTerrain ? (
                  <>
                    <p className="sp-terrain-head">
                      {view.upcomingTerrain.headline} <Tag>ROUTE</Tag>
                    </p>
                    <p className="sp-terrain-sub">
                      {view.upcomingTerrain.distance} <Tag>ESTIMATED</Tag>
                    </p>
                  </>
                ) : view.terrain.status === 'UNAVAILABLE' ? (
                  <p className="sp-terrain-head">{view.terrain.message}</p>
                ) : matched ? (
                  <p className="sp-terrain-head">Phía trước không còn đoạn địa hình nào khác.</p>
                ) : (
                  <p className="sp-terrain-head">Chưa xác định được vị trí trên tuyến.</p>
                )}
              </div>
            </div>

            {elevation.status === 'AVAILABLE' && (
              <>
                <div className="sp-elev">
                  <span><small>D+</small>{formatMeters(elevation.gainMeters)}</span>
                  <span><small>D-</small>{formatMeters(elevation.lossMeters)}</span>
                  <span><small>Cao nhất</small>{formatMeters(elevation.highestMeters)}</span>
                  <span><small>Thấp nhất</small>{formatMeters(elevation.lowestMeters)}</span>
                </div>
                <span className="sp-elev-src">Cả tuyến <Tag>ROUTE</Tag> · nguồn độ cao: {elevation.provider ?? elevation.source}</span>
              </>
            )}
            {elevation.status === 'UNRELIABLE' && <div className="sp-note warn">Độ cao không đáng tin, không hiển thị D+/D-: {elevation.reasons.map((r) => r.message).join(' ')}</div>}
            {elevation.status === 'UNAVAILABLE' && <div className="sp-note warn">{elevation.message}</div>}
          </div>
        </div>
      </section>

      <section className="sp-wrap sp-section">
        <SectionHead eyebrow="Theo thứ tự trên tuyến" title="Checkpoint" />
        <ol className="sp-cpcs">
          {view.checkpoints.map((c, i) => (
            <li key={c.checkpoint.id} className={`sp-cpc${c.isNext ? ' next' : ''}${c.status === 'CONFIRMED_PASSED' ? ' done' : ''}`}>
              <div className="sp-cpc-top">
                <span className="sp-cpc-n">{String(i + 1).padStart(2, '0')}</span>
                <span className="sp-cpc-state">
                  {c.label}
                  {c.status === 'CONFIRMED_PASSED' && <Tag>CONFIRMED</Tag>}
                  {c.status === 'ESTIMATED_PASSED' && <Tag>ESTIMATED</Tag>}
                </span>
              </div>
              <div className="sp-cpc-name">
                <b>{c.checkpoint.name}</b>
                <small>
                  {CHECKPOINT_TYPE_LABELS[c.checkpoint.type]}
                  {c.distanceToMeters !== undefined ? ` · ${c.isNext ? 'kế tiếp, ' : ''}còn ${formatKm(c.distanceToMeters)} (ước tính)` : ''}
                </small>
              </div>
              <span className="sp-cpc-km">
                km {formatKm(c.checkpoint.distanceMeters).replace(' km', '')}
                <Tag>ROUTE</Tag>
              </span>
            </li>
          ))}
        </ol>
        {view.progressText.nextCheckpoint && <p className="sp-legend">{view.progressText.nextCheckpoint}</p>}
      </section>

      <section className="sp-wrap sp-section">
        {cheer ?? (
          <div className="sp-cheer">
            <div>
              <span className="eyebrow">Gửi tới Runner</span>
              <h2 className="sp-h2" style={{ marginTop: 10 }}>Cổ vũ</h2>
              <p>Tên này giúp Runner biết ai gửi lời nhắn. Gửi lời nhắn được từ liên kết Runner chia sẻ.</p>
            </div>
            <DisplayNameForm />
          </div>
        )}
      </section>

      {embedded ? null : <SiteFooter map note={'"Đã qua" chỉ hiện khi Runner xác nhận; còn lại là "ước tính đã qua".'} />}
    </div>
  );
}
