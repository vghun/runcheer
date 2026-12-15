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
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { ApiError, avatarDataUrl, getMe, replaceWithFile, updateRace, type RunnerSignature, type Stroke } from './api';
import { AWARD_ACCENTS, AWARD_PAPERS, parseAwardStyle, rememberSpots, spotsInOrder, type SavedAwardStyle } from './award-style';
import { bytesToBase64 } from './base64';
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
  /** The account's avatar as a data: URL. */
  avatar?: string;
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

const STYLE_PREFIX = 'runcheer.awardStyle.';
const PHOTO_MAX_SIDE = 1920;

async function loadStyle(raceId: string): Promise<SavedAwardStyle> {
  return parseAwardStyle(await AsyncStorage.getItem(STYLE_PREFIX + raceId).catch(() => null));
}
const keepStyle = (raceId: string, style: SavedAwardStyle) => AsyncStorage.setItem(STYLE_PREFIX + raceId, JSON.stringify(style)).catch(() => undefined);

async function photoDataUrl(name: string | undefined): Promise<string | undefined> {
  if (!name) return undefined;
  try {
    const file = new File(Paths.document, name);
    if (!file.exists) return undefined;
    return `data:image/jpeg;base64,${bytesToBase64(new Uint8Array(await file.arrayBuffer()))}`;
  } catch {
    return undefined;
  }
}

/** The background photo: shrunk on the phone (longest side 1920 px, JPEG) and kept in the app's documents only. */
async function keepPhoto(raceId: string, uri: string, width: number, height: number): Promise<{ name: string; dataUrl: string }> {
  const ctx = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > PHOTO_MAX_SIDE) ctx.resize(width >= height ? { width: PHOTO_MAX_SIDE } : { height: PHOTO_MAX_SIDE });
  const out = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.8, base64: true });
  if (!out.base64) throw new Error('Không xử lý được ảnh này.');
  const name = `award-bg-${raceId.replace(/[^A-Za-z0-9-]/g, '')}-${Date.now()}.jpg`;
  const file = new File(Paths.document, name);
  file.create();
  file.write(out.base64, { encoding: 'base64' });
  return { name, dataUrl: `data:image/jpeg;base64,${out.base64}` };
}

function dropPhoto(name: string | undefined) {
  if (!name) return;
  try {
    const file = new File(Paths.document, name);
    if (file.exists) file.delete();
  } catch {
    /* already gone */
  }
}

/** What the drawing page gets for the look. */
const styleMessage = (style: SavedAwardStyle, photo: string | undefined, signatures: Stroke[][]) => ({
  paper: style.paper,
  accent: style.accent,
  ...(photo ? { photo } : {}),
  spots: spotsInOrder(signatures, style.spots),
});

function Swatch({ color, label, on, onPress }: { color: string; label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      accessibilityLabel={label}
      hitSlop={6}
      style={{ width: 34, height: 34, borderRadius: 17, borderWidth: on ? 2 : 1, borderColor: on ? colors.ink : colors.line, alignItems: 'center', justifyContent: 'center' }}
    >
      <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: color, borderWidth: 1, borderColor: 'rgba(17,20,24,0.15)' }} />
    </Pressable>
  );
}

/**
 * The finisher certificate: drawn by the web page /embed/award in a WebView (same drawing as everywhere), from the
 * figures the phone worked out. The Runner picks the colours and a photo behind it, and drags the signatures on the
 * drawing; all of it stays on this phone. "Chữ ký" hides and orders the handwritten wishes (on the server); the
 * certificate is redrawn at once. "Lưu / chia sẻ ảnh" gets the PNG back and opens the share sheet.
 */
