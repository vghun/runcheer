'use client';

import {
  activityOverview,
  activitySourceLabel,
  awardReasonText,
  cumulativeDistancesMeters,
  fileMatchesRun,
  fileMatchText,
  gapsText,
  progressGaps,
  skippedText,
  readActivityFile,
  thinActivity,
  type ActivityOverview,
  type AwardReason,
  type ImportPayload,
  type Stroke,
} from '@runcheer/geo-core';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { clock } from '../spectator/splits';
import type { RaceKindInfo } from './api';
import { km, paceText, type RunResult, type RunView } from './history-page';
import { Sheet } from './plan-ui';
import { KindPrompt } from './race-kind';
import { useRunner } from './runner-shell';

/** `GET /sessions/:id/result` → `award` (apps/api award.ts). */
export type AwardView =
  | { eligible: true; race: { name: string; eventDistance: string; eventMeters?: number; bib?: string }; signatures: Stroke[][] }
  | { eligible: false; reason: AwardReason };

/** The race of a run, as the result page gets it. */
export type ResultRace = RaceKindInfo & { id: string; name: string; createdAt: number };

const lengthOf = (points: ReadonlyArray<{ lat: number; lon: number }> | undefined) => {
  if (!points || points.length < 2) return undefined;
  return cumulativeDistancesMeters(points).at(-1);
};

/**
 * Under a run's figures, the Runner's own: whether the race earned the award (the award itself is in the app,
 * owner's decision 15/12/2026), why not, and the way out when the app measured badly: the watch's file.
 */
export function AwardNote({ result, view, onChanged }: { result: RunResult; view: RunView; onChanged: () => void }) {
  const { call } = useRunner();
  const race = result.race;
  const award = result.award;
  if (race && !race.kind) {
    return (
      <KindPrompt
        raceName={race.name}
        onSave={async (body) => {
          await call(`/races/${encodeURIComponent(race.id)}`, { method: 'PATCH', json: body });
          onChanged();
        }}
      />
    );
  }
  if (!award) return null;
  if (award.eligible) {
    return (
      <p className="aw-note">
        <b>Bằng khen</b> · Bạn đã hoàn thành giải, chạy đủ tuyến. Mở app RunCheer (Lịch sử › buổi này) để xem bằng khen có lời chúc viết tay của người cổ vũ, xếp chữ ký và lưu ảnh.
      </p>
    );
  }
  if (award.reason === 'NOT_EVENT' || award.reason === 'NOT_ENDED') return null;
  if (award.reason === 'RACE_TOO_LATE') return <p className="aw-note off"><b>Không có bằng khen</b> · {awardReasonText('RACE_TOO_LATE')}</p>;
  const routeMeters = lengthOf(view.file ? result.raceRoute?.points : result.route?.points);
  // A skipped part (turned back early) is said as such, not as missing GPS.
  const skipped = view.summary.skipped;
  const gaps = view.file ? undefined : [gapsText(progressGaps(result.samples, result.session.startedAt, {}, skipped)), skippedText(skipped)].filter(Boolean).join(' · ') || undefined;
  return (
    <p className="aw-note off">
      <b>Chưa có bằng khen</b> · {awardReasonText('INCOMPLETE', view.distanceMeters, routeMeters)}
      {gaps ? ` ${gaps}.` : ''}
      {!view.file ? ' App đo thiếu? Thay bằng file đồng hồ của chính buổi này: đủ tuyến thì có bằng khen.' : ''}
    </p>
  );
}

type Picked =
  | { kind: 'idle' }
  | { kind: 'reading' }
  | { kind: 'bad'; message: string }
  | { kind: 'ready'; fileName: string; payload: ImportPayload; overview: ActivityOverview };

const ACCEPT = '.tcx,.fit,.gpx,.zip,application/gpx+xml,application/zip,application/octet-stream,text/xml';

