'use client';

import { RunnerHero } from '../runner-art';
import './spectator.css';
import { CHECKPOINT_TYPE_LABELS, formatPace, type CheckpointType, type SpectatorView } from '@runcheer/geo-core';
import { useEffect, useState } from 'react';
import { ElevationChart } from '../elevation-chart';
import { formatKm, formatMeters } from '../format';
import { RouteMap } from '../route-map';

const GLYPHS: Record<CheckpointType, string> = { START: '▶', FINISH: '🏁', WATER_STATION: '💧', AID_STATION: '🍌', MEDICAL: '✚', CHECKPOINT: '●', CUSTOM: '★' };
const NAME_KEY = 'runcheer.spectatorName';
const NAME_MAX = 40;

const STATUS_TEXT = { SCHEDULED: 'Chưa xuất phát', LIVE: 'Đang chạy', ENDED: 'Đã kết thúc' } as const;

/** Local time of the spectator's browser, e.g. "06:30, 20/12". */
function when(ms: number): string {
  return new Date(ms).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
}

function Tag({ children, tone }: { children: string; tone?: 'route' | 'ok' }) {
  return <span className={`sp-tag${tone ? ` ${tone}` : ''}`}>{children}</span>;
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
      <input id="sp-name" value={name} maxLength={NAME_MAX} placeholder="Ví dụ: Bố Hùng" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
      <div>
        <button className="sp-btn" type="button" onClick={save} disabled={!name.trim()}>
          Lưu tên
        </button>
        {saved && <span className="sp-legend"> &nbsp; Đã lưu trên trình duyệt này: {saved}</span>}
      </div>
      <p className="sp-legend">Tên này giúp Runner biết ai gửi lời cổ vũ. Gửi lời cổ vũ và nhắc nhở sẽ có ở bản sau.</p>
    </div>
  );
}

