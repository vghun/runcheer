import { CHECKPOINT_TYPE_LABELS, DEFAULT_RACE_START_CONFIG } from '@runcheer/geo-core';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { ApiError, updateRace, type RaceDetail } from '../api';
import { Brand } from '../brand';
import { ElevationBars } from '../elevation-profile';
import { PickedSummary, pickGpx, type Picked } from '../gpx-pick';
import { formatDay, formatTime, pickFromMs, startAt, startProblem, type StartPick } from '../race-time';
import { analyzeRaceRoute, loadRaces, raceDetail } from '../races';
import { Route3DView } from '../route-3d-view';
import { StartTimePicker } from '../start-picker';
import { runStore } from '../storage';
import { colors, fonts, s } from '../theme';

const km = (m: number) => `${(m / 1000).toFixed(2).replace('.', ',')}`;
const clock = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
const STATUS: Record<RaceDetail['status'], string> = { DRAFT: 'Chưa chia sẻ', SHARED: 'Đã chia sẻ', LIVE: 'Đang chạy', FINISHED: 'Đã chạy' };
/** Height of the elevation panel over the map, so the 3D page frames the route above it. */
const PROFILE_INSET = 110;

function Figure({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={{ color: colors.nightMuted, fontFamily: fonts.bold, fontSize: 10, letterSpacing: 1.4 }}>{label}</Text>
      <Text style={{ color: colors.onInk, fontFamily: fonts.display, fontSize: 32, lineHeight: 38 }}>
        {value}
        <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.nightMuted }}> {unit}</Text>
      </Text>
    </View>
  );
}

function Fact({ children }: { children: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: colors.border }}>
      <View style={{ width: 8, height: 2, backgroundColor: colors.accent, marginTop: 10 }} />
      <Text style={[s.p, { flex: 1, marginTop: 0, fontSize: 14 }]}>{children}</Text>
    </View>
  );
}

function Toggle({ text, onPress }: { text: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1.5, borderColor: colors.text, backgroundColor: '#fff' }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 10, letterSpacing: 1.2, color: colors.text }}>{text}</Text>
    </Pressable>
  );
}

/**
 * A race before race day: 3D route with the elevation profile on the map, what is set (start time, when "Sẵn sàng"
 * opens, figures from the GPX: ROUTE), checkpoints, and changes (name, start time, GPX) until it starts.
 */
