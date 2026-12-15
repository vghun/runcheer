import {
  activityOverview,
  activitySourceLabel,
  awardReasonText,
  cumulativeDistancesMeters,
  fileMatchesRun,
  fileMatchText,
  gapsText,
  progressGaps,
  readActivityFile,
  RECORD_LABEL,
  thinActivity,
  type ActivityOverview,
  type ImportPayload,
} from '@runcheer/geo-core';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Modal, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { ApiError, getMe, replaceWithFile, updateRace, type RunnerSignature, type Stroke } from './api';
import { distanceLabel } from './race-kind';
import { KindPrompt } from './race-kind-fields';
import { loadRaces } from './races';
import { effortValue, freshRecordsOf, type RunRow } from './records';
import { WEB_URL } from './route-3d-view';
import { clock, km, pace } from './run-view';
import { shareInputOf, sharePngFile } from './share-image-view';
import { SignaturesPanel } from './signatures-panel';
import { colors, fonts, s } from './theme';
import { BackButton, Button, Card, Sheet } from './ui';

/** What the web page /embed/award draws (apps/web/app/award/award-draw.ts `AwardImageInput`). */
export interface AwardInput {
  runnerName: string;
  raceName: string;
  distanceLabel: string;
  bib?: string;
  startedAt: number;
  distanceMeters: number;
  durationSeconds?: number;
  averagePaceSecondsPerKm?: number;
  source: string;
  route: Array<{ lat: number; lon: number }>;
  routeDistances?: number[];
  records?: Array<{ label: string; value: string }>;
  gaps?: string;
  signatures: Stroke[][];
}

const routeLength = (points: ReadonlyArray<{ lat: number; lon: number }> | undefined) => (points && points.length >= 2 ? cumulativeDistancesMeters(points).at(-1) : undefined);

/** "Thiếu dữ liệu GPS km 6,8–9,5" for a run recorded by the app; a watch file has its own record. */
const gapsOf = ({ result, view }: RunRow) => (view.file ? undefined : gapsText(progressGaps(result.samples, result.session.startedAt)));

/**
 * The award's figures, worked out on the phone by geo-core (same numbers as the result screen); the server only
 * says whether the award is due and sends the signatures.
 */
export function awardInputOf(row: RunRow, all: RunRow[], runnerName: string): AwardInput | undefined {
  const { result, view } = row;
  const award = result.award;
  if (!award?.eligible) return undefined;
  const share = shareInputOf(result, view, award.race.name);
  const records = freshRecordsOf(row, all).map((r) => ({ label: RECORD_LABEL[r.effort.key], value: effortValue(r.effort) }));
  const gaps = gapsOf(row);
  return {
    runnerName,
    raceName: award.race.name,
    distanceLabel: distanceLabel(award.race) ?? '',
    ...(award.race.bib ? { bib: award.race.bib } : {}),
    startedAt: result.session.startedAt,
    distanceMeters: view.distanceMeters,
    ...(view.durationSeconds !== undefined ? { durationSeconds: view.durationSeconds } : {}),
    ...(view.averagePaceSecondsPerKm !== undefined ? { averagePaceSecondsPerKm: view.averagePaceSecondsPerKm } : {}),
    source: share?.source ?? (view.file ? (view.sourceLabel ?? 'Từ file') : 'ESTIMATED · đo dọc tuyến từ app'),
    route: share?.route ?? [],
    ...(share?.routeDistances ? { routeDistances: share.routeDistances } : {}),
    ...(records.length ? { records } : {}),
    ...(gaps ? { gaps } : {}),
    signatures: award.signatures,
  };
}

/**
 * The award: drawn by the web page /embed/award in a WebView (same drawing as everywhere), from the figures the phone
 * worked out. "Chữ ký" hides and orders the handwritten wishes; the award is redrawn at once. "Lưu / chia sẻ ảnh"
 * gets the PNG back and opens the share sheet. Nothing goes to a server except the signature changes.
 */
