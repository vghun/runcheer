import { CHECKPOINT_TYPE_LABELS, DEFAULT_RACE_START_CONFIG } from '@runcheer/geo-core';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { ApiError, deleteRace, updateRace, type RaceDetail, type RaceKindInfo } from '../api';
import { cancelReadyReminder } from '../notifications';
import { ElevationBars } from '../elevation-profile';
import { PickedSummary, pickGpx, type Picked } from '../gpx-pick';
import { formatDay, formatTime, pickFromMs, startAt, startProblem, type StartPick } from '../race-time';
import { draftOf, emptyDraft, kindBody, kindLabel, type KindDraft } from '../race-kind';
import { KindChip, KindPrompt, RaceKindFields } from '../race-kind-fields';
import { analyzeRaceRoute, loadRaces, raceDetail } from '../races';
import { SignaturesPanel } from '../signatures-panel';
import { RaceMessages } from '../race-messages';
import { Route3DView } from '../route-3d-view';
import { StartTimePicker } from '../start-picker';
import { runStore } from '../storage';
import { colors, fonts, s } from '../theme';
import { BackButton, Button, Card, Chevron, DashedButton, Dot, Field, SectionTitle, ShareIcon, Sheet, SourceTag } from '../ui';

const km = (m: number) => `${(m / 1000).toFixed(2).replace('.', ',')}`;
const clock = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
const STATUS: Record<RaceDetail['status'], { text: string; dot: string }> = {
  DRAFT: { text: 'Chưa chia sẻ', dot: colors.mut },
  SHARED: { text: 'Đã chia sẻ', dot: colors.ok },
  LIVE: { text: 'Đang chạy', dot: colors.bad },
  FINISHED: { text: 'Đã chạy', dot: colors.ink },
};
/** Height of the elevation panel over the map, so the 3D page frames the route above it. */
const PROFILE_INSET = 110;
const MAP_HEIGHT = 440;
/** The back button row sits at top 58 (below the status bar) and is about 44 px tall: the map's own buttons go under it. */
const TOP_INSET = 110;

function Figure({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <View style={{ flex: 1, gap: 4 }}>
      <Text style={{ color: colors.blkmut, fontFamily: fonts.medium, fontSize: 11, letterSpacing: 1.1 }}>{label}</Text>
      <Text style={{ color: colors.onblk, fontFamily: fonts.display, fontSize: 30, lineHeight: 35, letterSpacing: -0.6 }}>
        {value}
        <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.blkmut, letterSpacing: 0 }}> {unit}</Text>
      </Text>
    </View>
  );
}

type Step = { at: string; title: string; sub: string; dot: string };

/** Race-day timeline: when "Sẵn sàng" opens, the earliest automatic start, the start. */
function Timeline({ steps }: { steps: Step[] }) {
  return (
    <View>
      {steps.map((t, i) => (
        <View key={t.title} style={{ flexDirection: 'row', gap: 10, minHeight: 56 }}>
          <Text style={{ width: 58, fontFamily: fonts.display, fontSize: 17, letterSpacing: -0.2, color: colors.ink, paddingTop: 1 }}>{t.at}</Text>
          <View style={{ width: 18, alignItems: 'center' }}>
            <View style={{ width: 13, height: 13, borderRadius: 7, marginTop: 4, backgroundColor: t.dot, borderWidth: 3, borderColor: colors.bg }} />
            {i < steps.length - 1 ? <View style={{ flex: 1, width: 1.5, backgroundColor: colors.line, marginTop: 3 }} /> : null}
          </View>
          <View style={{ flex: 1, gap: 2, paddingBottom: 14 }}>
            <Text style={{ fontFamily: fonts.semi, fontSize: 14.5, color: colors.ink }}>{t.title}</Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18, color: colors.mut }}>{t.sub}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

function Toggle({ text, onPress }: { text: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, backgroundColor: colors.sf2 }}>
      <Text style={{ fontFamily: fonts.semi, fontSize: 10.5, letterSpacing: 1, color: colors.ink }}>{text}</Text>
    </Pressable>
  );
}

/** One "Điều chỉnh" row: what can be changed, its current value, a chevron. */
function EditRow({ label, value, onPress, first }: { label: string; value: string; onPress: () => void; first?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 15, paddingHorizontal: 16, borderTopWidth: first ? 0 : 1, borderTopColor: colors.line, backgroundColor: pressed ? '#f6f6f3' : 'transparent' })}>
      <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 14.5, color: colors.ink }}>{label}</Text>
      <Text style={{ maxWidth: 150, fontFamily: fonts.body, fontSize: 13, color: colors.mut }} numberOfLines={1}>{value}</Text>
      <Chevron size={7} color={colors.mut} />
    </Pressable>
  );
}

