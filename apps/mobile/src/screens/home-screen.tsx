import { addDays, createTracker, daysBetween, DEFAULT_RACE_START_CONFIG, localDate, raceCountdown, todayFocus, type FocusItem, type RaceCountdown } from '@runcheer/geo-core';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, Text, View } from 'react-native';
import { syncWorkoutReminders } from '../workout-reminders';
import { ApiError, avatarSource, coverSource, getMe, listWorkouts, startSession, type RaceSummary } from '../api';
import { StatusBar } from 'expo-status-bar';
import { CoverPhoto } from '../cover';
import { initialRunState, type RunInfo } from '../engine/types';
import { askLocationPermissions, startTracking } from '../location';
import { askNotificationPermission, cancelReadyReminder } from '../notifications';
import { PickedSummary, pickGpx, type Picked } from '../gpx-pick';
import { startFreeRun } from '../free-run';
import { analyzeRaceRoute, armRace, cachedRaceDetail, canPressReady, loadRaces, raceDetail, readyOpensAt } from '../races';
import { clearAuth, readServerUrl, readToken, saveNewRun } from '../storage';
import { TAGLINE } from '../brand';
import { PHOTOS, PhotoCredit, PhotoShade } from '../photos';
import { focusKm, focusTitle } from '../plan-ui';
import { colors, fonts, s } from '../theme';
import { BlackBlock, Button, Card, Chevron, Chip, DashedButton, Field, Icon, LockIcon, RoundButton, ShareIcon, Sheet } from '../ui';

const two = (n: number) => String(n).padStart(2, '0');
const clock = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
const when = (ms: number) => new Date(ms).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
const km = (m: number) => (m / 1000).toFixed(1).replace('.', ',');
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

/** "còn 3 ngày" (calendar days in Vietnam time, same as the countdown line), or "còn 5 giờ" / "còn 20 phút" on race day. */
function countdown(ms: number, now: number): string {
  const left = ms - now;
  if (left <= 0) return 'đã tới giờ';
  const days = daysBetween(localDate(now), localDate(ms));
  if (days >= 1) return `còn ${days} ngày`;
  const min = Math.ceil(left / 60_000);
  if (min < 60) return `còn ${min} phút`;
  return `còn ${Math.floor(min / 60)} giờ`;
}

/** When the "Sẵn sàng" button opens, short: "Mở 03:30", or with the date when it is not today. */
const opensShort = (r: RaceSummary, now: number) => `Mở ${sameDay(readyOpensAt(r), now) ? clock(readyOpensAt(r)) : when(readyOpensAt(r))}`;

const HERO_HEIGHT = 340;
/** Home cover: tall, square edges, melting into the page (redesign 15/12/2026). */
const COVER_HEIGHT = 430;

