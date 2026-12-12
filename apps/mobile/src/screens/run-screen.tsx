import { checkSignal, classifyCheckpoints, confirmCheckpoint, describeRouteProgress, routeProgress } from '@runcheer/geo-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text } from 'react-native';
import { httpUploader } from '../api';
import { finishRun, flush, setCheckpointConfirmed, startNow } from '../engine/run-engine';
import { localNotifier } from '../notifications';
import type { RunInfo, RunState } from '../engine/types';
import { isTracking, stopTracking } from '../location';
import { clearRun, runStore } from '../storage';
import { Brand } from '../brand';
import { PHOTOS, PhotoBanner } from '../photos';
import { colors, fonts, s } from '../theme';

const deps = { store: runStore, uploader: httpUploader, notifier: localNotifier };
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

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

function StartCheckCard({ check }: { check: NonNullable<RunState['startCheck']> }) {
  const d = check.detail;
  return (
    <Text style={s.card}>
      <Text style={{ color: colors.text, fontFamily: fonts.bold }}>Vì sao chưa bắt đầu{'\n'}</Text>
      <Text style={{ color: colors.muted }}>
        {waitReason(check)}
        {d ? `\n\nĐiểm GPS lúc ${hhmm(d.time)} [GPS]` : ''}
        {d ? `\n· Cách điểm đầu tuyến: ${Math.round(d.distanceToStartMeters)} m (cần ≤ 60 m)` : ''}
        {d?.accuracyMeters !== undefined ? `\n· Sai số GPS: ±${Math.round(d.accuracyMeters)} m (cần ≤ 50 m)` : ''}
        {d?.progressMeters !== undefined ? `\n· Đã đi dọc tuyến từ vạch: ${Math.round(d.progressMeters)} m (cần ≥ 50 m) [ước tính]` : ''}
        {d?.confidence ? `\n· Độ tin cậy khớp tuyến: ${CONFIDENCE_TEXT[d.confidence]}` : ''}
      </Text>
    </Text>
  );
}

