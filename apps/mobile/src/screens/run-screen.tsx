import { checkSignal, classifyCheckpoints, confirmCheckpoint, describeRouteProgress, routeProgress } from '@runcheer/geo-core';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Animated, Easing, Pressable, ScrollView, Text, View } from 'react-native';
import { deleteSession, httpUploader } from '../api';
import { finishRun, flush, setCheckpointConfirmed, setMessagesMuted, setRunPaused, startNow } from '../engine/run-engine';
import { FreeRunView } from '../free-run-view';
import { downloadedText, MessagesPanel } from '../messages-panel';
import { localNotifier } from '../notifications';
import type { RunInfo, RunState } from '../engine/types';
import { isTracking, stopTracking } from '../location';
import { clearRun, runStore } from '../storage';
import { fileVoiceCache } from '../voices';
import { colors, fonts, s } from '../theme';
import { Button, Chevron, Dot, InfoRows, RoundButton, SectionTitle, ShareIcon, Sheet, SourceTag } from '../ui';

const deps = { store: runStore, uploader: httpUploader, notifier: localNotifier, voices: fileVoiceCache };
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const km = (m: number) => (m / 1000).toFixed(2).replace('.', ',');

const CONFIDENCE_TEXT = { HIGH: 'cao', MEDIUM: 'trung bình', LOW: 'thấp' } as const;

/** Why the race has not started yet, from the last GPS fix the start watch looked at (FR-063). */
function waitReason(check: NonNullable<RunState['startCheck']>): string {
  const d = check.detail;
  switch (check.status) {
    case 'IGNORED_LOW_ACCURACY':
      return 'GPS chưa đủ chính xác (sai số trên 50 m), app bỏ qua điểm này. Đứng chỗ thoáng, chờ GPS ổn định.';
    case 'WAITING_FOR_START_ZONE':
      return 'Bạn đang ở xa điểm đầu tuyến quá 60 m. Đến gần điểm đầu tuyến (chấm xuất phát trên bản đồ).';
    case 'AT_START_LINE':
      return d?.tooEarly ? 'Đang ở vạch, nhưng chưa tới giờ được tự bắt đầu.' : 'Đang ở vạch. Đi dọc tuyến (đúng chiều) khoảng 50 m để bắt đầu.';
    case 'LEFT_START_LINE':
      if (d?.tooEarly) return 'Bạn rời vạch trước giờ được tự bắt đầu. Quay lại vạch rồi đi lại sau giờ đó.';
      if (d?.progressMeters === undefined) return 'Đã rời vạch nhưng chưa khớp được vị trí vào tuyến (lệch tuyến?). Đi sát theo tuyến.';
      if (d.confidence === 'LOW') return 'Đã rời vạch nhưng độ tin cậy khớp tuyến còn thấp, app chưa dám bắt đầu.';
      return 'Đã rời vạch, chưa đủ 50 m dọc tuyến.';
    case 'GAVE_UP':
      return 'Đã quá 3 giờ sau giờ xuất phát: thôi tự bắt đầu. Bấm "Bắt đầu ngay".';
    default:
      return '';
  }
}

/** The figures behind the reason, each with its source. */
function waitDetail(check: NonNullable<RunState['startCheck']>): Array<{ k: string; v: string }> {
  const d = check.detail;
  if (!d) return [];
  return [
    { k: 'Cách điểm đầu tuyến (GPS)', v: `${Math.round(d.distanceToStartMeters)} m · cần ≤ 60 m` },
    ...(d.accuracyMeters !== undefined ? [{ k: 'Sai số GPS', v: `±${Math.round(d.accuracyMeters)} m · cần ≤ 50 m` }] : []),
    ...(d.progressMeters !== undefined ? [{ k: 'Đã đi dọc tuyến từ vạch (ước tính)', v: `${Math.round(d.progressMeters)} m · cần ≥ 50 m` }] : []),
    ...(d.confidence ? [{ k: 'Độ tin cậy khớp tuyến', v: CONFIDENCE_TEXT[d.confidence] }] : []),
  ];
}

