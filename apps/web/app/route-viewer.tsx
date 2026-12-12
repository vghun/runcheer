'use client';

import {
  CHECKPOINT_TYPE_LABELS,
  analyzeRoute,
  classifyCheckpoints,
  clearCheckpointConfirmation,
  computeRouteStats,
  confirmCheckpoint,
  createCheckpointAtKm,
  importCheckpoints,
  parseGpx,
  resolveElevation,
  sortCheckpoints,
  withStartAndFinish,
  type AnalyzedRoute,
  type Checkpoint,
  type GpxIssue,
  type PendingChoice,
  type RouteStats,
} from '@runcheer/geo-core';
import { useMemo, useState } from 'react';
import { ElevationChart } from './elevation-chart';
import { formatKm, formatMeters } from './format';
import { MapSwitch, type MapMode } from './map-switch';
import { RouteMap } from './route-map';
import { RouteMap3D } from './route-map-3d';

type View =
  | { kind: 'idle' }
  | { kind: 'rejected'; fileName: string; errors: GpxIssue[] }
  | { kind: 'ready'; fileName: string; route: AnalyzedRoute; stats: RouteStats; warnings: GpxIssue[] };

interface ImportReport {
  messages: string[];
  pending: PendingChoice[];
}

import { newId } from './new-id';

function Notice({ tone, title, items }: { tone: 'warn' | 'err'; title: string; items: string[] }) {
  return (
    <div className={`notice ${tone}`}>
      <strong>{title}</strong>
      <ul>
        {items.map((m, i) => (
          <li key={i}>{m}</li>
        ))}
      </ul>
    </div>
  );
}