/** "Thay bằng file đồng hồ": any finished run recorded by the app (owner's decision 15/12/2026). */
export function ReplaceWithFileButton({ result, view, onChanged }: { result: RunResult; view: RunView; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="sp-btn" onClick={() => setOpen(true)}>Thay bằng file đồng hồ</button>
      {open ? createPortal(<ReplaceSheet result={result} view={view} onClose={() => setOpen(false)} onDone={() => { setOpen(false); onChanged(); }} />, document.body) : null}
    </>
  );
}

function ReplaceSheet({ result, view, onClose, onDone }: { result: RunResult; view: RunView; onClose: () => void; onDone: () => void }) {
  const { call } = useRunner();
  const [picked, setPicked] = useState<Picked>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function onFile(file: File) {
    setError(undefined);
    setPicked({ kind: 'reading' });
    try {
      const read = readActivityFile(file.name, new Uint8Array(await file.arrayBuffer()));
      if (read.kind === 'COURSE') return setPicked({ kind: 'bad', message: 'File này là tuyến (course), không phải buổi đã chạy.' });
      if (read.kind === 'UNREADABLE') return setPicked({ kind: 'bad', message: read.reason });
      const payload = thinActivity(read.activity);
      // The server checks the same; this only says it sooner.
      const match = fileMatchesRun(payload, { startedAt: result.session.startedAt, route: result.route?.points ?? [] });
      if (!match.ok) return setPicked({ kind: 'bad', message: fileMatchText(match.reason) });
      setPicked({ kind: 'ready', fileName: file.name, payload, overview: activityOverview(payload) });
    } catch {
      setPicked({ kind: 'bad', message: 'Không đọc được file này.' });
    }
  }

  async function replace() {
    if (picked.kind !== 'ready') return;
    setBusy(true);
    setError(undefined);
    try {
      await call(`/sessions/${encodeURIComponent(result.session.id)}/replace-with-file`, { method: 'POST', json: { activity: picked.payload } });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thay được.');
      setBusy(false);
    }
  }

  const fileInput = <input type="file" accept={ACCEPT} onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />;
  const pace = (s?: number) => (s !== undefined ? `${paceText(s)} /km` : '—');
  return (
    <Sheet title="Thay bằng file đồng hồ" onClose={onClose}>
      <div className="pr-form">
        <p className="rn-hint">
          Chọn file của <b>chính buổi này</b> tải từ Garmin Connect hoặc Strava (.tcx, .fit, .gpx, .zip). File phải cùng ngày và chạy theo cùng tuyến; giờ bấm đồng hồ lệch một chút cũng được. Buổi chạy giữ nguyên lời cổ vũ, chữ ký và liên kết; số liệu đổi sang số của đồng hồ. Không quay lại số của app được.
        </p>
        {picked.kind === 'reading' ? <p className="rn-empty">Đang đọc file…</p> : null}
        {picked.kind === 'bad' ? <p className="rn-err" role="alert">{picked.message}</p> : null}
        {picked.kind === 'ready' ? (
          <div className="aw-compare">
            <div>
              <small>App (ESTIMATED)</small>
              <b>{km(view.distanceMeters)} km</b>
              <span>{view.durationSeconds !== undefined ? clock(view.durationSeconds) : '—'} · {pace(view.averagePaceSecondsPerKm)}</span>
            </div>
            <span aria-hidden>→</span>
            <div>
              <small>{activitySourceLabel(picked.payload.source, picked.payload.device)}</small>
              <b>{km(picked.overview.distanceMeters)} km</b>
              <span>{clock(picked.overview.durationSeconds)} · {pace(picked.overview.averagePaceSecondsPerKm)}</span>
            </div>
          </div>
        ) : null}
        {error ? <p className="rn-err" role="alert">{error}</p> : null}
        <div className="rn-actions">
          {picked.kind === 'ready' ? (
            <button type="button" className="sp-btn primary" disabled={busy} onClick={() => void replace()}>{busy ? 'Đang thay…' : 'Thay số liệu'}</button>
          ) : null}
          <label className="sp-btn rn-file">
            {picked.kind === 'idle' ? 'Chọn file' : 'Chọn file khác'}
            {fileInput}
          </label>
        </div>
      </div>
    </Sheet>
  );
}
