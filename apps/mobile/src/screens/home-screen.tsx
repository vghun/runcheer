import { createTracker, DEFAULT_RACE_START_CONFIG } from '@runcheer/geo-core';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { ApiError, startSession, type RaceSummary } from '../api';
import { initialRunState, type RunInfo } from '../engine/types';
import { askLocationPermissions, startTracking } from '../location';
import { askNotificationPermission, cancelReadyReminder } from '../notifications';
import { PickedSummary, pickGpx, type Picked } from '../gpx-pick';
import { armRace, canPressReady, loadRaces, raceDetail, readyOpensAt } from '../races';
import { clearAuth, readServerUrl, readToken, saveNewRun } from '../storage';
import { Brand } from '../brand';
import { PHOTOS, PhotoBanner } from '../photos';
import { colors, fonts, s } from '../theme';

const when = (ms: number) => new Date(ms).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

/**
 * FR-063: races planned on the web or here. On race day, at the start line, "Sẵn sàng" turns GPS on and waits:
 * the race starts on its own when the Runner leaves the line after the scheduled time (or by hand on the run screen).
 */
function Races({ onArmed, onCreate, onOpen, onSignedOut }: { onArmed: () => void; onCreate: () => void; onOpen: (raceId: string) => void; onSignedOut: () => void }) {
  const [races, setRaces] = useState<RaceSummary[]>();
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    try {
      const r = await loadRaces();
      // Upcoming only, soonest first. A race whose start passed long ago without starting is no longer offered.
      const now = Date.now();
      setRaces(
        r.races
          .filter((x) => (x.status === 'DRAFT' || x.status === 'SHARED') && now <= x.scheduledStartAt + DEFAULT_RACE_START_CONFIG.autoStartGiveUpMs)
          .sort((a, b) => a.scheduledStartAt - b.scheduledStartAt),
      );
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
      <Pressable style={s.btn} onPress={onCreate}>
        <Text style={s.btnText}>+ Tạo race</Text>
      </Pressable>
      {races === undefined && !error ? <ActivityIndicator color={colors.accent} /> : null}
      {races?.length === 0 ? <Text style={s.p}>Chưa có race nào. Bấm "Tạo race" để chọn file GPX và giờ xuất phát.</Text> : null}
      {offline ? <Text style={s.warn}>Không có mạng: đang dùng bản đã lưu trên máy.</Text> : null}
      {races?.map((r) => (
        <View key={r.id} style={s.card}>
          <Pressable onPress={() => onOpen(r.id)} accessibilityRole="button" accessibilityHint="Xem tuyến 3D">
            <Text style={{ color: colors.text, fontFamily: fonts.display, fontSize: 24, lineHeight: 28, textTransform: 'uppercase' }}>{r.name}</Text>
            <Text style={{ color: colors.muted, fontFamily: fonts.body, marginTop: 2 }}>Xuất phát {when(r.scheduledStartAt)}</Text>
          </Pressable>
          <Pressable style={[s.btn, s.btnGhost]} onPress={() => onOpen(r.id)}>
            <Text style={s.btnGhostText}>Xem tuyến 3D</Text>
          </Pressable>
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

export function HomeScreen({ displayName, onStarted, onCreateRace, onOpenRace, onShare, onSignedOut }: { displayName: string; onStarted: () => void; onCreateRace: () => void; onOpenRace: (raceId: string) => void; onShare: () => void; onSignedOut: () => void }) {
  const [picked, setPicked] = useState<Picked>({ kind: 'idle' });
  const [raceName, setRaceName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function pick() {
    setError(undefined);
    try {
      const next = await pickGpx();
      if (!next) return;
      if (next.kind === 'ready') setRaceName((cur) => cur || (next.route.name ?? ''));
      setPicked(next);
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
      <Races onArmed={onStarted} onCreate={onCreateRace} onOpen={onOpenRace} onSignedOut={onSignedOut} />
      <View style={s.rule} />
      <Text style={[s.label, { marginTop: 22 }]}>CHẠY TỰ DO (KHÔNG CÓ RACE)</Text>
      <Text style={s.p}>Chọn file GPX của tuyến rồi bắt đầu ngay.</Text>
      <Pressable style={[s.btn, s.btnGhost]} onPress={() => void pick()}>
        <Text style={s.btnGhostText}>{picked.kind === 'idle' ? 'Chọn file GPX' : 'Chọn file khác'}</Text>
      </Pressable>
      <PickedSummary picked={picked} />
      {picked.kind === 'ready' ? (
        <>
          <Text style={s.label}>Tên cuộc chạy</Text>
          <TextInput style={s.input} value={raceName} onChangeText={setRaceName} />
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