export function SpectatorDashboard({ view }: { view: SpectatorView }) {
  const [hover, setHover] = useState<number | null>(null);
  const p = view.progress;
  const matched = p.status === 'MATCHED' ? p : undefined;
  const elevation = view.stats.elevation;

  return (
    <div className="sp-root">
      <div className="sp-wrap">
        <nav className="sp-nav">
          <span className="sp-brand">RunCheer</span>
          <span className={`sp-pill${view.status === 'LIVE' ? ' live' : ''}`}>{STATUS_TEXT[view.status]}</span>
        </nav>

        <div className="sp-hero-split">
        <header className="sp-hero">
          <span className="race">{view.raceName ?? 'Buổi chạy'}</span>
          <h1>{view.runnerName}</h1>
          {view.status === 'SCHEDULED' ? (
            <p>Chưa xuất phát{view.scheduledStartAt !== undefined ? ` · dự kiến ${when(view.scheduledStartAt)}` : ''}. Trang sẽ tự cập nhật khi Runner bắt đầu.</p>
          ) : (
            <p>{view.progressText.headline}</p>
          )}
          {view.startedAt !== undefined && (
            <p className="sp-legend">
              Bắt đầu lúc {when(view.startedAt)} {view.startSource === 'GPS' ? <Tag>GPS</Tag> : view.startSource === 'MANUAL' ? '(Runner bấm bắt đầu)' : ''}
            </p>
          )}
          {matched && (
            <div className="sp-bar" role="progressbar" aria-valuenow={Math.round(matched.percentComplete)} aria-valuemin={0} aria-valuemax={100}>
              <i style={{ width: `${matched.percentComplete}%` }} />
            </div>
          )}
          {view.progressText.gpsLost && <div className="sp-note">{view.progressText.gpsLost}</div>}
          {view.stale && !view.progressText.gpsLost && view.dataAgeSeconds !== undefined && (
            <div className="sp-note">Dữ liệu chưa được cập nhật {Math.round(view.dataAgeSeconds / 60) >= 1 ? `${Math.round(view.dataAgeSeconds / 60)} phút` : `${Math.round(view.dataAgeSeconds)} giây`}, đang hiển thị vị trí cuối cùng.</div>
          )}
        </header>
        <RunnerHero pose="stride" word={'KEEP\nMOVING'} caption={view.status === 'LIVE' ? 'Đang chạy' : view.status === 'SCHEDULED' ? 'Sắp xuất phát' : 'Đã về'} />
        </div>

        <div className="sp-grid">
          <div className="sp-stat">
            <small>Đã chạy</small>
            <b>
              {matched ? formatKm(matched.matchedMeters).replace(' km', '') : '—'}
              <em>km</em>
              {matched && <Tag>ESTIMATED</Tag>}
            </b>
          </div>
          <div className="sp-stat">
            <small>Còn lại</small>
            <b>
              {matched ? formatKm(matched.remainingMeters).replace(' km', '') : '—'}
              <em>km</em>
              {matched && <Tag>ESTIMATED</Tag>}
            </b>
          </div>
          <div className="sp-stat">
            <small>Pace hiện tại</small>
            <b>
              {view.pace.current ? formatPace(view.pace.current).replace(' /km', '') : '—'}
              <em>/km</em>
              {view.pace.current && <Tag>ESTIMATED</Tag>}
            </b>
          </div>
          <div className="sp-stat">
            <small>Pace trung bình</small>
            <b>
              {view.pace.average ? formatPace(view.pace.average).replace(' /km', '') : '—'}
              <em>/km</em>
              {view.pace.average && <Tag>ESTIMATED</Tag>}
            </b>
          </div>
        </div>

        <h2 className="sp-h2">Vị trí</h2>
        <div className="sp-rule" />
        <div className="sp-map">
          <RouteMap
            dark
            points={view.route.points}
            checkpoints={view.checkpoints}
            runner={{ ...(view.positions.matched ? { matched: view.positions.matched } : {}), ...(view.positions.rawGps ? { raw: view.positions.rawGps } : {}) }}
            highlightIndex={hover}
            onHoverIndex={setHover}
          />
        </div>
        <p className="sp-legend">
          Chấm cam: vị trí đã khớp vào tuyến (ước tính). Hình thoi rỗng: vị trí GPS thô. Tổng cự ly tuyến {formatKm(view.stats.totalDistanceMeters)} <Tag tone="route">ROUTE</Tag>
        </p>

        <h2 className="sp-h2">Địa hình sắp tới</h2>
        <div className="sp-rule" />
        <div className="sp-card">
          {view.upcomingTerrain ? (
            <>
              <p className="headline">
                {view.upcomingTerrain.headline} <Tag tone="route">ROUTE</Tag>
              </p>
              <p className="sub">
                {view.upcomingTerrain.distance} <Tag>ESTIMATED</Tag>
              </p>
            </>
          ) : view.terrain.status === 'UNAVAILABLE' ? (
            <p className="headline">{view.terrain.message}</p>
          ) : matched ? (
            <p className="headline">Phía trước không còn đoạn địa hình nào khác.</p>
          ) : (
            <p className="headline">Chưa xác định được vị trí trên tuyến.</p>
          )}
        </div>

        {elevation.status !== 'UNAVAILABLE' ? (
          <div className="sp-card" style={{ marginTop: 16 }}>
            {elevation.status === 'AVAILABLE' && (
              <p className="sp-legend" style={{ margin: '0 0 10px' }}>
                D+ {formatMeters(elevation.gainMeters)} · D- {formatMeters(elevation.lossMeters)} · cao nhất {formatMeters(elevation.highestMeters)} · thấp nhất {formatMeters(elevation.lowestMeters)} <Tag tone="route">{elevation.provider ?? elevation.source}</Tag>
              </p>
            )}
            {elevation.status === 'UNRELIABLE' && <div className="sp-note">Độ cao không đáng tin, không hiển thị D+/D-: {elevation.reasons.map((r) => r.message).join(' ')}</div>}
            <ElevationChart dark profile={elevation.profile} {...(matched ? { progressMeters: matched.matchedMeters } : {})} highlightIndex={hover} onHoverIndex={setHover} />
          </div>
        ) : (
          <div className="sp-note">{elevation.message}</div>
        )}

        <h2 className="sp-h2">Checkpoint</h2>
        <div className="sp-rule" />
        <div className="sp-cp-grid">
          {view.checkpoints.map((c) => (
            <div key={c.checkpoint.id} className={`sp-cp${c.isNext ? ' next' : ''}${c.status === 'ESTIMATED_PASSED' ? ' estimated' : ''}`}>
              <div className="glyph">{GLYPHS[c.checkpoint.type]}</div>
              <h3>{c.checkpoint.name}</h3>
              <div className="meta">
                {CHECKPOINT_TYPE_LABELS[c.checkpoint.type]} · km {formatKm(c.checkpoint.distanceMeters).replace(' km', '')} <Tag tone="route">ROUTE</Tag>
              </div>
              <div className="state">
                {c.label}
                {c.status === 'CONFIRMED_PASSED' && <Tag tone="ok">CONFIRMED</Tag>}
                {c.status === 'ESTIMATED_PASSED' && <Tag>ESTIMATED</Tag>}
                {c.distanceToMeters !== undefined && (
                  <div className="meta">
                    {c.isNext ? 'Kế tiếp · ' : ''}còn {formatKm(c.distanceToMeters)} (ước tính)
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
        {view.progressText.nextCheckpoint && <p className="sp-legend">{view.progressText.nextCheckpoint}</p>}

        <h2 className="sp-h2">Cổ vũ</h2>
        <div className="sp-rule" />
        <DisplayNameForm />
        <p className="sp-legend" style={{ marginTop: 32 }}>
          Bản đồ: OpenFreeMap, © OpenMapTiles, dữ liệu © OpenStreetMap. "Đã qua" chỉ hiện khi Runner xác nhận; còn lại là "ước tính đã qua".
        </p>
      </div>
    </div>
  );
}
