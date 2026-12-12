import { prepareSessionRoute, createTracker, type PreparedRoute } from '@runcheer/geo-core';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { ApiError, startSession, type RaceSummary } from '../api';
import { initialRunState, type RunInfo } from '../engine/types';
import { askLocationPermissions, startTracking } from '../location';
import { askNotificationPermission, cancelReadyReminder } from '../notifications';
import { armRace, canPressReady, loadRaces, newRunId, raceDetail, readyOpensAt } from '../races';
import { clearAuth, readServerUrl, readToken, saveNewRun } from '../storage';
import { Brand } from '../brand';
import { PHOTOS, PhotoBanner } from '../photos';
import { colors, fonts, s } from '../theme';

type Ready = Extract<PreparedRoute, { status: 'READY' }>;
type Picked = { kind: 'idle' } | { kind: 'rejected'; fileName: string; errors: string[] } | ({ kind: 'ready'; fileName: string } & Ready);

const newId = newRunId;
const km = (m: number) => `${(m / 1000).toFixed(2).replace('.', ',')} km`;
const when = (ms: number) => new Date(ms).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

/**
 * FR-063: races planned on the web or here. On race day, at the start line, "Sẵn sàng" turns GPS on and waits:
 * the race starts on its own when the Runner leaves the line after the scheduled time (or by hand on the run screen).
 */
function Races({ onArmed, onSignedOut }: { onArmed: () => void; onSignedOut: () => void }) {
  const [races, setRaces] = useState<RaceSummary[]>();
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    try {
      const r = await loadRaces();
      setRaces(r.races.filter((x) => x.status === 'DRAFT' || x.status === 'SHARED'));
      setOffline(r.offline);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onSignedOut();
      setError(e instanceof Error ? e.message : 'Không tải được danh sách race.');
    }
  }, [onSignedOut]);

  useEffect(() => {
    void load();
  }, [load]);

  async function ready(race: RaceSummary) {
    if (!canPressReady(race)) {
      return Alert.alert('Chưa tới lúc', `Nút "Sẵn sàng" mở từ ${when(readyOpensAt(race))} (2 giờ trước giờ xuất phát).`);
    }
    setBusy(race.id);
    setError(undefined);
    try {
      const perm = await askLocationPermissions();
      if (!perm.ok) return setError(perm.message);
      if (perm.message) Alert.alert('Quyền vị trí', `${perm.message} Race chỉ tự bắt đầu được khi app ghi vị trí ở nền.`);
      await askNotificationPermission().catch(() => false);
      const detail = await raceDetail(race.id);
      if (!detail) return setError('Chưa có bản race trên máy. Cần mạng một lần để tải về.');
      await armRace(detail);
      await startTracking();
      await cancelReadyReminder(race.id);
      onArmed();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không bật được "Sẵn sàng".');
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 22 }}>
        <Text style={s.label}>RACE SẮP TỚI</Text>
        <Pressable
          hitSlop={10}
          disabled={busy !== undefined}
          onPress={() => {
            setError(undefined);
            setRaces(undefined);
            void load();
          }}
        >
          <Text style={{ color: colors.accent, fontFamily: fonts.semi }}>Tải lại</Text>
        </Pressable>
      </View>
      {races === undefined && !error ? <ActivityIndicator color={colors.accent} /> : null}
      {races?.length === 0 ? <Text style={s.p}>Chưa có race nào. Tạo race trên web (mục Race) từ file GPX và giờ xuất phát.</Text> : null}
      {offline ? <Text style={s.warn}>Không có mạng: đang dùng bản đã lưu trên máy.</Text> : null}
      {races?.map((r) => (
        <View key={r.id} style={s.card}>
          <Text style={{ color: colors.text, fontFamily: fonts.display, fontSize: 24, lineHeight: 28, textTransform: 'uppercase' }}>{r.name}</Text>
          <Text style={{ color: colors.muted, fontFamily: fonts.body, marginTop: 2 }}>Xuất phát {when(r.scheduledStartAt)}</Text>
          <Pressable style={[s.btn, busy === r.id && { opacity: 0.6 }, !canPressReady(r) && s.btnGhost]} disabled={busy !== undefined} onPress={() => void ready(r)}>
            {busy === r.id ? (
              <ActivityIndicator color={colors.onInk} />
            ) : (
              <Text style={canPressReady(r) ? s.btnText : s.btnGhostText}>{canPressReady(r) ? 'Sẵn sàng' : `Sẵn sàng (mở từ ${when(readyOpensAt(r))})`}</Text>
            )}
          </Pressable>
        </View>
      ))}
      {error ? <Text style={s.err}>{error}</Text> : null}
    </>
  );
}