/** A dot that fades in and out: something is live. */
function Blink({ color, size = 7 }: { color: string; size?: number }) {
  const o = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([Animated.timing(o, { toValue: 0.25, duration: 700, useNativeDriver: true }), Animated.timing(o, { toValue: 1, duration: 700, useNativeDriver: true })]));
    loop.start();
    return () => loop.stop();
  }, [o]);
  return <Animated.View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, opacity: o }} />;
}

/** Rings spreading out from the lime disc while the phone waits at the start line. */
function Pulse({ children }: { children: ReactNode }) {
  const rings = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  useEffect(() => {
    const loops = rings.map((v, i) =>
      Animated.loop(Animated.sequence([Animated.delay(i * 800), Animated.timing(v, { toValue: 1, duration: 2400, easing: Easing.out(Easing.cubic), useNativeDriver: true }), Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: true })])),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [rings]);
  return (
    <View style={{ height: 210, alignItems: 'center', justifyContent: 'center' }}>
      {rings.map((v, i) => (
        <Animated.View
          key={i}
          style={{ position: 'absolute', width: 80, height: 80, borderRadius: 40, borderWidth: 1.5, borderColor: colors.ac, opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.8, 0] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }] }}
        />
      ))}
      {children}
    </View>
  );
}

/** One line of the "waiting at the start" checklist. */
function CheckRow({ done, bad, label, value, first }: { done: boolean; bad?: boolean; label: string; value: string; first?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 16, borderTopWidth: first ? 0 : 1, borderTopColor: 'rgba(255,255,255,0.07)' }}>
      <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? colors.ac : 'transparent', borderWidth: done ? 0 : 1.5, borderColor: bad ? colors.bad : 'rgba(255,255,255,0.25)' }}>
        {done ? <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: colors.acInk }}>✓</Text> : null}
      </View>
      <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 14, color: colors.onblk }}>{label}</Text>
      <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: bad ? '#ff8a8e' : colors.blkmut }}>{value}</Text>
    </View>
  );
}

