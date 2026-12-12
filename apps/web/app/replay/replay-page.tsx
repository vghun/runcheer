'use client';

import { SectionHead, SiteFooter, SiteNav } from '../chrome';
import '../spectator/spectator.css';
import {
  analyzeRoute,
  buildSpectatorView,
  computeRouteStats,
  importCheckpoints,
  parseGpx,
  replayTrack,
  resolveElevation,
  withStartAndFinish,
  type AnalyzedRoute,
  type Checkpoint,
  type GpsFix,
  type MatchResult,
  type SpectatorSnapshot,
} from '@runcheer/geo-core';
import { useEffect, useMemo, useState } from 'react';
import { SpectatorDashboard } from '../spectator/dashboard';

interface Loaded {
  route: AnalyzedRoute;
  checkpoints: Checkpoint[];
  fixes: GpsFix[];
  results: MatchResult[];
}

const SPEEDS = [1, 10, 60, 300];
import { newId } from '../new-id';

/**
 * Replays a recorded GPS track (a GPX with times) over a route, as if the session were live.
 * It is the way to check route matching, pace, terrain and checkpoints without a phone, with data you supply.
 * Nothing here is made up: positions and times come from your two files.
 */
export function ReplayPage() {
  const [routeFile, setRouteFile] = useState<File | null>(null);
  const [trackFile, setTrackFile] = useState<File | null>(null);
  const [error, setError] = useState<string[]>([]);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [clockMs, setClockMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(60);

  async function load() {
    if (!routeFile || !trackFile) return;
    setError([]);
    setLoaded(null);
    setPlaying(false);
    const routeBytes = new Uint8Array(await routeFile.arrayBuffer());
    const parsedRoute = parseGpx(routeBytes);
    if (!parsedRoute.ok) return setError(['Tuyến: ', ...parsedRoute.errors.map((e) => e.message)]);
    const parsedTrack = parseGpx(new Uint8Array(await trackFile.arrayBuffer()));
    if (!parsedTrack.ok) return setError(['Track GPS: ', ...parsedTrack.errors.map((e) => e.message)]);
    if (parsedTrack.route.points.some((p) => p.time === undefined)) {
      return setError(['Track GPS không có thời gian ở mọi điểm (<time>), nên không phát lại được.']);
    }
    const route = analyzeRoute(parsedRoute.route);
    const stats = computeRouteStats(await resolveElevation(route));
    const imported = importCheckpoints({ format: 'GPX', content: routeBytes }, route, stats, { makeId: newId });
    const fromFile = imported.status === 'DONE' ? imported.created : [];
    const checkpoints = withStartAndFinish(fromFile, route, stats, () => newId());
    const fixes: GpsFix[] = parsedTrack.route.points.map((p) => ({ lat: p.lat, lon: p.lon, time: p.time as number }));
    const { results } = replayTrack(route.points, fixes);
    setLoaded({ route, checkpoints, fixes, results });
    setClockMs(fixes[0]!.time);
  }

  const first = loaded?.fixes[0]?.time ?? 0;
  const lastTime = loaded?.fixes[loaded.fixes.length - 1]?.time ?? 0;

  useEffect(() => {
    if (!playing || !loaded) return;
    const id = setInterval(() => {
      setClockMs((t) => {
        const next = t + speed * 250;
        if (next >= lastTime) {
          setPlaying(false);
          return lastTime;
        }
        return next;
      });
    }, 250);
    return () => clearInterval(id);
  }, [playing, speed, loaded, lastTime]);

  const view = useMemo(() => {
    if (!loaded) return null;
    const { route, fixes, results } = loaded;
    let index = -1;
    for (let i = 0; i < fixes.length && fixes[i]!.time <= clockMs; i++) index = i;
    if (index < 0) index = 0;
    const samples = [];
    for (let i = 0; i <= index; i++) if (results[i]!.hasMatched) samples.push({ time: fixes[i]!.time, progressMeters: results[i]!.progressMeters });
    const fix = fixes[index]!;
    const result = results[index]!;
    const snapshot: SpectatorSnapshot = {
      runnerName: 'Phát lại',
      raceName: routeFile?.name ?? 'Buổi chạy',
      status: index >= fixes.length - 1 ? 'ENDED' : 'LIVE',
      startedAt: fixes[0]!.time,
      ...(index >= fixes.length - 1 ? { endedAt: fix.time } : {}),
      asOf: fix.time,
      route: {
        points: route.points.map((p) => ({ lat: p.lat, lon: p.lon, ...(p.ele !== undefined ? { ele: p.ele } : {}) })),
        elevationSource: route.elevation.status === 'FULL' ? 'GPX' : 'NONE',
      },
      checkpoints: loaded.checkpoints,
      samples,
      match: { status: result.status, ...(result.confidence ? { confidence: result.confidence } : {}) },
      lastFix: { lat: fix.lat, lon: fix.lon, time: fix.time },
    };
    return buildSpectatorView(snapshot);
  }, [loaded, clockMs, routeFile]);

  return (
    <div className="sp-root">
      <SiteNav>
        <span className="sp-pill">Phát lại</span>
      </SiteNav>
      <div className="sp-wrap sp-section">
        <SectionHead eyebrow="Công cụ kiểm thử" title="Phát lại buổi chạy" />
        <p className="sp-legend">Chọn file GPX của tuyến và file GPX của track GPS đã ghi (có thời gian từng điểm). Trang sẽ phát lại như một buổi chạy đang diễn ra. Đây là công cụ kiểm thử, không phải trang cổ động viên thật.</p>
        <div className="sp-tools">
          <label className="sp-btn">
            {routeFile ? `Tuyến: ${routeFile.name}` : 'Chọn tuyến (GPX)'}
            <input type="file" accept=".gpx" onChange={(e) => setRouteFile(e.target.files?.[0] ?? null)} />
          </label>
          <label className="sp-btn">
            {trackFile ? `Track: ${trackFile.name}` : 'Chọn track GPS (GPX)'}
            <input type="file" accept=".gpx" onChange={(e) => setTrackFile(e.target.files?.[0] ?? null)} />
          </label>
          <button className="sp-btn" type="button" disabled={!routeFile || !trackFile} onClick={() => void load()}>
            Phát lại
          </button>
        </div>
        {error.length > 0 && <div className="sp-note">{error.join(' ')}</div>}

        {loaded && (
          <div className="sp-card" style={{ marginBottom: 16 }}>
            <div className="sp-tools" style={{ margin: 0 }}>
              <button className="sp-btn" type="button" onClick={() => setPlaying((p) => !p)}>
                {playing ? 'Tạm dừng' : 'Chạy'}
              </button>
              {SPEEDS.map((s) => (
                <button key={s} className={`sp-btn ghost${speed === s ? ' on' : ''}`} type="button" onClick={() => setSpeed(s)}>
                  ×{s}
                </button>
              ))}
              <span className="sp-legend">
                {Math.floor((clockMs - first) / 60000)} phút {Math.floor(((clockMs - first) % 60000) / 1000)} giây / {Math.floor((lastTime - first) / 60000)} phút
              </span>
            </div>
            <input className="sp-range" type="range" min={first} max={lastTime} step={1000} value={clockMs} onChange={(e) => setClockMs(Number(e.target.value))} />
          </div>
        )}
      </div>
      {view && <SpectatorDashboard view={view} embedded />}
      <SiteFooter map note="Công cụ kiểm thử: số liệu là phát lại từ file, không phải buổi chạy thật." />
    </div>
  );
}