export function RunScreen({ onClosed, onShare, onSignedOut }: { onClosed: () => void; onShare: () => void; onSignedOut: () => void }) {
  const [info, setInfo] = useState<RunInfo>();
  const [state, setState] = useState<RunState>();
  const [tracking, setTracking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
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

  async function finish() {
    busyRef.current = true;
    setBusy(true);
    setMessage(undefined);
    await stopTracking();
    const res = await finishRun(deps, Date.now());
    busyRef.current = false;
    setBusy(false);
    if (res?.done) {
      await clearRun();
      return onClosed();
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
    Alert.alert('Kết thúc buổi chạy?', 'Điện thoại sẽ ngừng ghi vị trí và báo cho người thân là buổi chạy đã xong.', [
      { text: 'Tiếp tục chạy', style: 'cancel' },
      { text: 'Kết thúc', style: 'destructive', onPress: () => void finish() },
    ]);
  }

  if (!info || !state) return <ActivityIndicator style={{ flex: 1 }} color={colors.accent} />;

  // FR-063 "Sẵn sàng": GPS is on, the race starts when the Runner leaves the line after the scheduled time.
  if (state.phase === 'ARMED' && info.race) {
    const watch = state.startWatch;
    const autoFrom = info.race.scheduledStartAt - 10 * 60_000;
    return (
      <ScrollView style={s.screen}>
        <Brand />
        <PhotoBanner photo={PHOTOS.shoesShadow} caption="Sẵn sàng" height={160} />
        <Text style={s.h1}>{info.raceName ?? 'Race'}</Text>
        <Text style={s.p}>Sẵn sàng · xuất phát dự kiến {hhmm(info.race.scheduledStartAt)}</Text>
        <Text style={[s.card, s.band]}>
          <Text style={[s.big, { color: colors.onInk }]}>Chờ xuất phát{'\n'}</Text>
          <Text style={{ color: colors.nightMuted }}>
            {watch?.lastAtLineTime !== undefined
              ? `Đã thấy bạn ở vạch xuất phát lúc ${hhmm(watch.lastAtLineTime)}.`
              : 'Chưa thấy bạn ở vạch xuất phát (trong khoảng 60 m quanh điểm đầu tuyến).'}
            {'\n'}Race tự bắt đầu khi bạn rời vạch và đi được khoảng 50 m dọc tuyến, từ {hhmm(autoFrom)}. Cứ bấm start trên đồng hồ như bình thường.
          </Text>
        </Text>
        {state.startCheck ? <StartCheckCard check={state.startCheck} /> : null}
        <Text style={s.card}>
          <Text style={{ color: tracking ? colors.ok : colors.danger }}>{tracking ? '● Đang ghi vị trí ở nền' : '● Không ghi vị trí! Kiểm tra quyền vị trí'}{'\n'}</Text>
          <Text style={{ color: colors.muted }}>{watch?.lastFixTime !== undefined ? `Tín hiệu GPS cuối lúc ${hhmm(watch.lastFixTime)}` : 'Chưa có tín hiệu GPS'}</Text>
        </Text>
        {message ? <Text style={s.warn}>{message}</Text> : null}
        <Pressable style={[s.btn, s.btnGhost]} onPress={onShare}>
          <Text style={s.btnGhostText}>Chia sẻ cho người thân</Text>
        </Pressable>
        <Pressable style={[s.btn, busy && { opacity: 0.6 }]} disabled={busy} onPress={confirmStartNow}>
          <Text style={s.btnText}>Bắt đầu ngay</Text>
        </Pressable>
        <Pressable style={[s.btn, s.btnGhost, busy && { opacity: 0.6 }]} disabled={busy} onPress={confirmCancelReady}>
          <Text style={s.btnGhostText}>Huỷ "Sẵn sàng"</Text>
        </Pressable>
        <Text style={[s.p, { marginTop: 16, marginBottom: 40 }]}>Giữ app chạy nền, không vuốt tắt. Khi race bắt đầu, điện thoại (và Apple Watch khi iPhone khoá) sẽ có thông báo.</Text>
      </ScrollView>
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

  return (
    <ScrollView style={s.screen}>
      <Brand />
      <Text style={s.h1}>{info.raceName ?? info.route.name ?? 'Buổi chạy'}</Text>
      <Text style={s.p}>
        Bắt đầu {hhmm(startedAt)}
        {state.startedBy === 'AUTO_GPS' ? ' (tự động, theo GPS)' : ''}
        {stopped ? ' · đã dừng ghi' : ''}
      </Text>
      {state.startOp ? <Text style={s.warn}>Chưa báo được máy chủ là race đã bắt đầu (mất mạng?). Vị trí vẫn ghi trên máy và sẽ gửi khi có mạng.</Text> : null}

      <Text style={[s.card, s.band]}>
        <Text style={[s.big, { color: colors.onInk }]}>{progress.status === 'MATCHED' ? `${(progress.matchedMeters / 1000).toFixed(2).replace('.', ',')} km\n` : '— km\n'}</Text>
        <Text style={{ color: colors.nightMuted }}>{text.headline}</Text>
      </Text>
      {text.gpsLost ? <Text style={s.warn}>{text.gpsLost}</Text> : null}

      <Text style={s.card}>
        <Text style={{ color: signal.gpsLost ? colors.danger : colors.ok }}>{signal.gpsLost && signal.lostSinceMs !== undefined ? `● Mất GPS từ ${hhmm(signal.lostSinceMs)}` : '● GPS đang nhận'}{'\n'}</Text>
        <Text style={{ color: colors.muted }}>
          {tracking ? 'Đang ghi vị trí ở nền' : stopped ? 'Đã dừng ghi vị trí' : 'Không ghi vị trí! Mở lại app hoặc kiểm tra quyền vị trí'}{'\n'}
          Chờ gửi: {state.tracker.pending.length} mẫu{'\n'}
          {state.lastUploadAt ? `Gửi lần cuối ${hhmm(state.lastUploadAt)}` : 'Chưa gửi lần nào'}
          {state.rejectedSamples > 0 ? `\nMáy chủ từ chối ${state.rejectedSamples} mẫu` : ''}
          {state.tracker.droppedSamples > 0 ? `\nĐã bỏ ${state.tracker.droppedSamples} mẫu cũ vì hàng đợi đầy` : ''}
        </Text>
      </Text>

      {views.length > 0 ? (
        <>
          <Text style={[s.label, { marginTop: 20 }]}>CHECKPOINT</Text>
          {views.map((v) => {
            const c = v.checkpoint;
            const done = c.confirmed === true;
            return (
              <Pressable key={c.id} style={[s.card, { marginTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]} onPress={() => askCheckpoint(c.id, c.name, done)} disabled={stopped}>
                <Text style={{ flex: 1, paddingRight: 10, fontFamily: fonts.body }}>
                  <Text style={{ color: colors.text, fontFamily: fonts.semi }}>{c.name}{'\n'}</Text>
                  <Text style={{ color: colors.muted, fontSize: 12 }}>
                    {(c.distanceMeters / 1000).toFixed(2).replace('.', ',')} km · {done ? `Đã qua${c.confirmedAt ? ` lúc ${hhmm(c.confirmedAt)}` : ''}${waiting.has(c.id) ? ' (chờ gửi)' : ''}` : v.label}
                    {v.isNext && v.distanceToMeters !== undefined ? ` · còn ${(v.distanceToMeters / 1000).toFixed(2).replace('.', ',')} km (ước tính)` : ''}
                  </Text>
                </Text>
                <Text style={{ color: done ? colors.ok : colors.accent, fontFamily: fonts.bold }}>{done ? '✓' : 'Đã qua?'}</Text>
              </Pressable>
            );
          })}
        </>
      ) : null}

      {state.problem ? <Text style={s.err}>{state.problem.message}</Text> : null}
      {state.problem?.kind === 'UNAUTHORIZED' ? (
        <Pressable style={[s.btn, s.btnGhost]} onPress={onSignedOut}><Text style={s.btnGhostText}>Đăng nhập lại</Text></Pressable>
      ) : null}
      {message ? <Text style={s.warn}>{message}</Text> : null}

      <Pressable style={[s.btn, s.btnGhost]} onPress={onShare}>
        <Text style={s.btnGhostText}>Chia sẻ cho người thân</Text>
      </Pressable>
      <Pressable style={[s.btn, s.btnGhost, busy && { opacity: 0.6 }]} disabled={busy} onPress={() => void sendNow()}>
        <Text style={s.btnGhostText}>Gửi ngay</Text>
      </Pressable>
      <Pressable style={[s.btn, s.btnRed, busy && { opacity: 0.6 }]} disabled={busy} onPress={confirmFinish}>
        {busy ? <ActivityIndicator color={colors.onInk} /> : <Text style={s.btnText}>Kết thúc buổi chạy</Text>}
      </Pressable>
      <Text style={[s.p, { marginTop: 16, marginBottom: 40 }]}>Vị trí trên bản đồ được tính trên máy bằng GPS (ước tính, không phải xác nhận). Giữ app chạy nền, không vuốt tắt.</Text>
    </ScrollView>
  );
}