export function AwardModal({ input, raceId, open, onClose, onSignedOut }: { input: AwardInput; raceId: string; open: boolean; onClose: (changed: boolean) => void; onSignedOut?: () => void }) {
  const web = useRef<ComponentRef<typeof WebView>>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [signing, setSigning] = useState(false);
  const [current, setCurrent] = useState(input);
  const [style, setStyle] = useState<SavedAwardStyle>();
  const [photo, setPhoto] = useState<string>();
  const [photoBusy, setPhotoBusy] = useState(false);
  const changed = useRef(false);
  const ready = useRef(false);
  useEffect(() => setCurrent(input), [input]);

  // The look kept on the phone, read before the page opens so the first drawing already has it.
  useEffect(() => {
    if (!open) return;
    let live = true;
    void loadStyle(raceId).then(async (saved) => {
      const url = await photoDataUrl(saved.photo);
      if (!live) return;
      setPhoto(url);
      setStyle(url || !saved.photo ? saved : { ...saved, photo: undefined });
    });
    return () => {
      live = false;
      ready.current = false;
      setStyle(undefined);
      setState('loading');
    };
  }, [open, raceId]);

  // Fixed once the page is up: later changes go by message.
  const inject = useMemo(
    () => (style ? `window.__RUNCHEER_AWARD__ = ${JSON.stringify(current)}; window.__RUNCHEER_AWARD_STYLE__ = ${JSON.stringify(styleMessage(style, photo, current.signatures))}; true;` : ''),
    [style === undefined, attempt],
  );

  const send = (msg: Record<string, unknown>) => {
    if (ready.current) web.current?.postMessage(JSON.stringify(msg));
  };

  const restyle = (next: SavedAwardStyle, nextPhoto = photo) => {
    setStyle(next);
    void keepStyle(raceId, next);
    send({ style: styleMessage(next, nextPhoto, current.signatures) });
  };

  const redraw = (list: RunnerSignature[]) => {
    const signatures = list.filter((x) => !x.hidden).map((x) => x.strokes);
    // The list also arrives when the sheet opens: redraw only when it differs.
    if (JSON.stringify(signatures) === JSON.stringify(current.signatures)) return;
    const next = { ...current, signatures };
    setCurrent(next);
    changed.current = true;
    send({ award: next, ...(style ? { style: styleMessage(style, photo, signatures) } : {}) });
  };

  async function pickPhoto() {
    if (!style) return;
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    const asset = picked.canceled ? undefined : picked.assets[0];
    if (!asset) return;
    setPhotoBusy(true);
    try {
      const kept = await keepPhoto(raceId, asset.uri, asset.width, asset.height);
      dropPhoto(style.photo);
      setPhoto(kept.dataUrl);
      restyle({ ...style, photo: kept.name }, kept.dataUrl);
    } catch (e) {
      Alert.alert('Không dùng được ảnh này', e instanceof Error ? e.message : 'Thử ảnh khác.');
    } finally {
      setPhotoBusy(false);
    }
  }

  function removePhoto() {
    if (!style) return;
    dropPhoto(style.photo);
    setPhoto(undefined);
    const { photo: _gone, ...rest } = style;
    restyle(rest, undefined);
  }

  const close = () => {
    onClose(changed.current);
    changed.current = false;
  };

  const moved = style ? spotsInOrder(current.signatures, style.spots).some(Boolean) : false;
  const label = { fontFamily: fonts.medium, fontSize: 11, letterSpacing: 1.2, color: colors.mut } as const;

  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={{ paddingTop: 56, paddingHorizontal: 18, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <BackButton onPress={close} />
          <Text style={{ flex: 1, fontFamily: fonts.displayBold, fontSize: 22, lineHeight: 28, color: colors.ink }} accessibilityRole="header">Finisher Certificate</Text>
          <Button title={`Chữ ký · ${current.signatures.length}`} tone="soft" height={42} onPress={() => setSigning(true)} />
        </View>
        {state === 'error' ? (
          <View style={{ padding: 18, gap: 12 }}>
            <Text style={s.p}>Không mở được trang vẽ bằng khen. Bằng khen được vẽ trên trang web RunCheer nên cần mạng; kiểm tra kết nối rồi thử lại.</Text>
            <Button title="Thử lại" onPress={() => { setState('loading'); setAttempt((n) => n + 1); }} />
          </View>
        ) : (
          <View style={{ flex: 1 }}>
            {style ? (
              <WebView
                ref={web}
                key={attempt}
                source={{ uri: `${WEB_URL}/embed/award` }}
                injectedJavaScriptBeforeContentLoaded={inject}
                style={{ flex: 1, backgroundColor: colors.bg }}
                onMessage={(e) => {
                  try {
                    const msg = JSON.parse(e.nativeEvent.data) as { type?: string; name?: string; base64?: string; spots?: unknown[] };
                    if (msg.type === 'ready') {
                      ready.current = true;
                      setState('ready');
                      // Anything changed before the page was ready.
                      send({ award: current, style: styleMessage(style, photo, current.signatures) });
                    }
                    if (msg.type === 'spots' && Array.isArray(msg.spots)) {
                      setStyle((old) => {
                        if (!old) return old;
                        const next = { ...old, spots: rememberSpots(current.signatures, msg.spots!, old.spots) };
                        void keepStyle(raceId, next);
                        return next;
                      });
                    }
                    if (msg.type === 'png' && msg.base64) void sharePngFile(msg.name ?? 'runcheer-finisher.png', msg.base64);
                  } catch {
                    /* not ours */
                  }
                }}
                onError={() => setState('error')}
                onHttpError={() => setState('error')}
              />
            ) : null}
            {state === 'loading' ? (
              <View pointerEvents="none" style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                <ActivityIndicator color={colors.ink} />
                <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.mut }}>Đang vẽ bằng khen…</Text>
              </View>
            ) : null}
          </View>
        )}
        {style && state !== 'error' ? (
          <View style={{ paddingHorizontal: 18, paddingTop: 12, paddingBottom: 34, gap: 12, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.sf }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={[label, { width: 72 }]}>MÀU GIẤY</Text>
              {AWARD_PAPERS.map((p) => (
                <Swatch key={p.color} color={p.color} label={`Giấy ${p.label}`} on={style.paper === p.color} onPress={() => restyle({ ...style, paper: p.color })} />
              ))}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={[label, { width: 72 }]}>MÀU NHẤN</Text>
              {AWARD_ACCENTS.map((p) => (
                <Swatch key={p.color} color={p.color} label={`Màu nhấn ${p.label}`} on={style.accent === p.color} onPress={() => restyle({ ...style, accent: p.color })} />
              ))}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Button title={photo ? 'Đổi ảnh nền' : 'Chọn ảnh nền'} tone="soft" height={40} busy={photoBusy} onPress={() => void pickPhoto()} />
              {photo ? <Button title="Bỏ ảnh nền" tone="soft" height={40} onPress={removePhoto} /> : null}
              {moved ? <Button title="Xếp lại chữ ký" tone="soft" height={40} onPress={() => restyle({ ...style, spots: {} })} /> : null}
            </View>
            <Text style={{ fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.mut }}>Màu, ảnh nền và vị trí chữ ký chỉ lưu trên máy này, không gửi lên máy chủ.</Text>
          </View>
        ) : null}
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
  const [avatar, setAvatar] = useState<string>();

  useEffect(() => {
    if (!award?.eligible) return;
    let live = true;
    getMe()
      .then(async (r) => {
        const url = r.profile.hasAvatar ? await avatarDataUrl() : undefined;
        if (!live) return;
        setAvatar(url);
        setRunnerName(r.profile.displayName);
      })
      .catch(() => live && setRunnerName(''));
    return () => {
      live = false;
    };
  }, [award?.eligible]);

  const input = useMemo(() => {
    const base = runnerName !== undefined ? awardInputOf(row, all, runnerName) : undefined;
    return base && avatar ? { ...base, avatar } : base;
  }, [row, all, runnerName, avatar]);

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
        <Text style={{ fontFamily: fonts.medium, fontSize: 11, letterSpacing: 1.6, color: colors.ac }}>FINISHER CERTIFICATE</Text>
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