export function AwardModal({ input, raceId, open, onClose, onSignedOut }: { input: AwardInput; raceId: string; open: boolean; onClose: (changed: boolean) => void; onSignedOut?: () => void }) {
  const web = useRef<ComponentRef<typeof WebView>>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [signing, setSigning] = useState(false);
  const [current, setCurrent] = useState(input);
  const changed = useRef(false);
  useEffect(() => setCurrent(input), [input]);
  const inject = useMemo(() => `window.__RUNCHEER_AWARD__ = ${JSON.stringify(input)}; true;`, [input]);

  const redraw = (list: RunnerSignature[]) => {
    const signatures = list.filter((x) => !x.hidden).map((x) => x.strokes);
    // The list also arrives when the sheet opens: redraw only when it differs.
    if (JSON.stringify(signatures) === JSON.stringify(current.signatures)) return;
    const next = { ...current, signatures };
    setCurrent(next);
    changed.current = true;
    web.current?.postMessage(JSON.stringify({ award: next }));
  };

  const close = () => {
    onClose(changed.current);
    changed.current = false;
  };

  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={{ paddingTop: 56, paddingHorizontal: 18, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <BackButton onPress={close} />
          <Text style={{ flex: 1, fontFamily: fonts.displayBold, fontSize: 24, lineHeight: 30, color: colors.ink }} accessibilityRole="header">Bằng khen</Text>
          <Button title={`Chữ ký · ${current.signatures.length}`} tone="soft" height={42} onPress={() => setSigning(true)} />
        </View>
        {state === 'error' ? (
          <View style={{ padding: 18, gap: 12 }}>
            <Text style={s.p}>Không mở được trang vẽ bằng khen. Bằng khen được vẽ trên trang web RunCheer nên cần mạng; kiểm tra kết nối rồi thử lại.</Text>
            <Button title="Thử lại" onPress={() => { setState('loading'); setAttempt((n) => n + 1); }} />
          </View>
        ) : (
          <View style={{ flex: 1 }}>
            <WebView
              ref={web}
              key={attempt}
              source={{ uri: `${WEB_URL}/embed/award` }}
              injectedJavaScriptBeforeContentLoaded={inject}
              style={{ flex: 1, backgroundColor: colors.bg }}
              onMessage={(e) => {
                try {
                  const msg = JSON.parse(e.nativeEvent.data) as { type?: string; name?: string; base64?: string };
                  if (msg.type === 'ready') {
                    setState('ready');
                    // A redraw asked for before the page was ready.
                    if (current !== input) web.current?.postMessage(JSON.stringify({ award: current }));
                  }
                  if (msg.type === 'png' && msg.base64) void sharePngFile(msg.name ?? 'runcheer-bang-khen.png', msg.base64);
                } catch {
                  /* not ours */
                }
              }}
              onError={() => setState('error')}
              onHttpError={() => setState('error')}
            />
            {state === 'loading' ? (
              <View pointerEvents="none" style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                <ActivityIndicator color={colors.ink} />
                <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.mut }}>Đang vẽ bằng khen…</Text>
              </View>
            ) : null}
          </View>
        )}
        <Sheet open={signing} onClose={() => setSigning(false)} title="Chữ ký trên bằng khen">
          <SignaturesPanel raceId={raceId} onChange={redraw} {...(onSignedOut ? { onSignedOut } : {})} />
        </Sheet>
      </View>
    </Modal>
  );
}

/**
 * Under a run's figures, the Runner's own: the award when the race earned it, why not otherwise. An old race
 * with no kind is asked once.
 */