/** `onClosed(sessionId)`: a free run that ended opens its result; otherwise back home. */
export function RunScreen({ onClosed, onShare, onSignedOut }: { onClosed: (endedSessionId?: string) => void; onShare: () => void; onSignedOut: () => void }) {
  const [info, setInfo] = useState<RunInfo>();
  const [state, setState] = useState<RunState>();
  const [tracking, setTracking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const [sheet, setSheet] = useState<'none' | 'why' | 'info'>('none');
  const busyRef = useRef(false);

  const reload = useCallback(async () => {
    const [i, st] = await Promise.all([runStore.loadInfo(), runStore.loadState()]);
    if (!i || !st) return onClosed();
    setInfo(i);
    setState(st);
    setTracking(await isTracking());
  }, [onClosed]);

  // Show what the background task saved, every 2 s; and every 10 s try to upload (also reports a lost GPS signal).
  useEffect(() => {
    void reload();
    let n = 0;
    const timer = setInterval(() => {
      n += 1;
      void reload();
      if (n % 5 === 0 && !busyRef.current) void flush(deps, Date.now());
    }, 2000);
    return () => clearInterval(timer);
  }, [reload]);

  async function sendNow() {
    busyRef.current = true;
    setBusy(true);
    setMessage(undefined);
    const st = await flush(deps, Date.now());
    if (st?.problem) setMessage(st.problem.message);
    await reload();
    busyRef.current = false;
    setBusy(false);
  }

  async function finish(discard = false) {
    busyRef.current = true;
    setBusy(true);
    setMessage(undefined);
    await stopTracking();
    const res = await finishRun(deps, Date.now());
    busyRef.current = false;
    setBusy(false);
    if (res?.done) {
      const ended = info?.free && !res.state.serverClosed ? info.sessionId : undefined;
      await clearRun();
      if (discard && ended) {
        await deleteSession(ended).catch(() => undefined);
        return onClosed();
      }
      return onClosed(ended);
    }
    if (res?.state.problem?.kind === 'UNAUTHORIZED') return onSignedOut();
    setMessage('Chưa kết thúc được trên máy chủ (không có mạng?). Dữ liệu vẫn lưu trên máy, bấm "Kết thúc" lại khi có mạng.');
    await reload();
  }

  function confirmStartNow() {
    Alert.alert('Bắt đầu ngay?', 'Giờ bắt đầu sẽ là lúc bạn bấm. Chỉ bấm khi bạn đã xuất phát mà race chưa tự bắt đầu.', [
      { text: 'Chưa', style: 'cancel' },
      { text: 'Bắt đầu', onPress: () => void (async () => { await startNow(deps, Date.now()); await reload(); })() },
    ]);
  }

  function confirmCancelReady() {
    Alert.alert('Huỷ "Sẵn sàng"?', 'Điện thoại ngừng ghi vị trí. Race chưa bắt đầu nên không có gì gửi lên máy chủ.', [
      { text: 'Giữ', style: 'cancel' },
      { text: 'Huỷ', style: 'destructive', onPress: () => void finish() },
    ]);
  }

  async function tapCheckpoint(id: string, name: string, confirmed: boolean) {
    const st = await setCheckpointConfirmed(deps, id, confirmed, Date.now());
    if (st?.problem && st.problem.kind !== 'OFFLINE') setMessage(st.problem.message);
    await reload();
    void name;
  }

  function askCheckpoint(id: string, name: string, isConfirmed: boolean) {
    if (stopped) return;
    if (isConfirmed) {
      Alert.alert(`Huỷ xác nhận "${name}"?`, 'Cổ động viên sẽ thấy checkpoint này chưa được xác nhận.', [
        { text: 'Giữ nguyên', style: 'cancel' },
        { text: 'Huỷ xác nhận', style: 'destructive', onPress: () => void tapCheckpoint(id, name, false) },
      ]);
    } else {
      Alert.alert(`Xác nhận đã qua "${name}"?`, 'Cổ động viên sẽ thấy "Đã qua". Chỉ bấm khi bạn thật sự đã qua điểm này.', [
        { text: 'Chưa', style: 'cancel' },
        { text: 'Đã qua', onPress: () => void tapCheckpoint(id, name, true) },
      ]);
    }
  }

  function confirmFinish() {
    if (info?.free && (state?.tracker.free?.distanceMeters ?? 0) < 50) {
      return Alert.alert('Kết thúc buổi chạy?', 'Mới đi chưa tới 50 m (GPS). Lưu vào Lịch sử hay bỏ buổi này?', [
        { text: 'Tiếp tục chạy', style: 'cancel' },
        { text: 'Bỏ buổi này', style: 'destructive', onPress: () => void finish(true) },
        { text: 'Lưu', onPress: () => void finish() },
      ]);
    }
    Alert.alert('Kết thúc buổi chạy?', 'Điện thoại sẽ ngừng ghi vị trí và báo cho người thân là buổi chạy đã xong.', [
      { text: 'Tiếp tục chạy', style: 'cancel' },
      { text: 'Kết thúc', style: 'destructive', onPress: () => void finish() },
    ]);
  }

  if (!info || !state) return <ActivityIndicator style={{ flex: 1 }} color={colors.ink} />;

  // FR-063 "Sẵn sàng": GPS is on, the race starts when the Runner leaves the line after the scheduled time.
  if (state.phase === 'ARMED' && info.race) {
    const watch = state.startWatch;
    const autoFrom = info.race.scheduledStartAt - 10 * 60_000;
    const check = state.startCheck;
    const toStart = check?.detail?.distanceToStartMeters;
    const now = Date.now();
    return (
      <View style={{ flex: 1, backgroundColor: colors.blk }}>
        <StatusBar style="light" />
        <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 40, gap: 20 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Blink color={colors.ac} />
              <Text style={{ fontFamily: fonts.semi, fontSize: 11, letterSpacing: 1.5, color: colors.ac }}>SẴN SÀNG</Text>
            </View>
            <RoundButton label="Chia sẻ cho người thân" tone="onBlack" onPress={onShare}>
              <ShareIcon color="#ffffff" />
            </RoundButton>
          </View>

          <Pulse>
            <View style={{ width: 86, height: 86, borderRadius: 43, backgroundColor: colors.ac, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={toStart !== undefined ? `Cách vạch ${Math.round(toStart)} mét` : 'Chưa có tín hiệu GPS'}>
              <Text style={{ fontFamily: fonts.displayBold, fontSize: 24, lineHeight: 28, letterSpacing: -0.35, color: colors.acInk }}>{toStart !== undefined ? `${Math.round(toStart)} m` : '—'}</Text>
              <Text style={{ fontFamily: fonts.semi, fontSize: 9.5, color: colors.acInk }}>tới vạch · GPS</Text>
            </View>
          </Pulse>

          <View style={{ alignItems: 'center', gap: 6 }}>
            <Text style={{ fontFamily: fonts.display, fontSize: 40, lineHeight: 46, letterSpacing: -0.9, color: colors.onblk }} accessibilityRole="header">Chờ xuất phát</Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 14.5, color: colors.blkmut, textAlign: 'center' }}>{info.raceName ?? 'Race'} · dự kiến {hhmm(info.race.scheduledStartAt)}</Text>
          </View>
          <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: 'rgba(255,255,255,0.86)', textAlign: 'center', paddingHorizontal: 6 }}>
            {watch?.lastAtLineTime !== undefined
              ? `Đã thấy bạn ở vạch xuất phát lúc ${hhmm(watch.lastAtLineTime)}.`
              : 'Chưa thấy bạn ở vạch xuất phát (trong khoảng 60 m quanh điểm đầu tuyến).'}{' '}
            Race tự bắt đầu khi bạn rời vạch và đi được khoảng 50 m dọc tuyến, từ {hhmm(autoFrom)}. Cứ bấm start trên đồng hồ như bình thường.
          </Text>

          <View style={{ borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
            <CheckRow first done={watch?.lastAtLineTime !== undefined} label="Ở vạch xuất phát" value={watch?.lastAtLineTime !== undefined ? `lúc ${hhmm(watch.lastAtLineTime)}` : 'chưa thấy'} />
            <CheckRow done={now >= autoFrom} label="Tới giờ tự bắt đầu" value={`từ ${hhmm(autoFrom)}`} />
            <CheckRow done={tracking} bad={!tracking} label="Ghi vị trí ở nền" value={tracking ? 'đang bật' : 'không ghi!'} />
            <CheckRow done={downloadedText(state.messages).done} bad={!downloadedText(state.messages).done} label="Lời nhắn đã tải" value={downloadedText(state.messages).value} />
            {check ? (
              <Pressable onPress={() => setSheet('why')} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 13, paddingHorizontal: 16, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.07)', backgroundColor: pressed ? 'rgba(255,255,255,0.05)' : 'transparent' })}>
                <Text style={{ fontFamily: fonts.semi, fontSize: 13.5, color: colors.ac }}>Vì sao chưa bắt đầu?</Text>
                <Chevron size={7} color={colors.ac} />
              </Pressable>
            ) : null}
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4 }}>
            <Dot color={tracking ? colors.ok : colors.bad} size={8} />
            <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 13, color: colors.blkmut }}>
              <Text style={{ color: '#ffffff', fontFamily: fonts.medium }}>{tracking ? 'Đang ghi vị trí ở nền' : 'Không ghi vị trí! Kiểm tra quyền vị trí'}</Text>
              {' · '}
              {watch?.lastFixTime !== undefined ? `GPS cuối lúc ${hhmm(watch.lastFixTime)}` : 'chưa có tín hiệu GPS'}
            </Text>
          </View>
          {message ? <Text style={[s.warn, { marginTop: 0 }]}>{message}</Text> : null}
          {state.messages?.syncProblem ? <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 19, color: colors.blkmut, paddingHorizontal: 4 }}>{state.messages.syncProblem}</Text> : null}

          <View style={{ gap: 8, marginTop: 4 }}>
            <Button title="Bắt đầu ngay" disabled={busy} onPress={confirmStartNow} />
            <Pressable onPress={confirmCancelReady} disabled={busy} accessibilityRole="button" style={({ pressed }) => ({ height: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? 'rgba(255,92,98,0.12)' : 'transparent', opacity: busy ? 0.5 : 1 })}>
              {busy ? <ActivityIndicator color="#ff8a8e" /> : <Text style={{ fontFamily: fonts.semi, fontSize: 14.5, color: '#ff8a8e' }}>Huỷ "Sẵn sàng"</Text>}
            </Pressable>
          </View>
          <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 19, color: colors.blkmut, textAlign: 'center' }}>Giữ app chạy nền, không vuốt tắt. Khi race bắt đầu, điện thoại (và Apple Watch khi iPhone khoá) sẽ có thông báo.</Text>
        </ScrollView>

        <Sheet open={sheet === 'why' && check !== undefined} onClose={() => setSheet('none')} title="Vì sao chưa bắt đầu">
          {check ? (
            <>
              <Text style={{ fontFamily: fonts.body, fontSize: 14.5, lineHeight: 22, color: colors.ink }}>{waitReason(check)}</Text>
              {check.detail ? <InfoRows rows={waitDetail(check)} /> : null}
              {check.detail ? <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.mut }}>Điểm GPS lúc {hhmm(check.detail.time)} · nhãn GPS. Quãng đường dọc tuyến là ước tính.</Text> : null}
            </>
          ) : null}
        </Sheet>
      </View>
    );
  }

  if (info.free) {
    const lostAt = checkSignal(state.tracker.match, Date.now());
    return (
      <>
        <FreeRunView
          info={info}
          state={state}
          tracking={tracking}
          busy={busy}
          {...(message ? { message } : {})}
          messages={<MessagesPanel messages={state.messages} onToggleMute={(muted) => void (async () => { await setMessagesMuted(deps, muted); await reload(); })()} />}
          onShare={onShare}
          onPause={(paused) => void (async () => { await setRunPaused(deps, paused, Date.now()); await reload(); })()}
          onFinish={confirmFinish}
          onInfo={() => setSheet('info')}
          onSignedOut={onSignedOut}
        />
        <Sheet open={sheet === 'info'} onClose={() => setSheet('none')} title="Ghi và gửi vị trí">
          <InfoRows
            rows={[
              { k: 'GPS', v: lostAt.gpsLost && lostAt.lostSinceMs !== undefined ? `Mất từ ${hhmm(lostAt.lostSinceMs)}` : state.tracker.lastFix ? 'Đang nhận' : 'Chưa có tín hiệu' },
              { k: 'Ghi vị trí ở nền', v: tracking ? 'Đang bật' : state.stoppedAt !== undefined ? 'Đã dừng' : 'Không ghi! Kiểm tra quyền vị trí' },
              { k: 'Chờ gửi', v: `${state.tracker.pending.length} điểm` },
              { k: 'Gửi lần cuối', v: state.lastUploadAt ? hhmm(state.lastUploadAt) : 'Chưa gửi lần nào' },
              ...((state.tracker.free?.droppedJumps ?? 0) > 0 ? [{ k: 'Bỏ điểm GPS nhảy xa', v: `${state.tracker.free!.droppedJumps} điểm` }] : []),
              ...(state.rejectedSamples > 0 ? [{ k: 'Máy chủ từ chối', v: `${state.rejectedSamples} điểm` }] : []),
              ...(state.tracker.droppedSamples > 0 ? [{ k: 'Đã bỏ vì hàng đợi đầy', v: `${state.tracker.droppedSamples} điểm cũ` }] : []),
            ]}
          />
          <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18, color: colors.mut }}>Quãng đường cộng từ các điểm GPS của điện thoại (nhãn GPS), bỏ điểm sai số trên 30 m, bước dưới 8 m và cú nhảy bất thường. Mất mạng thì điểm xếp hàng trên máy và gửi lại khi có mạng.</Text>
          <Button title="Gửi ngay" tone="soft" disabled={busy} onPress={() => void sendNow()} />
        </Sheet>
      </>
    );
  }

  const startedAt = state.startedAt ?? info.startedAt;

  const now = Date.now();
  const match = state.tracker.match;
  const signal = checkSignal(match, now);
  const progress = routeProgress({
    totalDistanceMeters: info.route.totalDistanceMeters,
    match: { progressMeters: match.progressMeters, hasMatched: match.hasMatched, ...(state.tracker.lastMatch?.confidence ? { confidence: state.tracker.lastMatch.confidence } : {}) },
    signal,
  });
  const text = describeRouteProgress(progress);
  const stopped = state.stoppedAt !== undefined;
  // "Đã qua" only for what the Runner tapped (CONFIRMED); the rest is an estimate from route matching.
  const confirmedAt = state.confirmed ?? {};
  const waiting = new Set((state.checkpointOps ?? []).map((o) => o.checkpointId));
  const views = classifyCheckpoints(
    info.checkpoints.map((c) => (confirmedAt[c.id] !== undefined ? confirmCheckpoint(c, confirmedAt[c.id]!) : c)),
    match.hasMatched ? match.progressMeters : undefined,
  ).filter((v) => v.checkpoint.type !== 'START');

  const total = info.route.totalDistanceMeters;
  const pct = progress.status === 'MATCHED' && total > 0 ? Math.min(1, progress.matchedMeters / total) : 0;
  const gpsLost = signal.gpsLost;
  const stateText = stopped ? 'ĐÃ DỪNG GHI' : gpsLost ? 'MẤT GPS' : 'ĐANG CHẠY';
  const stateColor = stopped ? colors.mut : colors.bad;
  const recordText = tracking ? 'Đang bật' : stopped ? 'Đã dừng' : 'Không ghi!';

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 60, paddingBottom: 130, gap: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4 }}>
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
              {stopped ? <Dot color={stateColor} /> : <Blink color={stateColor} />}
              <Text style={{ fontFamily: fonts.semi, fontSize: 11, letterSpacing: 1.5, color: stateColor }}>{stateText}</Text>
            </View>
            <Text style={{ fontFamily: fonts.display, fontSize: 26, lineHeight: 30, letterSpacing: -0.5, color: colors.ink }} numberOfLines={1} accessibilityRole="header">{info.raceName ?? info.route.name ?? 'Buổi chạy'}</Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.mut }}>
              Bắt đầu {hhmm(startedAt)}
              {state.startedBy === 'AUTO_GPS' ? ' (tự động, theo GPS)' : ''}
              {stopped ? ' · đã dừng ghi' : ''}
            </Text>
          </View>
          <RoundButton label="Chia sẻ cho người thân" tone="sf" size={44} onPress={onShare}>
            <ShareIcon />
          </RoundButton>
        </View>
        {state.startOp ? <Text style={[s.warn, { marginTop: 0 }]}>Chưa báo được máy chủ là race đã bắt đầu (mất mạng?). Vị trí vẫn ghi trên máy và sẽ gửi khi có mạng.</Text> : null}

        <View style={{ borderRadius: 30, backgroundColor: colors.blk, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 18, gap: 16, shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 20, shadowOffset: { width: 0, height: 16 } }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ fontFamily: fonts.medium, fontSize: 11, letterSpacing: 1.3, color: colors.blkmut }}>ĐÃ CHẠY DỌC TUYẾN</Text>
            <SourceTag label="ESTIMATED" onDark />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <Text style={{ fontFamily: fonts.display, fontSize: 76, lineHeight: 88, letterSpacing: -2, color: colors.onblk, fontVariant: ['tabular-nums'] }}>{progress.status === 'MATCHED' ? km(progress.matchedMeters) : '—'}</Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 18, color: colors.blkmut }}>/ {km(total)} km</Text>
          </View>
          <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: 'rgba(255,255,255,0.86)' }}>{text.headline}</Text>
          <View style={{ height: 16, justifyContent: 'center' }}>
            <View style={{ height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.14)' }} />
            <View style={{ position: 'absolute', left: 0, height: 3, borderRadius: 2, backgroundColor: colors.ac, width: `${pct * 100}%` }} />
            {views.map((v) => (
              <View
                key={v.checkpoint.id}
                style={{ position: 'absolute', top: 3, left: `${Math.min(100, (v.checkpoint.distanceMeters / Math.max(total, 1)) * 100)}%`, marginLeft: -5, width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: colors.blk, backgroundColor: v.status === 'CONFIRMED_PASSED' ? colors.ok : v.status === 'ESTIMATED_PASSED' ? colors.ac : 'rgba(255,255,255,0.4)' }}
              />
            ))}
          </View>
        </View>

        {gpsLost ? (
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', paddingVertical: 12, paddingHorizontal: 14, borderRadius: 16, backgroundColor: colors.badbg }}>
            <View style={{ marginTop: 6 }}><Blink color={colors.bad} size={8} /></View>
            <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.ink }}>
              <Text style={{ fontFamily: fonts.bold }}>{signal.lostSinceMs !== undefined ? `Mất GPS từ ${hhmm(signal.lostSinceMs)}.` : 'Mất GPS.'}</Text> {text.gpsLost ?? 'Đang giữ vị trí cuối cùng.'}
            </Text>
          </View>
        ) : null}
        {!tracking && !stopped ? <Text style={[s.warn, { marginTop: 0 }]}>Không ghi vị trí! Mở lại app hoặc kiểm tra quyền vị trí.</Text> : null}

        <Pressable onPress={() => setSheet('info')} accessibilityRole="button" accessibilityHint="Xem chi tiết ghi và gửi vị trí" style={({ pressed }) => ({ flexDirection: 'row', borderRadius: 20, backgroundColor: colors.sf, borderWidth: 1, borderColor: colors.line, overflow: 'hidden', transform: [{ translateY: pressed ? 1 : 0 }] })}>
          {[
            { k: 'GPS', v: gpsLost ? 'Mất tín hiệu' : 'Đang nhận', dot: gpsLost ? colors.bad : colors.ok },
            { k: 'Ghi nền', v: recordText, dot: tracking ? colors.ok : stopped ? colors.mut : colors.bad },
            { k: 'Chờ gửi', v: `${state.tracker.pending.length} mẫu` },
          ].map((c, i) => (
            <View key={c.k} style={{ flex: 1, gap: 4, paddingVertical: 12, paddingHorizontal: 14, borderLeftWidth: i === 0 ? 0 : 1, borderLeftColor: colors.line }}>
              <Text style={{ fontFamily: fonts.body, fontSize: 11, color: colors.mut }}>{c.k}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {c.dot ? <Dot color={c.dot} /> : null}
                <Text style={{ flexShrink: 1, fontFamily: fonts.semi, fontSize: 13.5, color: colors.ink }} numberOfLines={1}>{c.v}</Text>
              </View>
            </View>
          ))}
        </Pressable>

        <MessagesPanel
          messages={state.messages}
          onToggleMute={(muted) => void (async () => { await setMessagesMuted(deps, muted); await reload(); })()}
        />

        {views.length > 0 ? (
          <View style={{ gap: 8, marginTop: 6 }}>
            <SectionTitle style={{ marginBottom: 0, paddingHorizontal: 4 }}>Checkpoint</SectionTitle>
            {views.map((v) => {
              const c = v.checkpoint;
              const done = c.confirmed === true;
              return (
                <Pressable
                  key={c.id}
                  onPress={() => askCheckpoint(c.id, c.name, done)}
                  disabled={stopped}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingRight: 12, paddingLeft: 14, borderRadius: 20, backgroundColor: v.isNext && !done ? 'rgba(205,242,63,0.3)' : colors.sf, borderWidth: v.isNext && !done ? 1.5 : 1, borderColor: v.isNext && !done ? colors.ac : colors.line }}
                >
                  <View style={{ flex: 1, gap: 3 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                      <Text style={{ fontFamily: fonts.display, fontSize: 15, color: colors.mut }}>{km(c.distanceMeters)}</Text>
                      <Text style={{ flex: 1, fontFamily: fonts.semi, fontSize: 15, color: colors.ink }} numberOfLines={1}>{c.name}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.mut }}>
                        {done ? `Đã qua${c.confirmedAt ? ` lúc ${hhmm(c.confirmedAt)}` : ''}${waiting.has(c.id) ? ' (chờ gửi)' : ''}` : v.label}
                        {v.isNext && v.distanceToMeters !== undefined ? ` · còn ${km(v.distanceToMeters)} km` : ''}
                      </Text>
                      {done ? <SourceTag label="CONFIRMED" filled /> : v.status === 'ESTIMATED_PASSED' || (v.isNext && v.distanceToMeters !== undefined) ? <SourceTag label="ESTIMATED" /> : null}
                    </View>
                  </View>
                  {done ? (
                    <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.ok, alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: '#ffffff' }}>✓</Text>
                    </View>
                  ) : (
                    <View style={{ height: 38, paddingHorizontal: 13, borderRadius: 19, borderWidth: 1.5, borderColor: colors.ink, justifyContent: 'center', opacity: stopped ? 0.4 : 1 }}>
                      <Text style={{ fontFamily: fonts.semi, fontSize: 13, color: colors.ink }}>Đã qua?</Text>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {state.problem ? <Text style={[s.err, { marginTop: 0 }]}>{state.problem.message}</Text> : null}
        {state.problem?.kind === 'UNAUTHORIZED' ? <Button title="Đăng nhập lại" tone="ink" onPress={onSignedOut} /> : null}
        {message ? <Text style={[s.warn, { marginTop: 0 }]}>{message}</Text> : null}
        <Text style={{ fontFamily: fonts.body, fontSize: 12, lineHeight: 18, color: colors.mut, paddingHorizontal: 6 }}>Vị trí được tính trên máy bằng GPS (ước tính, không phải xác nhận). Giữ app chạy nền, không vuốt tắt.</Text>
      </ScrollView>

      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 34, backgroundColor: 'rgba(242,241,236,0.96)', borderTopWidth: 1, borderTopColor: colors.line }}>
        <Button title="Gửi ngay" tone="soft" disabled={busy} onPress={() => void sendNow()} style={{ flex: 1 }} />
        <Button title="Kết thúc" tone="bad" busy={busy} onPress={confirmFinish} style={{ flex: 1.3 }} />
      </View>

      <Sheet open={sheet === 'info'} onClose={() => setSheet('none')} title="Ghi và gửi vị trí">
        <InfoRows
          rows={[
            { k: 'GPS', v: gpsLost && signal.lostSinceMs !== undefined ? `Mất từ ${hhmm(signal.lostSinceMs)}` : gpsLost ? 'Mất tín hiệu' : 'Đang nhận' },
            { k: 'Ghi vị trí ở nền', v: tracking ? 'Đang bật' : stopped ? 'Đã dừng' : 'Không ghi! Kiểm tra quyền vị trí' },
            { k: 'Chờ gửi', v: `${state.tracker.pending.length} mẫu` },
            { k: 'Gửi lần cuối', v: state.lastUploadAt ? hhmm(state.lastUploadAt) : 'Chưa gửi lần nào' },
            ...(state.rejectedSamples > 0 ? [{ k: 'Máy chủ từ chối', v: `${state.rejectedSamples} mẫu` }] : []),
            ...(state.tracker.droppedSamples > 0 ? [{ k: 'Đã bỏ vì hàng đợi đầy', v: `${state.tracker.droppedSamples} mẫu cũ` }] : []),
          ]}
        />
        <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18, color: colors.mut }}>Mẫu tiến độ lưu trên máy trước mỗi lần gửi; mất mạng thì xếp hàng và gửi lại khi có mạng.</Text>
      </Sheet>
    </View>
  );
}