export function RaceDetailScreen({ raceId, onBack, onSignedOut }: { raceId: string; onBack: () => void; onSignedOut?: () => void }) {
  const [race, setRace] = useState<RaceDetail | null>();
  const [armedHere, setArmedHere] = useState(false);
  const [profileOpen, setProfileOpen] = useState(true);
  const [editing, setEditing] = useState<'none' | 'time' | 'gpx' | 'name'>('none');
  const [start, setStart] = useState<StartPick>();
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<Picked>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState<string>();

  useEffect(() => {
    void raceDetail(raceId).then((r) => setRace(r ?? null));
    void Promise.all([runStore.loadInfo(), runStore.loadState()]).then(([info, state]) => setArmedHere(info?.race?.id === raceId && state?.phase === 'ARMED'));
  }, [raceId]);

  const route = useMemo(() => (race ? analyzeRaceRoute(race) : undefined), [race]);
  const now = Date.now();

  async function save(body: Parameters<typeof updateRace>[1], done: string) {
    setBusy(true);
    setError(undefined);
    setSaved(undefined);
    try {
      const r = await updateRace(raceId, body);
      setRace(r.race);
      // Refresh the copy on the phone (used by "Sẵn sàng" offline) and the reminder before the start.
      await loadRaces().catch(() => undefined);
      setEditing('none');
      setPicked({ kind: 'idle' });
      setSaved(done);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onSignedOut?.();
      setError(e instanceof Error ? e.message : 'Không lưu được. Cần mạng để sửa race.');
    } finally {
      setBusy(false);
    }
  }

  async function chooseGpx() {
    setError(undefined);
    try {
      const next = await pickGpx();
      if (next) setPicked(next);
    } catch {
      setError('Không đọc được file này.');
    }
  }

  const editable = race?.status === 'DRAFT' || race?.status === 'SHARED';
  const cfg = DEFAULT_RACE_START_CONFIG;
  const elevation = route?.stats.elevation;
  const hasProfile = elevation !== undefined && elevation.status !== 'UNAVAILABLE';
  const problem = start ? startProblem(start, now) : undefined;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={s.screen} keyboardShouldPersistTaps="handled">
        <Pressable onPress={onBack} hitSlop={8}>
          <Text style={[s.link, { marginBottom: 16 }]}>← Quay lại</Text>
        </Pressable>
        <Brand />
        {race === undefined ? <ActivityIndicator color={colors.accent} style={{ marginTop: 40 }} /> : null}
        {race === null ? <Text style={s.err}>Chưa có bản race này trên máy. Cần mạng một lần để tải về.</Text> : null}
        {race && route ? (
          <>
            <Text style={s.eyebrow}>RACE · {STATUS[race.status].toUpperCase()}</Text>
            <Text style={s.h1}>{race.name}</Text>
            <Text style={s.p}>Xuất phát {formatTime(pickFromMs(race.scheduledStartAt))} · {formatDay(pickFromMs(race.scheduledStartAt).day, now)}</Text>

            <Route3DView
              points={route.analyzed.points}
              checkpoints={race.checkpoints}
              height={480}
              bottomInset={hasProfile ? PROFILE_INSET : 0}
              overlay={
                hasProfile && elevation ? (
                  profileOpen ? (
                    <ElevationBars compact profile={elevation.profile} total={route.stats.totalDistanceMeters} right={<Toggle text="ẨN" onPress={() => setProfileOpen(false)} />} />
                  ) : (
                    <View style={{ alignItems: 'flex-start' }}>
                      <Toggle text="HIỆN ĐỘ CAO" onPress={() => setProfileOpen(true)} />
                    </View>
                  )
                ) : undefined
              }
            />

            <View style={[s.card, s.band, { flexDirection: 'row' }]}>
              <Figure label="CỰ LY" value={km(route.stats.totalDistanceMeters)} unit="km" />
              {elevation?.status === 'AVAILABLE' ? (
                <>
                  <Figure label="D+" value={String(Math.round(elevation.gainMeters))} unit="m" />
                  <Figure label="D-" value={String(Math.round(elevation.lossMeters))} unit="m" />
                </>
              ) : null}
            </View>
            <Text style={[s.p, { fontSize: 12, marginTop: 6 }]}>
              Số liệu tính từ file GPX (ROUTE).
              {elevation?.status === 'UNRELIABLE' ? ' Độ cao trong file không đáng tin, không hiển thị D+/D-.' : ''}
              {elevation?.status === 'UNAVAILABLE' ? ' Không có dữ liệu độ cao.' : ''} Địa hình 3D chỉ để minh hoạ.
            </Text>

            <Text style={[s.label, { marginTop: 24 }]}>Đã đặt trước race</Text>
            <Fact>Xuất phát dự kiến {clock(race.scheduledStartAt)}, {formatDay(pickFromMs(race.scheduledStartAt).day, now)}.</Fact>
            {editable ? (
              <>
                <Fact>Nút "Sẵn sàng" mở từ {clock(race.scheduledStartAt - cfg.armWindowBeforeMs)} ({cfg.armWindowBeforeMs / 3_600_000} giờ trước giờ xuất phát).</Fact>
                <Fact>Tự bắt đầu sớm nhất {clock(race.scheduledStartAt - cfg.earlyStartToleranceMs)}: đứng ở vạch (≤ {cfg.startZoneMeters} m quanh điểm đầu tuyến) rồi chạy {cfg.departureMeters} m dọc tuyến.</Fact>
              </>
            ) : null}
            {race.startedAt !== undefined ? <Fact>Bắt đầu thật lúc {clock(race.startedAt)} {race.startedBy === 'AUTO_GPS' ? '(tự động theo GPS)' : '(bấm tay)'}.</Fact> : null}
            <Fact>{race.checkpoints.length} checkpoint · cổ động viên: {race.status === 'DRAFT' ? 'chưa có liên kết (tạo ở mục Chia sẻ hoặc trên web)' : 'đã có liên kết'}.</Fact>

            <Text style={[s.label, { marginTop: 24 }]}>Checkpoint ({race.checkpoints.length})</Text>
            {race.checkpoints.length === 0 ? <Text style={s.p}>Tuyến này chưa có checkpoint.</Text> : null}
            {race.checkpoints.map((c) => (
              <View key={c.id} style={{ flexDirection: 'row', alignItems: 'baseline', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <Text style={{ width: 70, fontFamily: fonts.display, fontSize: 20, color: colors.text }}>{km(c.distanceMeters)}</Text>
                <Text style={{ flex: 1, fontFamily: fonts.semi, fontSize: 15, color: colors.text }}>
                  {c.name}
                  <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.muted }}>  {CHECKPOINT_TYPE_LABELS[c.type]}</Text>
                </Text>
              </View>
            ))}

            <Text style={[s.label, { marginTop: 28 }]}>Điều chỉnh</Text>
            {!editable ? (
              <Text style={s.p}>Race đã bắt đầu nên không đổi được giờ hay tuyến nữa.</Text>
            ) : (
              <>
                {armedHere ? <Text style={s.warn}>Máy này đang "Sẵn sàng" cho race này. Sửa xong hãy huỷ chờ rồi bấm "Sẵn sàng" lại để dùng giờ và tuyến mới.</Text> : null}
                {editing === 'none' ? (
                  <View style={{ gap: 10 }}>
                    <Pressable style={[s.btn, s.btnGhost]} onPress={() => { setStart(pickFromMs(race.scheduledStartAt)); setEditing('time'); setSaved(undefined); }}>
                      <Text style={s.btnGhostText}>Đổi giờ xuất phát</Text>
                    </Pressable>
                    <Pressable style={[s.btn, s.btnGhost]} onPress={() => { setPicked({ kind: 'idle' }); setEditing('gpx'); setSaved(undefined); void chooseGpx(); }}>
                      <Text style={s.btnGhostText}>Đổi file GPX</Text>
                    </Pressable>
                    <Pressable style={[s.btn, s.btnGhost]} onPress={() => { setName(race.name); setEditing('name'); setSaved(undefined); }}>
                      <Text style={s.btnGhostText}>Đổi tên race</Text>
                    </Pressable>
                  </View>
                ) : null}

                {editing === 'time' && start ? (
                  <>
                    <StartTimePicker value={start} onChange={setStart} now={now} />
                    {problem ? <Text style={s.err}>{problem}</Text> : null}
                    <Pressable style={[s.btn, s.btnRed, (busy || problem !== undefined) && { opacity: 0.4 }]} disabled={busy || problem !== undefined} onPress={() => void save({ scheduledStartAt: startAt(start) }, `Đã đổi giờ xuất phát sang ${formatTime(start)}.`)}>
                      {busy ? <ActivityIndicator color={colors.onInk} /> : <Text style={s.btnText}>Lưu giờ {formatTime(start)}</Text>}
                    </Pressable>
                  </>
                ) : null}

                {editing === 'gpx' ? (
                  <>
                    <Pressable style={[s.btn, s.btnGhost]} onPress={() => void chooseGpx()}>
                      <Text style={s.btnGhostText}>{picked.kind === 'idle' ? 'Chọn file GPX' : 'Chọn file khác'}</Text>
                    </Pressable>
                    <PickedSummary picked={picked} />
                    {picked.kind === 'ready' ? (
                      <>
                        <Text style={[s.p, { fontSize: 13 }]}>Tuyến cũ {km(route.stats.totalDistanceMeters)} km. Checkpoint của race sẽ thay bằng checkpoint trong file mới.</Text>
                        <Pressable style={[s.btn, s.btnRed, busy && { opacity: 0.4 }]} disabled={busy} onPress={() => void save({ ...picked.payload }, 'Đã đổi tuyến.')}>
                          {busy ? <ActivityIndicator color={colors.onInk} /> : <Text style={s.btnText}>Dùng tuyến này</Text>}
                        </Pressable>
                      </>
                    ) : null}
                  </>
                ) : null}

                {editing === 'name' ? (
                  <>
                    <TextInput style={s.input} value={name} onChangeText={setName} maxLength={200} placeholder="Tên race" placeholderTextColor={colors.muted} />
                    <Pressable style={[s.btn, s.btnRed, (busy || !name.trim()) && { opacity: 0.4 }]} disabled={busy || !name.trim()} onPress={() => void save({ name: name.trim() }, 'Đã đổi tên race.')}>
                      {busy ? <ActivityIndicator color={colors.onInk} /> : <Text style={s.btnText}>Lưu tên</Text>}
                    </Pressable>
                  </>
                ) : null}

                {editing !== 'none' ? (
                  <Pressable onPress={() => { setEditing('none'); setError(undefined); }} hitSlop={8} style={{ marginTop: 12, alignSelf: 'center' }}>
                    <Text style={s.link}>Huỷ</Text>
                  </Pressable>
                ) : null}
              </>
            )}
            {saved ? <Text style={[s.p, { color: colors.text, fontFamily: fonts.semi }]}>{saved}</Text> : null}
            {error ? <Text style={s.err}>{error}</Text> : null}
            <View style={{ height: 48 }} />
          </>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