export function AwardSection({ row, all, onChanged, onSignedOut }: { row: RunRow; all: RunRow[]; onChanged: () => void; onSignedOut?: () => void }) {
  const { result, view } = row;
  const race = result.race;
  const award = result.award;
  const [open, setOpen] = useState(false);
  const [runnerName, setRunnerName] = useState<string>();

  useEffect(() => {
    if (!award?.eligible) return;
    getMe()
      .then((r) => setRunnerName(r.profile.displayName))
      .catch(() => setRunnerName(''));
  }, [award?.eligible]);

  const input = useMemo(() => (runnerName !== undefined ? awardInputOf(row, all, runnerName) : undefined), [row, all, runnerName]);

  if (race && !race.kind) {
    return (
      <KindPrompt
        raceName={race.name}
        onSave={async (body) => {
          try {
            await updateRace(race.id, body);
          } catch (e) {
            if (e instanceof ApiError && e.status === 401) return onSignedOut?.();
            throw e;
          }
          await loadRaces().catch(() => undefined);
          onChanged();
        }}
      />
    );
  }
  if (!award || (!award.eligible && (award.reason === 'NOT_EVENT' || award.reason === 'NOT_ENDED'))) return null;
  if (award.eligible) {
    return (
      <View style={{ gap: 12, padding: 18, borderRadius: 24, backgroundColor: colors.blk }}>
        <Text style={{ fontFamily: fonts.medium, fontSize: 11, letterSpacing: 1.6, color: colors.ac }}>BẰNG KHEN</Text>
        <Text style={{ fontFamily: fonts.display, fontSize: 20, lineHeight: 26, color: colors.onblk }}>Bạn đã hoàn thành {award.race.name}</Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.blkmut }}>
          RunCheer tự cấp: giải tạo trước, chạy đủ tuyến. {award.signatures.length ? `Có ${award.signatures.length} lời chúc viết tay của người cổ vũ.` : 'Chưa có lời chúc viết tay nào; người cổ vũ ký được tới 24 giờ sau khi bạn về đích.'}
        </Text>
        <Button title="Xem bằng khen" busy={!input && runnerName === undefined} disabled={!input} onPress={() => setOpen(true)} />
        {input ? <AwardModal input={input} raceId={race?.id ?? ''} open={open} onClose={(changed) => { setOpen(false); if (changed) onChanged(); }} {...(onSignedOut ? { onSignedOut } : {})} /> : null}
      </View>
    );
  }
  if (award.reason === 'RACE_TOO_LATE') {
    return (
      <Card style={{ padding: 16 }}>
        <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.ink }}>
          <Text style={{ fontFamily: fonts.semi }}>Không có bằng khen</Text> · {awardReasonText('RACE_TOO_LATE')}
        </Text>
      </Card>
    );
  }
  const routeMeters = routeLength(view.file ? result.raceRoute?.points : result.route?.points);
  const gaps = gapsOf(row);
  return (
    <Card style={{ padding: 16 }}>
      <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.ink }}>
        <Text style={{ fontFamily: fonts.semi }}>Chưa có bằng khen</Text> · {awardReasonText('INCOMPLETE', view.distanceMeters, routeMeters)}
        {gaps ? ` ${gaps}.` : ''}
        {!view.file ? ' App đo thiếu? Thay bằng file đồng hồ của chính buổi này: đủ tuyến thì có bằng khen.' : ''}
      </Text>
    </Card>
  );
}

type Picked =
  | { kind: 'idle' }
  | { kind: 'reading' }
  | { kind: 'bad'; message: string }
  | { kind: 'ready'; fileName: string; payload: ImportPayload; overview: ActivityOverview };