export function HomeScreen({ displayName, onStarted, onShare, onSignedOut }: { displayName: string; onStarted: () => void; onShare: () => void; onSignedOut: () => void }) {
  const [picked, setPicked] = useState<Picked>({ kind: 'idle' });
  const [raceName, setRaceName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function pick() {
    setError(undefined);
    const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: '*/*' });
    const asset = res.assets?.[0];
    if (res.canceled || !asset) return;
    try {
      const bytes = new Uint8Array(await new File(asset.uri).arrayBuffer());
      // No DEM adapter yet: a GPX without elevation stays "no elevation data", never filled in.
      const prepared = await prepareSessionRoute(bytes, { makeId: newId });
      if (prepared.status === 'REJECTED') return setPicked({ kind: 'rejected', fileName: asset.name, errors: prepared.errors.map((e) => e.message) });
      setRaceName((cur) => cur || (prepared.route.name ?? ''));
      setPicked({ kind: 'ready', fileName: asset.name, ...prepared });
    } catch {
      setError('Không đọc được file này.');
    }
  }

  async function start() {
    if (picked.kind !== 'ready') return;
    setBusy(true);
    setError(undefined);
    try {
      const perm = await askLocationPermissions();
      if (!perm.ok) return setError(perm.message);
      const serverUrl = await readServerUrl();
      const token = await readToken();
      if (!token) return onSignedOut();
      const { session } = await startSession(serverUrl, token, { ...(raceName.trim() ? { raceName: raceName.trim() } : {}), ...picked.payload });
      const info: RunInfo = {
        sessionId: session.id,
        serverUrl,
        ...(raceName.trim() ? { raceName: raceName.trim() } : {}),
        startedAt: Date.now(),
        route: {
          ...(picked.route.name ? { name: picked.route.name } : {}),
          points: picked.route.points.map((p) => ({ lat: p.lat, lon: p.lon, distanceMeters: p.distanceMeters, ...(p.ele !== undefined ? { ele: p.ele } : {}) })),
          totalDistanceMeters: picked.route.totalDistanceMeters,
        },
        checkpoints: picked.checkpoints,
      };
      await saveNewRun(info, initialRunState(createTracker()));
      await startTracking();
      onStarted();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await clearAuth();
        return onSignedOut();
      }
      setError(e instanceof Error ? e.message : 'Không bắt đầu được buổi chạy.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={s.screen} keyboardShouldPersistTaps="handled">
      <Brand />
      <PhotoBanner photo={PHOTOS.mountainRunner} caption="Ngày race" />
      <Text style={s.h1}>Xin chào,{'\n'}<Text style={{ color: colors.accent }}>{displayName}</Text></Text>
      <Text style={s.p}>Ngày race, mở app ở vạch xuất phát và bấm "Sẵn sàng" rồi cất điện thoại. Race tự bắt đầu khi bạn rời vạch sau giờ xuất phát.</Text>
      <Pressable style={[s.btn, s.btnGhost]} onPress={onShare}>
        <Text style={s.btnGhostText}>Chia sẻ cho người thân</Text>
      </Pressable>
      <Races onArmed={onStarted} onSignedOut={onSignedOut} />
      <View style={s.rule} />
      <Text style={[s.label, { marginTop: 22 }]}>CHẠY TỰ DO (KHÔNG CÓ RACE)</Text>
      <Text style={s.p}>Chọn file GPX của tuyến rồi bắt đầu ngay.</Text>
      <Pressable style={[s.btn, s.btnGhost]} onPress={() => void pick()}>
        <Text style={s.btnGhostText}>{picked.kind === 'idle' ? 'Chọn file GPX' : 'Chọn file khác'}</Text>
      </Pressable>
      {picked.kind === 'rejected' ? (
        <>
          <Text style={s.err}>File {picked.fileName} bị từ chối:</Text>
          {picked.errors.map((m, i) => <Text key={i} style={s.err}>• {m}</Text>)}
        </>
      ) : null}
      {picked.kind === 'ready' ? (
        <>
          <Text style={s.label}>Tên cuộc chạy</Text>
          <TextInput style={s.input} value={raceName} onChangeText={setRaceName} />
          <Text style={s.card}>
            <Text style={{ color: colors.text }}>{picked.fileName}{'\n'}</Text>
            <Text style={{ color: colors.muted }}>
              Cự ly {km(picked.route.totalDistanceMeters)} (từ file GPX){'\n'}
              {picked.stats.elevation.status === 'AVAILABLE' ? `D+ ${Math.round(picked.stats.elevation.gainMeters)} m · D- ${Math.round(picked.stats.elevation.lossMeters)} m` : picked.stats.elevation.status === 'UNRELIABLE' ? 'Độ cao không đáng tin, không hiển thị D+/D-' : 'Không có dữ liệu độ cao'}{'\n'}
              {picked.checkpoints.length} checkpoint
            </Text>
          </Text>
          {picked.notes.map((n, i) => <Text key={i} style={s.warn}>{n}</Text>)}
          <Pressable style={[s.btn, busy && { opacity: 0.6 }]} disabled={busy} onPress={() => void start()}>
            {busy ? <ActivityIndicator color={colors.onInk} /> : <Text style={s.btnText}>Bắt đầu chạy</Text>}
          </Pressable>
        </>
      ) : null}
      {error ? <Text style={s.err}>{error}</Text> : null}
      <View style={s.rule} />
      <Pressable style={[s.btn, s.btnGhost, { marginTop: 20, marginBottom: 48 }]} onPress={() => void clearAuth().then(onSignedOut)}>
        <Text style={s.btnGhostText}>Đăng xuất</Text>
      </Pressable>
    </ScrollView>
  );
}