export function RouteViewer() {
  const [view, setView] = useState<View>({ kind: 'idle' });
  const [hover, setHover] = useState<number | null>(null);
  const [mapMode, setMapMode] = useState<MapMode>('2d');
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  const [report, setReport] = useState<ImportReport>({ messages: [], pending: [] });
  // Preview only: lets you see how the statuses look at a position. It is not Runner data.
  const [previewOn, setPreviewOn] = useState(false);
  const [previewMeters, setPreviewMeters] = useState(0);

  const views = useMemo(() => classifyCheckpoints(checkpoints, previewOn ? previewMeters : undefined), [checkpoints, previewOn, previewMeters]);

  function runImport(source: Parameters<typeof importCheckpoints>[0], route: AnalyzedRoute, stats: RouteStats, base: Checkpoint[]) {
    const result = importCheckpoints(source, route, stats, { makeId: newId });
    const messages: string[] = [];
    let merged = base;
    let pending: PendingChoice[] = [];
    if (result.status === 'FAILED') messages.push(...result.errors.map((e) => e.message));
    else if (result.status === 'NONE_FOUND') messages.push(result.message);
    else {
      merged = [...base, ...result.created];
      pending = result.needsChoice;
      messages.push(...result.rejected.map((r) => r.message), ...result.warnings.map((w) => w.message));
      if (result.created.length > 0) messages.unshift(`Đã nhập ${result.created.length} checkpoint.`);
    }
    return { checkpoints: sortCheckpoints(merged), report: { messages, pending } };
  }

  async function onRouteFile(file: File) {
    setHover(null);
    setPreviewOn(false);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const parsed = parseGpx(bytes);
    if (!parsed.ok) {
      setCheckpoints([]);
      setReport({ messages: [], pending: [] });
      return setView({ kind: 'rejected', fileName: file.name, errors: parsed.errors });
    }
    const route = analyzeRoute(parsed.route);
    // No DEM adapter is wired up yet: a GPX without elevation shows "không có dữ liệu độ cao".
    const stats = computeRouteStats(await resolveElevation(route));
    // Waypoints of the same file are the organizer's checkpoints. START and FINISH are the only ones added by the system.
    const imported = runImport({ format: 'GPX', content: bytes }, route, stats, []);
    const withEnds = withStartAndFinish(imported.checkpoints, route, stats, () => newId());
    setCheckpoints(withEnds);
    setReport(imported.report);
    setPreviewMeters(0);
    setView({ kind: 'ready', fileName: file.name, route, stats, warnings: parsed.warnings });
  }

  async function onCheckpointFile(file: File) {
    if (view.kind !== 'ready') return;
    const isGpx = /\.gpx$/i.test(file.name);
    const source = isGpx ? ({ format: 'GPX', content: new Uint8Array(await file.arrayBuffer()) } as const) : ({ format: 'CSV', content: await file.text() } as const);
    const imported = runImport(source, view.route, view.stats, checkpoints);
    setCheckpoints(imported.checkpoints);
    setReport(imported.report);
  }

  function choose(pending: PendingChoice, km: number) {
    if (view.kind !== 'ready') return;
    const made = createCheckpointAtKm(view.route, view.stats, pending.draft, km);
    if (made.status !== 'CREATED') return;
    setCheckpoints((cur) => sortCheckpoints([...cur, made.checkpoint]));
    setReport((r) => ({ ...r, pending: r.pending.filter((p) => p !== pending) }));
  }

  function toggleConfirm(id: string) {
    setCheckpoints((cur) => cur.map((c) => (c.id !== id ? c : c.confirmed ? clearCheckpointConfirmation(c) : confirmCheckpoint(c, Date.now()))));
  }

  const elevation = view.kind === 'ready' ? view.stats.elevation : undefined;

  return (
    <>
      <label className="picker">
        Chọn file GPX
        <input type="file" accept=".gpx,application/gpx+xml,text/xml" onChange={(e) => e.target.files?.[0] && void onRouteFile(e.target.files[0])} />
      </label>
      {view.kind !== 'idle' && <span className="filename">{view.fileName}</span>}

      {view.kind === 'rejected' && <Notice tone="err" title="File bị từ chối" items={view.errors.map((e) => e.message)} />}

      {view.kind === 'ready' && (
        <>
          <div className="panel">
            <div className="stats">
              <div className="stat">
                <b>
                  {formatKm(view.stats.totalDistanceMeters)}
                  <span className="tag">ROUTE</span>
                </b>
                <span>Tổng cự ly</span>
              </div>
              {elevation?.status === 'AVAILABLE' && (
                <>
                  <div className="stat"><b>{formatMeters(elevation.gainMeters)}</b><span>D+ (leo)</span></div>
                  <div className="stat"><b>{formatMeters(elevation.lossMeters)}</b><span>D- (xuống)</span></div>
                  <div className="stat"><b>{formatMeters(elevation.highestMeters)}</b><span>Cao nhất</span></div>
                  <div className="stat"><b>{formatMeters(elevation.lowestMeters)}</b><span>Thấp nhất</span></div>
                  <div className="stat">
                    <b>
                      {elevation.source}
                      <span className="tag">{elevation.provider ?? 'ROUTE'}</span>
                    </b>
                    <span>Nguồn độ cao</span>
                  </div>
                </>
              )}
            </div>
            {elevation?.status === 'UNAVAILABLE' && <Notice tone="warn" title={elevation.message} items={elevation.note ? [elevation.note] : []} />}
            {elevation?.status === 'UNRELIABLE' && (
              <Notice tone="warn" title="Độ cao không đáng tin, không hiển thị D+/D-" items={elevation.reasons.map((r) => r.message)} />
            )}
            {view.warnings.length > 0 && <Notice tone="warn" title="Cảnh báo về file" items={view.warnings.map((w) => w.message)} />}
          </div>

          <MapSwitch mode={mapMode} onChange={setMapMode} />
          {mapMode === '3d' ? <RouteMap3D points={view.route.points} checkpoints={views.map((v) => ({ name: v.checkpoint.name, lat: v.checkpoint.lat, lon: v.checkpoint.lon, type: v.checkpoint.type, confirmed: v.status === 'CONFIRMED_PASSED' }))} /> : <RouteMap points={view.route.points} checkpoints={views} highlightIndex={hover} onHoverIndex={setHover} />}

          {elevation && elevation.status !== 'UNAVAILABLE' && (
            <div className="panel">
              <ElevationChart profile={elevation.profile} highlightIndex={hover} onHoverIndex={setHover} />
              <p className="hint">Đường đậm: độ cao đã làm mượt. Đường nhạt: độ cao gốc. Rê chuột trên biểu đồ hoặc trên tuyến để xem vị trí tương ứng.</p>
            </div>
          )}

          <div className="panel">
            <div className="row">
              <strong>Checkpoint ({views.length})</strong>
              <label className="picker small">
                Nhập checkpoint (CSV hoặc GPX)
                <input type="file" accept=".csv,.gpx,text/csv,text/xml" onChange={(e) => e.target.files?.[0] && void onCheckpointFile(e.target.files[0])} />
              </label>
            </div>
            {report.messages.length > 0 && <Notice tone="warn" title="Kết quả nhập checkpoint" items={report.messages} />}
            {report.pending.map((p) => (
              <div key={p.draft.id} className="notice warn">
                <strong>{p.message}</strong>
                <div className="choices">
                  {p.candidates.map((c) => (
                    <button key={c.distanceMeters} type="button" onClick={() => choose(p, c.distanceMeters)}>
                      Chọn km {formatKm(c.distanceMeters).replace(' km', '')}
                    </button>
                  ))}
                </div>
              </div>
            ))}

            <table className="cp-table">
              <tbody>
                {views.map((v) => (
                  <tr key={v.checkpoint.id} className={v.isNext ? 'next' : undefined}>
                    <td>{v.checkpoint.name}</td>
                    <td>{CHECKPOINT_TYPE_LABELS[v.checkpoint.type]}</td>
                    <td>
                      {formatKm(v.checkpoint.distanceMeters)}
                      <span className="tag">ROUTE</span>
                    </td>
                    <td>{v.checkpoint.elevationMeters !== undefined ? `${formatMeters(v.checkpoint.elevationMeters)} (${v.checkpoint.elevationSource})` : '—'}</td>
                    <td>
                      {v.label}
                      {v.status === 'CONFIRMED_PASSED' && <span className="tag">CONFIRMED</span>}
                      {v.status === 'ESTIMATED_PASSED' && <span className="tag est">ESTIMATED</span>}
                      {v.distanceToMeters !== undefined && (
                        <span className="muted">
                          {' '}
                          · còn {formatKm(v.distanceToMeters)} (ước tính){v.isNext ? ' · kế tiếp' : ''}
                        </span>
                      )}
                    </td>
                    <td>
                      <button type="button" onClick={() => toggleConfirm(v.checkpoint.id)}>
                        {v.checkpoint.confirmed ? 'Hủy xác nhận' : 'Xác nhận đã qua'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="hint">
              "Đã qua" chỉ hiện khi Runner bấm xác nhận. Checkpoint mà tiến độ ước tính đã vượt qua được ghi "Ước tính đã qua".
            </p>

            <label className="preview">
              <input type="checkbox" checked={previewOn} onChange={(e) => setPreviewOn(e.target.checked)} /> Xem thử trạng thái tại một vị trí (không phải dữ liệu thật của Runner)
            </label>
            {previewOn && (
              <div>
                <input type="range" min={0} max={Math.round(view.stats.totalDistanceMeters)} step={10} value={previewMeters} onChange={(e) => setPreviewMeters(Number(e.target.value))} style={{ width: '100%' }} />
                <span className="muted">Vị trí xem thử: km {formatKm(previewMeters).replace(' km', '')}</span>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}