/** "Thay bằng file đồng hồ": any finished run recorded by the app (owner's decision 15/12/2026). */
export function ReplaceWithFileButton({ row, onDone, onSignedOut }: { row: RunRow; onDone: () => void; onSignedOut?: () => void }) {
  const { result, view } = row;
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Picked>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function pick() {
    setError(undefined);
    const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: '*/*' });
    const asset = res.assets?.[0];
    if (res.canceled || !asset) return;
    setPicked({ kind: 'reading' });
    await new Promise((r) => setTimeout(r, 30));
    try {
      const read = readActivityFile(asset.name, new Uint8Array(await new File(asset.uri).arrayBuffer()));
      if (read.kind === 'COURSE') return setPicked({ kind: 'bad', message: 'File này là tuyến (course), không phải buổi đã chạy.' });
      if (read.kind === 'UNREADABLE') return setPicked({ kind: 'bad', message: read.reason });
      const payload = thinActivity(read.activity);
      // The server checks the same; this only says it sooner.
      const match = fileMatchesRun(payload, { startedAt: result.session.startedAt, route: result.route?.points ?? [] });
      if (!match.ok) return setPicked({ kind: 'bad', message: fileMatchText(match.reason) });
      setPicked({ kind: 'ready', fileName: asset.name, payload, overview: activityOverview(payload) });
    } catch {
      setPicked({ kind: 'bad', message: 'Không đọc được file này.' });
    }
  }

  async function replace() {
    if (picked.kind !== 'ready') return;
    setBusy(true);
    setError(undefined);
    try {
      await replaceWithFile(result.session.id, picked.payload);
      setOpen(false);
      setPicked({ kind: 'idle' });
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onSignedOut?.();
      setError(e instanceof Error ? e.message : 'Không thay được. Cần mạng.');
    } finally {
      setBusy(false);
    }
  }

  const paceText = (sec?: number) => (sec !== undefined ? `${pace(sec)} /km` : '—');
  return (
    <>
      <Button title="Thay bằng file đồng hồ" tone="soft" onPress={() => { setPicked({ kind: 'idle' }); setError(undefined); setOpen(true); }} />
      <Sheet open={open} onClose={() => setOpen(false)} title="Thay bằng file đồng hồ">
        <Text style={{ fontFamily: fonts.body, fontSize: 13.5, lineHeight: 20, color: colors.mut }}>
          Chọn file của <Text style={{ fontFamily: fonts.semi, color: colors.ink }}>chính buổi này</Text> tải từ Garmin Connect hoặc Strava (.tcx, .fit, .gpx, .zip). File phải cùng ngày và chạy theo cùng tuyến; giờ bấm đồng hồ lệch một chút cũng được. Buổi chạy giữ nguyên lời cổ vũ, chữ ký và liên kết; số liệu đổi sang số của đồng hồ. Không quay lại số của app được.
        </Text>
        {picked.kind === 'reading' ? <ActivityIndicator color={colors.ink} /> : null}
        {picked.kind === 'bad' ? <Text style={[s.err, { marginTop: 0 }]}>{picked.message}</Text> : null}
        {picked.kind === 'ready' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Card style={{ flex: 1, padding: 12, gap: 2 }}>
              <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.mut }}>App (ESTIMATED)</Text>
              <Text style={{ fontFamily: fonts.displayBold, fontSize: 19, color: colors.ink }}>{km(view.distanceMeters)} km</Text>
              <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.mut }}>{view.durationSeconds !== undefined ? clock(view.durationSeconds) : '—'} · {paceText(view.averagePaceSecondsPerKm)}</Text>
            </Card>
            <Text style={{ fontFamily: fonts.body, fontSize: 16, color: colors.mut }}>→</Text>
            <Card style={{ flex: 1, padding: 12, gap: 2 }}>
              <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.mut }} numberOfLines={1}>{activitySourceLabel(picked.payload.source, picked.payload.device)}</Text>
              <Text style={{ fontFamily: fonts.displayBold, fontSize: 19, color: colors.ink }}>{km(picked.overview.distanceMeters)} km</Text>
              <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.mut }}>{clock(picked.overview.durationSeconds)} · {paceText(picked.overview.averagePaceSecondsPerKm)}</Text>
            </Card>
          </View>
        ) : null}
        {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
        {picked.kind === 'ready' ? <Button title="Thay số liệu" busy={busy} onPress={() => void replace()} /> : null}
        <Button title={picked.kind === 'idle' ? 'Chọn file' : 'Chọn file khác'} tone={picked.kind === 'ready' ? 'soft' : 'ink'} disabled={busy || picked.kind === 'reading'} onPress={() => void pick()} />
      </Sheet>
    </>
  );
}