/**
 * A race before race day: 3D route with the elevation profile on the map, what is set (start time, when "Sẵn sàng"
 * opens, figures from the GPX: ROUTE), checkpoints, and changes (name, start time, GPX) until it starts.
 */
export function RaceDetailScreen({ raceId, onBack, onShare, onSignedOut }: { raceId: string; onBack: () => void; onShare?: () => void; onSignedOut?: () => void }) {
  const [race, setRace] = useState<RaceDetail | null>();
  const [armedHere, setArmedHere] = useState(false);
  const [profileOpen, setProfileOpen] = useState(true);
  const [editing, setEditing] = useState<'none' | 'time' | 'gpx' | 'name' | 'kind'>('none');
  const [kind, setKind] = useState<KindDraft>(emptyDraft);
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

  /** Same as the web: the race goes with its run (positions, pace), its links and messages. Not while it is running. */
  function remove() {
    if (!race) return;
    if (race.status === 'LIVE') return Alert.alert('Race đang chạy', 'Kết thúc buổi chạy trước rồi mới xoá được race.');
    if (armedHere) return Alert.alert('Máy đang "Sẵn sàng" cho race này', 'Huỷ chờ ở trang chủ trước rồi mới xoá race.');
    const extra = race.status === 'FINISHED' ? ' Buổi chạy của race (vị trí, pace) cũng bị xoá.' : '';
    Alert.alert(`Xoá race "${race.name}"?`, `Liên kết và lời nhắn của race sẽ bị xoá.${extra} Không khôi phục được.`, [
      { text: 'Giữ lại', style: 'cancel' },
      {
        text: 'Xoá race',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          setError(undefined);
          try {
            await deleteRace(race.id);
            await cancelReadyReminder(race.id).catch(() => undefined);
            await loadRaces().catch(() => undefined);
            onBack();
          } catch (e) {
            if (e instanceof ApiError && e.status === 401) return onSignedOut?.();
            setError(e instanceof Error ? e.message : 'Không xoá được. Cần mạng để xoá race.');
            setBusy(false);
          }
        },
      },
    ]);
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

  function edit(what: 'time' | 'gpx' | 'name' | 'kind') {
    if (!race) return;
    setSaved(undefined);
    setError(undefined);
    if (what === 'time') setStart(pickFromMs(race.scheduledStartAt));
    if (what === 'gpx') setPicked({ kind: 'idle' });
    if (what === 'name') setName(race.name);
    if (what === 'kind') setKind(draftOf(race));
    setEditing(what);
  }

  function closeSheet() {
    setEditing('none');
    setError(undefined);
  }

  const editable = race?.status === 'DRAFT' || race?.status === 'SHARED';
  const cfg = DEFAULT_RACE_START_CONFIG;
  const elevation = route?.stats.elevation;
  const hasProfile = elevation !== undefined && elevation.status !== 'UNAVAILABLE';
  const problem = start ? startProblem(start, now) : undefined;

  const steps: Step[] = [];
  if (race) {
    const at = race.scheduledStartAt;
    if (editable) {
      steps.push({ at: clock(at - cfg.armWindowBeforeMs), title: 'Mở nút "Sẵn sàng"', sub: `${cfg.armWindowBeforeMs / 3_600_000} giờ trước giờ xuất phát. Bấm ở khu xuất phát rồi cất máy.`, dot: colors.mut });
      steps.push({ at: clock(at - cfg.earlyStartToleranceMs), title: 'Tự bắt đầu sớm nhất', sub: `Đứng ở vạch (≤ ${cfg.startZoneMeters} m quanh điểm đầu tuyến) rồi chạy ${cfg.departureMeters} m dọc tuyến.`, dot: colors.ink });
    }
    steps.push({ at: clock(at), title: 'Xuất phát dự kiến', sub: formatDay(pickFromMs(at).day, now), dot: colors.ac });
    if (race.startedAt !== undefined) steps.push({ at: clock(race.startedAt), title: 'Bắt đầu thật', sub: race.startedBy === 'AUTO_GPS' ? 'Tự động theo GPS.' : 'Bấm tay.', dot: colors.ok });
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 48 }}>
        <View style={{ height: MAP_HEIGHT, backgroundColor: colors.sf2 }}>
          {race && route ? (
            <Route3DView
              flush
              points={route.analyzed.points}
              checkpoints={race.checkpoints}
              height={MAP_HEIGHT}
              bottomInset={hasProfile ? PROFILE_INSET : 0}
              topInset={TOP_INSET}
              overlay={
                hasProfile && elevation ? (
                  profileOpen ? (
                    <ElevationBars compact profile={elevation.profile} total={route.stats.totalDistanceMeters} right={<Toggle text="ẨN" onPress={() => setProfileOpen(false)} />} />
                  ) : (
                    <View style={{ alignItems: 'flex-start' }}>
                      <Pressable onPress={() => setProfileOpen(true)} style={{ paddingHorizontal: 12, paddingVertical: 9, borderRadius: 14, backgroundColor: 'rgba(242,241,236,0.9)' }}>
                        <Text style={{ fontFamily: fonts.semi, fontSize: 10.5, letterSpacing: 1, color: colors.ink }}>HIỆN ĐỘ CAO</Text>
                      </Pressable>
                    </View>
                  )
                ) : undefined
              }
            />
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>{race === undefined ? <ActivityIndicator color={colors.ink} /> : null}</View>
          )}
          <View style={{ position: 'absolute', left: 16, right: 16, top: 58, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }} pointerEvents="box-none">
            <BackButton onPress={onBack} tone="glass" />
            {race ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 13, paddingVertical: 10, borderRadius: 20, backgroundColor: 'rgba(242,241,236,0.88)' }}>
                <Dot color={STATUS[race.status].dot} />
                <Text style={{ fontFamily: fonts.semi, fontSize: 12, color: colors.ink }}>{STATUS[race.status].text}</Text>
              </View>
            ) : null}
          </View>
        </View>

        <View style={{ paddingHorizontal: 18, paddingTop: 24, gap: 26 }}>
          {race === null ? <Text style={[s.err, { marginTop: 0 }]}>Chưa có bản race này trên máy. Cần mạng một lần để tải về.</Text> : null}
          {race && route ? (
            <>
              <View style={{ gap: 8 }}>
                <Text style={{ fontFamily: fonts.display, fontSize: 34, lineHeight: 40, letterSpacing: -0.75, color: colors.ink }} accessibilityRole="header">{race.name}</Text>
                <KindChip info={race} />
                <Text style={{ fontFamily: fonts.body, fontSize: 14.5, color: colors.mut }}>Xuất phát {formatTime(pickFromMs(race.scheduledStartAt))} · {formatDay(pickFromMs(race.scheduledStartAt).day, now)}</Text>
              </View>

              <View style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', borderRadius: 22, backgroundColor: colors.blk, paddingHorizontal: 18, paddingTop: 18, paddingBottom: 16 }}>
                  <Figure label="CỰ LY" value={km(route.stats.totalDistanceMeters)} unit="km" />
                  {elevation?.status === 'AVAILABLE' ? (
                    <>
                      <Figure label="D+" value={String(Math.round(elevation.gainMeters))} unit="m" />
                      <Figure label="D-" value={String(Math.round(elevation.lossMeters))} unit="m" />
                    </>
                  ) : null}
                </View>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start', paddingHorizontal: 4 }}>
                  <SourceTag label="ROUTE" />
                  <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 12, lineHeight: 18, color: colors.mut }}>
                    Số liệu tính từ file GPX.
                    {elevation?.status === 'UNRELIABLE' ? ' Độ cao trong file không đáng tin, không hiển thị D+/D-.' : ''}
                    {elevation?.status === 'UNAVAILABLE' ? ' Không có dữ liệu độ cao.' : ''} Địa hình 3D chỉ để minh hoạ.
                  </Text>
                </View>
              </View>

              {!race.kind ? <KindPrompt raceName={race.name} onSave={async (body) => void (await save(body, 'Đã lưu loại race.'))} /> : null}

              <View>
                <SectionTitle>Ngày race</SectionTitle>
                <Timeline steps={steps} />
                {armedHere && editable ? <Text style={[s.warn, { marginTop: 4 }]}>Máy này đang "Sẵn sàng" cho race này. Sửa xong hãy huỷ chờ rồi bấm "Sẵn sàng" lại để dùng giờ và tuyến mới.</Text> : null}
              </View>

              {onShare ? (
                <Pressable onPress={onShare} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 22, backgroundColor: colors.sf, borderWidth: 1, borderColor: colors.line, transform: [{ translateY: pressed ? 1 : 0 }] })}>
                  <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: colors.ac, alignItems: 'center', justifyContent: 'center' }}>
                    <ShareIcon color={colors.acInk} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ fontFamily: fonts.semi, fontSize: 15, color: colors.ink }}>Cổ động viên</Text>
                    <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 17, color: colors.mut }}>
                      {race.status === 'DRAFT' ? 'Tạo liên kết riêng cho race này: người thân gửi được lời nhắn hẹn trước.' : 'Race đã có liên kết. Quản lý liên kết của bạn.'}
                    </Text>
                  </View>
                  <Chevron color={colors.mut} />
                </Pressable>
              ) : null}

              {race.kind === 'EVENT' ? (
                <View>
                  <SectionTitle>Chữ ký trên bằng khen</SectionTitle>
                  <Text style={[s.p, { fontSize: 13.5, lineHeight: 20, marginBottom: 10 }]}>
                    Người cổ vũ viết lời chúc và ký tay trong liên kết cổ vũ của giải, trước, trong và tới 24 giờ sau khi bạn về đích. Ẩn hoặc xếp thứ tự ở đây.
                  </Text>
                  <SignaturesPanel raceId={race.id} {...(onSignedOut ? { onSignedOut } : {})} />
                </View>
              ) : null}

              <RaceMessages raceId={race.id} checkpoints={race.checkpoints} totalMeters={route.stats.totalDistanceMeters} {...(onSignedOut ? { onSignedOut } : {})} />

              <View>
                <SectionTitle count={race.checkpoints.length}>Checkpoint</SectionTitle>
                {race.checkpoints.length === 0 ? <Text style={[s.p, { fontSize: 14 }]}>Tuyến này chưa có checkpoint.</Text> : null}
                {race.checkpoints.map((c) => (
                  <View key={c.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: colors.line }}>
                    <Text style={{ width: 56, fontFamily: fonts.display, fontSize: 19, letterSpacing: -0.2, color: colors.ink }}>{km(c.distanceMeters)}</Text>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ fontFamily: fonts.semi, fontSize: 14.5, color: colors.ink }}>{c.name}</Text>
                      <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.mut }}>{CHECKPOINT_TYPE_LABELS[c.type]}</Text>
                    </View>
                  </View>
                ))}
              </View>

              <View>
                <SectionTitle>Điều chỉnh</SectionTitle>
                {!editable ? (
                  <Text style={[s.p, { fontSize: 14 }]}>Race đã bắt đầu nên không đổi được giờ hay tuyến nữa.</Text>
                ) : (
                  <Card>
                    <EditRow first label="Giờ xuất phát" value={formatTime(pickFromMs(race.scheduledStartAt))} onPress={() => edit('time')} />
                    <EditRow label="Tuyến GPX" value={`${km(route.stats.totalDistanceMeters)} km`} onPress={() => edit('gpx')} />
                    <EditRow label="Tên race" value={race.name} onPress={() => edit('name')} />
                    {race.kind ? <EditRow label="Loại" value={kindLabel(race) ?? ''} onPress={() => edit('kind')} /> : null}
                  </Card>
                )}
                {saved ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, paddingHorizontal: 4 }}>
                    <Dot color={colors.ok} />
                    <Text style={{ fontFamily: fonts.medium, fontSize: 13.5, color: colors.ink }}>{saved}</Text>
                  </View>
                ) : null}
                {error && editing === 'none' ? <Text style={s.err}>{error}</Text> : null}
              </View>

              {race.status !== 'LIVE' ? (
                <Button title="Xoá race" tone="soft" busy={busy && editing === 'none'} onPress={remove} style={{ marginTop: 4 }} />
              ) : null}
            </>
          ) : null}
        </View>
      </ScrollView>

      <Sheet open={editing === 'time'} onClose={closeSheet} title="Đổi giờ xuất phát">
        {start ? <StartTimePicker value={start} onChange={setStart} now={now} /> : null}
        {problem ? <Text style={[s.err, { marginTop: 0 }]}>{problem}</Text> : null}
        {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
        {start ? <Button title={`Lưu giờ ${formatTime(start)}`} busy={busy} disabled={problem !== undefined} onPress={() => void save({ scheduledStartAt: startAt(start) }, `Đã đổi giờ xuất phát sang ${formatTime(start)}.`)} /> : null}
      </Sheet>

      <Sheet open={editing === 'gpx'} onClose={closeSheet} title="Đổi file GPX">
        {picked.kind === 'ready' ? <PickedSummary picked={picked} onChange={() => void chooseGpx()} oldMeters={route?.stats.totalDistanceMeters} /> : <DashedButton onPress={() => void chooseGpx()} title="Chọn file GPX" />}
        {picked.kind === 'rejected' ? <PickedSummary picked={picked} /> : null}
        {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
        {picked.kind === 'ready' ? (
          <>
            <Text style={[s.p, { fontSize: 13, lineHeight: 19 }]}>Checkpoint của race sẽ thay bằng checkpoint trong file mới.</Text>
            <Button title="Dùng tuyến này" busy={busy} onPress={() => void save({ ...picked.payload }, 'Đã đổi tuyến.')} />
          </>
        ) : null}
      </Sheet>

      <Sheet open={editing === 'kind'} onClose={closeSheet} title="Loại race">
        <RaceKindFields value={kind} onChange={setKind} disabled={busy} />
        {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
        <Button
          title="Lưu"
          busy={busy}
          disabled={!kindBody(kind).ok}
          onPress={() => {
            const k = kindBody(kind);
            if (k.ok) void save(k.body, `Đã lưu loại: ${kindLabel(k.body as RaceKindInfo) ?? ''}.`);
          }}
        />
      </Sheet>

      <Sheet open={editing === 'name'} onClose={closeSheet} title="Đổi tên race">
        <Field value={name} onChangeText={setName} maxLength={200} placeholder="Tên race" />
        {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
        <Button title="Lưu tên" busy={busy} disabled={!name.trim()} onPress={() => void save({ name: name.trim() }, 'Đã đổi tên race.')} />
      </Sheet>
    </View>
  );
}