/** The next race: a big black card over a photo, with "Sẵn sàng" and the 3D route. */
function NextRace({ race, meters, now, busy, onReady, onOpen }: { race: RaceSummary; meters?: number; now: number; busy: boolean; onReady: () => void; onOpen: () => void }) {
  const photo = PHOTOS.mountainRunner;
  const open = canPressReady(race, now);
  const glass = { backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' };
  return (
    <View style={{ minHeight: HERO_HEIGHT, borderRadius: 30, overflow: 'hidden', backgroundColor: colors.blk, shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 24, shadowOffset: { width: 0, height: 18 } }}>
      <Image source={photo.source} style={{ position: 'absolute', width: '100%', height: '100%', opacity: 0.62 }} resizeMode="cover" accessibilityIgnoresInvertColors />
      <PhotoShade height={HERO_HEIGHT} top={0.25} fadeFrom={0.3} to={colors.blk} />
      <View style={{ flex: 1, padding: 20, justifyContent: 'space-between', minHeight: HERO_HEIGHT }}>
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
          <Text style={[{ fontFamily: fonts.semi, fontSize: 10.5, letterSpacing: 1.4, color: colors.onblk, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 14, overflow: 'hidden' }, glass]}>RACE KẾ TIẾP</Text>
          <Text style={{ fontFamily: fonts.semi, fontSize: 11.5, color: colors.acInk, backgroundColor: colors.ac, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 14, overflow: 'hidden' }}>{countdown(race.scheduledStartAt, now)}</Text>
        </View>
        <View style={{ gap: 14 }}>
          <Pressable onPress={onOpen} accessibilityRole="button" accessibilityHint="Xem chi tiết và tuyến 3D">
            <Text style={{ fontFamily: fonts.display, fontSize: 32, lineHeight: 37, letterSpacing: -0.65, color: '#ffffff' }} numberOfLines={3}>{race.name}</Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 14, color: 'rgba(255,255,255,0.8)', marginTop: 6 }}>
              {clock(race.scheduledStartAt)} · {new Date(race.scheduledStartAt).toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit' })}
              {meters !== undefined ? ` · ${km(meters)} km` : ''}
            </Text>
          </Pressable>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {open ? (
              <Button title="Sẵn sàng" busy={busy} onPress={onReady} style={{ flex: 1 }} />
            ) : (
              <Pressable onPress={onReady} accessibilityRole="button" style={[{ flex: 1, height: 56, borderRadius: 18, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' }, glass]}>
                <LockIcon color="rgba(255,255,255,0.8)" />
                <Text style={{ fontFamily: fonts.semi, fontSize: 15, color: 'rgba(255,255,255,0.9)' }}>Sẵn sàng · {opensShort(race, now).toLowerCase()}</Text>
              </Pressable>
            )}
            <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel="Xem tuyến 3D" style={[{ width: 64, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center' }, glass]}>
              <Text style={{ fontFamily: fonts.display, fontSize: 17, color: '#ffffff' }}>3D</Text>
            </Pressable>
          </View>
        </View>
      </View>
      <PhotoCredit photo={photo} style={{ right: 14, top: 22 }} />
    </View>
  );
}

/**
 * FR-063: races planned on the web or here. On race day, at the start line, "Sẵn sàng" turns GPS on and waits:
 * the race starts on its own when the Runner leaves the line after the scheduled time (or by hand on the run screen).
 */
function Races({ onArmed, onCreate, onOpen, onSignedOut, onFree, onRunNow, starting, onLoaded }: { onArmed: () => void; onCreate: () => void; onOpen: (raceId: string) => void; onSignedOut: () => void; onFree: () => void; onRunNow: () => void; starting: boolean; onLoaded: (races: RaceSummary[]) => void }) {
  const [races, setRaces] = useState<RaceSummary[]>();
  const [meters, setMeters] = useState<Record<string, number>>({});
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    try {
      const r = await loadRaces();
      onLoaded(r.races);
      // Upcoming only, soonest first. A race whose start passed long ago without starting is no longer offered.
      const at = Date.now();
      const upcoming = r.races
        .filter((x) => (x.status === 'DRAFT' || x.status === 'SHARED') && at <= x.scheduledStartAt + DEFAULT_RACE_START_CONFIG.autoStartGiveUpMs)
        .sort((a, b) => a.scheduledStartAt - b.scheduledStartAt);
      setRaces(upcoming);
      setOffline(r.offline);
      setNow(at);
      // Distance along each route, from the copy on the phone (geo-core, label ROUTE).
      const dist: Record<string, number> = {};
      for (const x of upcoming) {
        const detail = await cachedRaceDetail(x.id).catch(() => undefined);
        if (detail) dist[x.id] = analyzeRaceRoute(detail).stats.totalDistanceMeters;
      }
      setMeters(dist);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onSignedOut();
      setError(e instanceof Error ? e.message : 'Không tải được danh sách race.');
    }
  }, [onSignedOut, onLoaded]);

  useEffect(() => {
    void load();
    // Keep the countdowns and the "Sẵn sàng" lock current while the screen stays open.
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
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

  const [next, ...rest] = races ?? [];

  return (
    <View style={{ gap: 18 }}>
      {offline ? <Text style={[s.warn, { marginTop: 0 }]}>Không có mạng: đang dùng bản đã lưu trên máy.</Text> : null}
      {races === undefined && !error ? (
        <View style={{ height: HERO_HEIGHT, borderRadius: 30, backgroundColor: colors.sf2, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={colors.ink} />
        </View>
      ) : null}
      {next ? (
        <View style={{ gap: 10 }}>
          <NextRace race={next} meters={meters[next.id]} now={now} busy={busy === next.id} onReady={() => void ready(next)} onOpen={() => onOpen(next.id)} />
          <Text style={[s.p, { fontSize: 13, lineHeight: 19, paddingHorizontal: 4 }]}>Ngày race: bấm "Sẵn sàng" ở vạch xuất phát rồi cất máy. Race tự bắt đầu khi bạn rời vạch sau giờ xuất phát.</Text>
        </View>
      ) : null}
      {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}

      <View style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 2 }}>
          <Text style={{ flex: 1, fontFamily: fonts.display, fontSize: 21, letterSpacing: -0.4, color: colors.ink }}>
            Race sắp tới {races ? <Text style={{ fontFamily: fonts.body, color: colors.mut }}>{races.length}</Text> : null}
          </Text>
          <RoundButton
            label="Tải lại"
            tone="sf"
            size={38}
            disabled={busy !== undefined}
            onPress={() => {
              setError(undefined);
              setRaces(undefined);
              void load();
            }}
          >
            <Icon name="rotate-cw" size={17} />
          </RoundButton>
          <Chip text="Tạo race" tone="ink" icon="plus" onPress={onCreate} />
        </View>
        {races?.length === 0 ? (
          <View style={{ padding: 18, borderRadius: 22, borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(18,19,20,0.2)' }}>
            <Text style={[s.p, { fontSize: 14, lineHeight: 21, textAlign: 'center' }]}>Chưa có race nào. Bấm "+ Tạo race" để chọn file GPX và giờ xuất phát.</Text>
          </View>
        ) : null}
        {rest.length > 0 ? (
          <Card>
            {rest.map((r, i) => {
              const d = new Date(r.scheduledStartAt);
              return (
                <Pressable key={r.id} onPress={() => onOpen(r.id)} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingLeft: 16, paddingRight: 14, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: colors.line, backgroundColor: pressed ? '#f6f6f3' : 'transparent' })}>
                  <View style={{ width: 46, alignItems: 'center' }}>
                    <Text style={{ fontFamily: fonts.display, fontSize: 24, lineHeight: 28, letterSpacing: -0.35, color: colors.ink }}>{two(d.getDate())}</Text>
                    <Text style={{ fontFamily: fonts.semi, fontSize: 10, letterSpacing: 1, color: colors.mut }}>TH{d.getMonth() + 1}</Text>
                  </View>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={{ fontFamily: fonts.semi, fontSize: 15.5, color: colors.ink }} numberOfLines={1}>{r.name}</Text>
                    <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.mut }} numberOfLines={1}>
                      {clock(r.scheduledStartAt)}{meters[r.id] !== undefined ? ` · ${km(meters[r.id]!)} km` : ''} · {countdown(r.scheduledStartAt, now)}
                    </Text>
                  </View>
                  {canPressReady(r, now) ? (
                    <Button title="Sẵn sàng" height={34} busy={busy === r.id} onPress={() => void ready(r)} style={{ paddingHorizontal: 12, borderRadius: 17 }} />
                  ) : (
                    <Pressable onPress={() => void ready(r)} accessibilityRole="button" accessibilityLabel={`Sẵn sàng, ${opensShort(r, now)}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, paddingHorizontal: 11, borderRadius: 16, backgroundColor: colors.sf2 }}>
                      <LockIcon />
                      <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.mut }}>{opensShort(r, now)}</Text>
                    </Pressable>
                  )}
                </Pressable>
              );
            })}
          </Card>
        ) : null}
      </View>

      <View style={{ borderRadius: 26, backgroundColor: colors.blk, padding: 18, gap: 14 }}>
        <Pressable onPress={onRunNow} disabled={starting} accessibilityRole="button" accessibilityLabel="Chạy ngay, ghi GPS không cần tuyến" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, opacity: pressed || starting ? 0.8 : 1 })}>
          <View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: colors.ac, alignItems: 'center', justifyContent: 'center' }}>
            {starting ? <ActivityIndicator color={colors.acInk} /> : <Icon name="play" size={26} color={colors.acInk} />}
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={{ fontFamily: fonts.numBold, fontSize: 22, letterSpacing: -0.4, color: colors.onblk }}>Chạy ngay</Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.blkmut }}>Ghi quãng đường bằng GPS, không cần tuyến. Người thân xem trực tiếp qua link.</Text>
          </View>
        </Pressable>
        <Pressable onPress={onFree} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.1)', opacity: pressed ? 0.7 : 1 })}>
          <Icon name="route" size={18} color={colors.blkmut} />
          <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 13.5, color: colors.onblk }}>Chạy theo tuyến GPX</Text>
          <Chevron color={colors.blkmut} />
        </Pressable>
      </View>
    </View>
  );
}

/** "Còn 12 ngày · VTCT 7 km": the nearest race ahead, in calendar days (Vietnam time). Hidden when none. */
function CountdownLine({ countdown }: { countdown: RaceCountdown }) {
  return (
    <View accessibilityRole="text" accessibilityLabel={countdown.text} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Chip text={countdown.kind === 'TODAY' ? 'Hôm nay' : `Còn ${countdown.days} ngày`} tone="ac" />
      <Text style={{ flex: 1, fontFamily: fonts.semi, fontSize: 14, color: colors.ink }} numberOfLines={1}>{countdown.name}</Text>
    </View>
  );
}

/** A shortcut on the home screen: its name only. */
function Tile({ title, onPress, badge = 0 }: { title: string; onPress: () => void; badge?: number }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={badge > 0 ? `${title}, ${badge} lời mời mới` : title} style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 16, paddingHorizontal: 16, borderRadius: 22, backgroundColor: pressed ? colors.sf2 : colors.sf, borderWidth: 1, borderColor: colors.line })}>
      <Text style={{ fontFamily: fonts.semi, fontSize: 16, color: colors.ink }}>{title}</Text>
      {badge > 0 ? (
        <View style={{ minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, backgroundColor: colors.ac, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 11.5, color: colors.acInk }}>{badge > 99 ? '99+' : badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/** The training tile: a black block with today's workout ("Tempo · 8 km"), or what is missing. Never made up. */
function TrainingTile({ focus, onPress }: { focus: { today: FocusItem[]; next?: FocusItem } | null | undefined; onPress: () => void }) {
  const first = focus?.today[0];
  const more = focus ? focus.today.length - 1 : 0;
  const km = first ? focusKm(first) : undefined;
  const title = first ? `${focusTitle(first)}${km ? ` · ${km}` : ''}` : focus ? 'Hôm nay chưa có bài' : 'Tập luyện';
  const label = first ? `Tập luyện · hôm nay${more > 0 ? ` · +${more} bài` : ''}` : focus?.next ? `Tập luyện · kế tiếp ${focusTitle(focus.next)}` : 'Tập luyện';
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}. ${title}`} style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.985 : 1 }] })}>
      <BlackBlock style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 18, paddingHorizontal: 18 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontFamily: fonts.medium, fontSize: 12.5, color: colors.blkmut }} numberOfLines={1}>{label}</Text>
          <Text style={{ fontFamily: fonts.numBold, fontSize: 26, lineHeight: 32, letterSpacing: -0.4, color: colors.onblk }} numberOfLines={2}>{title}</Text>
        </View>
        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.ac, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="arrow-right" size={22} color={colors.acInk} />
        </View>
      </BlackBlock>
    </Pressable>
  );
}

export function HomeScreen({ displayName, onStarted, onCreateRace, onOpenRace, onShare, onProfile, onHistory, onTraining, onPeople, onSignedOut }: { displayName: string; onStarted: () => void; onCreateRace: () => void; onOpenRace: (raceId: string) => void; onShare: () => void; onProfile: () => void; onHistory: () => void; onTraining: () => void; onPeople: () => void; onSignedOut: () => void }) {
  const [picked, setPicked] = useState<Picked>({ kind: 'idle' });
  const [raceName, setRaceName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [sheet, setSheet] = useState<'none' | 'menu' | 'free'>('none');
  const [allRaces, setAllRaces] = useState<RaceSummary[]>([]);
  const [photo, setPhoto] = useState<{ uri: string; headers: Record<string, string> }>();
  /** Today's workouts for the training tile: undefined while loading, null when it could not be loaded. */
  const [focus, setFocus] = useState<{ today: FocusItem[]; next?: FocusItem } | null>();
  useEffect(() => {
    let live = true;
    const today = localDate(Date.now());
    listWorkouts(today, addDays(today, 30))
      .then((r) => {
        if (live) setFocus(todayFocus(r.workouts, r.assigned ?? [], today, r.personal ?? []));
        void syncWorkoutReminders();
      })
      .catch(() => live && setFocus(null));
    return () => {
      live = false;
    };
  }, []);
  /** undefined while asking; null: the default photo. */
  const [cover, setCover] = useState<{ uri: string; headers: Record<string, string> } | null>();
  // The avatar is loaded each time the home screen opens (also after the profile screen changed it).
  // Without network the initial stays: the photo is a nice-to-have, never a reason to show an error.
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const { profile } = await getMe();
        const src = profile.hasAvatar ? await avatarSource(Date.now()) : undefined;
        const cv = profile.hasCover ? await coverSource(profile.coverUpdatedAt ?? Date.now()) : undefined;
        if (live) {
          setPhoto(src);
          setCover(cv ?? null);
        }
      } catch {
        // Offline: the default photo.
        if (live) setCover(null);
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  const countdown = raceCountdown(
    allRaces.map((r) => ({ name: r.name, scheduledStartAt: r.scheduledStartAt, finished: r.status === 'FINISHED' })),
    Date.now(),
  );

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
      setSheet('none');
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

  const [starting, setStarting] = useState(false);
  /** "Chạy ngay": GPS on and the run screen, at once. The server hears of it when there is a network. */
  async function runNow() {
    setStarting(true);
    try {
      const perm = await askLocationPermissions();
      if (!perm.ok) return Alert.alert('Cần quyền vị trí', perm.message ?? '');
      if (!(await readToken())) return onSignedOut();
      if (perm.message) Alert.alert('Quyền vị trí', perm.message);
      await askNotificationPermission().catch(() => false);
      await startFreeRun();
      await startTracking();
      onStarted();
    } catch (e) {
      Alert.alert('Chưa bắt đầu được', e instanceof Error ? e.message : 'Không bật được ghi vị trí.');
    } finally {
      setStarting(false);
    }
  }

  const initial = (displayName.trim()[0] ?? '?').toUpperCase();
  const avatar = (size: number) => (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      <Text style={{ fontFamily: fonts.display, fontSize: size * 0.42, color: colors.bg }}>{initial}</Text>
      {photo ? <Image source={photo} style={{ position: 'absolute', width: size, height: size }} resizeMode="cover" accessibilityIgnoresInvertColors onError={() => setPhoto(undefined)} /> : null}
    </View>
  );

  return (
    <>
      <StatusBar style="light" />
      <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingBottom: 48 }}>
        <CoverPhoto source={cover ?? undefined} pending={cover === undefined} height={COVER_HEIGHT} fadeToPage creditStyle={{ left: 18, top: 62 }}>
          <View style={{ position: 'absolute', top: 56, right: 18, flexDirection: 'row', gap: 10 }}>
            <RoundButton label="Chia sẻ cho người thân" tone="glassDark" size={44} onPress={onShare}>
              <ShareIcon color="#ffffff" />
            </RoundButton>
            <RoundButton label="Tài khoản" tone="glassDark" size={44} onPress={() => setSheet('menu')}>
              <Icon name="ellipsis" color="#ffffff" />
            </RoundButton>
          </View>
          <Pressable onPress={onProfile} accessibilityRole="button" accessibilityLabel={`Hồ sơ, ${displayName}`} style={{ position: 'absolute', left: 18, right: 18, bottom: 72, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ borderRadius: 32, borderWidth: 3, borderColor: colors.bg }}>{avatar(58)}</View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: fonts.numBold, fontSize: 30, lineHeight: 36, letterSpacing: -0.6, color: colors.ink }} numberOfLines={1}>{displayName}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }} accessibilityLabel={`RunCheer, ${TAGLINE}`}>
                <Text style={{ fontFamily: fonts.brand, fontSize: 14, letterSpacing: -0.4, color: colors.ink }}>RunCheer</Text>
                <Text style={{ fontFamily: fonts.semi, fontSize: 12.5, color: colors.acTx }} numberOfLines={1}>{TAGLINE}</Text>
              </View>
            </View>
          </Pressable>
        </CoverPhoto>

        <View style={{ marginTop: -30, paddingHorizontal: 18, gap: 20 }}>
        {/* Same three sections as the web menu (Race is this screen itself); owner's choice 14/12/2026. */}
        <View style={{ gap: 10 }}>
          <TrainingTile focus={focus} onPress={onTraining} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Tile title="Lịch sử" onPress={onHistory} />
            <Tile title="Bạn chạy" onPress={onPeople} />
          </View>
          {countdown ? <View style={{ marginTop: 4 }}><CountdownLine countdown={countdown} /></View> : null}
        </View>

        <Races onArmed={onStarted} onCreate={onCreateRace} onOpen={onOpenRace} onSignedOut={onSignedOut} onFree={() => setSheet('free')} onRunNow={() => void runNow()} starting={starting} onLoaded={setAllRaces} />
        </View>
      </ScrollView>

      <Sheet open={sheet === 'menu'} onClose={() => setSheet('none')}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 6 }}>
          {avatar(48)}
          <Text style={{ flex: 1, fontFamily: fonts.semi, fontSize: 16, color: colors.ink }}>{displayName}</Text>
        </View>
        <Pressable
          onPress={() => {
            setSheet('none');
            onProfile();
          }}
          style={({ pressed }) => ({ height: 52, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 16, backgroundColor: pressed ? colors.sf2 : colors.sf, borderWidth: 1, borderColor: colors.line })}
        >
          <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: colors.ink }}>Hồ sơ</Text>
        </Pressable>
        <Pressable
          onPress={() => {
            setSheet('none');
            onShare();
          }}
          style={({ pressed }) => ({ height: 52, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 16, backgroundColor: pressed ? colors.sf2 : colors.sf, borderWidth: 1, borderColor: colors.line })}
        >
          <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: colors.ink }}>Chia sẻ cho người thân</Text>
        </Pressable>
        <Pressable
          onPress={() => {
            setSheet('none');
            void clearAuth().then(onSignedOut);
          }}
          style={({ pressed }) => ({ height: 52, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 16, backgroundColor: pressed ? colors.sf2 : colors.sf, borderWidth: 1, borderColor: colors.line })}
        >
          <Text style={{ fontFamily: fonts.semi, fontSize: 15, color: colors.bad }}>Đăng xuất</Text>
        </Pressable>
      </Sheet>

      <Sheet open={sheet === 'free'} onClose={() => setSheet('none')} title="Chạy theo tuyến GPX">
        <Text style={[s.p, { fontSize: 13.5, lineHeight: 20 }]}>Chọn file GPX của tuyến rồi bắt đầu ngay, không cần tạo race.</Text>
        {picked.kind === 'ready' ? <PickedSummary picked={picked} onChange={() => void pick()} /> : <DashedButton onPress={() => void pick()} title="Chọn file GPX" />}
        {picked.kind === 'rejected' ? <PickedSummary picked={picked} /> : null}
        {picked.kind === 'ready' ? (
          <>
            <Field label="Tên cuộc chạy" value={raceName} onChangeText={setRaceName} />
            <Button title="Bắt đầu chạy" busy={busy} onPress={() => void start()} />
          </>
        ) : null}
        {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
      </Sheet>
    </>
  );
}
