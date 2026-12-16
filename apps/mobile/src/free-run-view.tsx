import { checkSignal, freeCurrentPace, freeMovingSeconds, freePause } from '@runcheer/geo-core';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Pressable, ScrollView, Text, View } from 'react-native';
import { useRef } from 'react';
import type { RunInfo, RunState } from './engine/types';
import { colors, fonts, s } from './theme';
import { Button, Dot, Icon, RoundButton, ShareIcon, SourceTag } from './ui';

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const km = (m: number) => (m / 1000).toFixed(2).replace('.', ',');
const two = (n: number) => String(n).padStart(2, '0');
/** 1:05:09 or 25:09. */
export const clockOf = (seconds: number) => {
  const t = Math.max(0, Math.floor(seconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  return h > 0 ? `${h}:${two(m)}:${two(t % 60)}` : `${m}:${two(t % 60)}`;
};
/** 5:33 (per km). */
const paceOf = (secondsPerKm?: number) => (secondsPerKm === undefined || !Number.isFinite(secondsPerKm) || secondsPerKm > 3600 ? '—' : `${Math.floor(secondsPerKm / 60)}:${two(Math.round(secondsPerKm % 60) % 60)}`);

function Blink({ color, size = 7 }: { color: string; size?: number }) {
  const o = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([Animated.timing(o, { toValue: 0.25, duration: 700, useNativeDriver: true }), Animated.timing(o, { toValue: 1, duration: 700, useNativeDriver: true })]));
    loop.start();
    return () => loop.stop();
  }, [o]);
  return <Animated.View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, opacity: o }} />;
}

function Stat({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={{ fontFamily: fonts.medium, fontSize: 11, letterSpacing: 1.1, color: colors.blkmut }}>{label}</Text>
      <Text style={{ fontFamily: fonts.numBold, fontSize: 28, lineHeight: 34, letterSpacing: -0.6, color: colors.onblk, fontVariant: ['tabular-nums'] }}>
        {value}
        {unit ? <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.blkmut }}> {unit}</Text> : null}
      </Text>
    </View>
  );
}

/**
 * The run screen of a free run ("Chạy ngay", owner's decision 16/12/2026): no route, so the numbers are the phone's GPS
 * distance, the moving time (pauses left out) and the pace. Label GPS. Spectators follow it live through a share link.
 */
export function FreeRunView({
  info,
  state,
  tracking,
  busy,
  message,
  messages,
  onShare,
  onPause,
  onFinish,
  onInfo,
  onSignedOut,
}: {
  info: RunInfo;
  state: RunState;
  tracking: boolean;
  busy: boolean;
  message?: string;
  messages: ReactNode;
  onShare: () => void;
  onPause: (paused: boolean) => void;
  onFinish: () => void;
  onInfo: () => void;
  onSignedOut: () => void;
}) {
  // The clock moves every second, between the saves of the background task.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const free = state.tracker.free;
  const stopped = state.stoppedAt !== undefined;
  const at = stopped ? state.stoppedAt! : now;
  const startedAt = state.startedAt ?? info.startedAt;
  const signal = checkSignal(state.tracker.match, at);
  const pause = free ? freePause(free, at) : undefined;
  const moving = free ? freeMovingSeconds(free, at) : 0;
  const meters = free?.distanceMeters ?? 0;
  const avg = meters >= 100 && moving > 0 ? (moving / meters) * 1000 : undefined;
  const current = free ? freeCurrentPace(free, at) : undefined;
  const noFix = state.tracker.lastFix === undefined;

  const stateText = stopped ? 'ĐÃ DỪNG GHI' : pause === 'MANUAL' ? 'TẠM DỪNG' : signal.gpsLost ? 'MẤT GPS' : noFix ? 'ĐANG TÌM GPS' : pause === 'AUTO' ? 'TỰ TẠM DỪNG · ĐỨNG YÊN' : 'ĐANG CHẠY';
  const live = !stopped && pause === undefined && !signal.gpsLost && !noFix;
  const stateColor = live ? colors.bad : colors.blkmut;

  return (
    <View style={{ flex: 1, backgroundColor: colors.blk }}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 150, gap: 18 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
              {live ? <Blink color={stateColor} /> : <Dot color={stateColor} />}
              <Text style={{ fontFamily: fonts.semi, fontSize: 11, letterSpacing: 1.5, color: live ? '#ff8a8e' : colors.blkmut }}>{stateText}</Text>
            </View>
            <Text style={{ fontFamily: fonts.display, fontSize: 24, lineHeight: 30, letterSpacing: -0.4, color: colors.onblk }} numberOfLines={1} accessibilityRole="header">{info.raceName ?? 'Buổi chạy'}</Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.blkmut }}>Bắt đầu {hhmm(startedAt)} · không có tuyến</Text>
          </View>
          <RoundButton label="Chia sẻ cho người thân" tone="onBlack" size={44} onPress={onShare}>
            <ShareIcon color="#ffffff" />
          </RoundButton>
        </View>

        <View style={{ alignItems: 'center', paddingVertical: 8 }} accessible accessibilityLabel={`Quãng đường ${km(meters)} ki lô mét, đo bằng GPS`}>
          <Text style={{ fontFamily: fonts.numBold, fontSize: 96, lineHeight: 106, letterSpacing: -3, color: pause ? colors.blkmut : colors.onblk, fontVariant: ['tabular-nums'] }}>{km(meters)}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: colors.blkmut }}>km</Text>
            <SourceTag label="GPS" onDark />
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 12, paddingVertical: 16, paddingHorizontal: 18, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' }}>
          <Stat label="THỜI GIAN" value={clockOf(moving)} />
          <Stat label="PACE TB" value={paceOf(avg)} unit="/km" />
          <Stat label="HIỆN TẠI" value={paceOf(current)} unit="/km" />
        </View>
        <Text style={{ fontFamily: fonts.body, fontSize: 12, lineHeight: 18, color: colors.blkmut, marginTop: -8, paddingHorizontal: 4 }}>
          Thời gian di chuyển: không tính lúc tạm dừng hay đứng yên từ 10 giây. Pace hiện tại tính trong 1 phút gần nhất.
        </Text>

        {signal.gpsLost ? (
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', paddingVertical: 12, paddingHorizontal: 14, borderRadius: 16, backgroundColor: 'rgba(224,56,62,0.16)' }}>
            <View style={{ marginTop: 6 }}><Blink color={colors.bad} size={8} /></View>
            <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.onblk }}>
              <Text style={{ fontFamily: fonts.bold }}>{signal.lostSinceMs !== undefined ? `Mất GPS từ ${hhmm(signal.lostSinceMs)}.` : 'Mất GPS.'}</Text> Khi có lại, đoạn mất được tính theo đường thẳng và km đó ghi "không đủ dữ liệu".
            </Text>
          </View>
        ) : null}
        {!tracking && !stopped ? <Text style={[s.warn, { marginTop: 0 }]}>Không ghi vị trí! Mở lại app hoặc kiểm tra quyền vị trí.</Text> : null}
        {state.startOp && !stopped ? (
          <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 19, color: colors.blkmut, paddingHorizontal: 4 }}>Chưa báo được máy chủ (mất mạng?). Vẫn ghi trên máy, có mạng sẽ gửi; người thân chưa thấy buổi chạy này.</Text>
        ) : null}

        <Pressable onPress={onInfo} accessibilityRole="button" accessibilityHint="Xem chi tiết ghi và gửi vị trí" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 16, backgroundColor: pressed ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.04)' })}>
          <Dot color={tracking ? colors.ok : stopped ? colors.mut : colors.bad} size={8} />
          <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 13, color: colors.blkmut }} numberOfLines={1}>
            {tracking ? 'Đang ghi vị trí ở nền' : stopped ? 'Đã dừng ghi' : 'Không ghi vị trí!'} · chờ gửi {state.tracker.pending.length} điểm
          </Text>
          <Icon name="info" size={18} color={colors.blkmut} />
        </Pressable>

        <View style={{ borderRadius: 22, backgroundColor: colors.bg, padding: 2 }}>{messages}</View>

        {state.problem ? <Text style={[s.err, { marginTop: 0 }]}>{state.problem.message}</Text> : null}
        {state.problem?.kind === 'UNAUTHORIZED' ? <Button title="Đăng nhập lại" onPress={onSignedOut} /> : null}
        {message ? <Text style={[s.warn, { marginTop: 0 }]}>{message}</Text> : null}
      </ScrollView>

      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 10, paddingHorizontal: 18, paddingTop: 14, paddingBottom: 34, backgroundColor: 'rgba(11,11,12,0.96)', borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)' }}>
        {stopped ? null : (
          <Pressable
            onPress={() => onPause(pause !== 'MANUAL')}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={pause === 'MANUAL' ? 'Tiếp tục' : 'Tạm dừng'}
            style={({ pressed }) => ({ flex: 1, height: 56, borderRadius: 28, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: pause === 'MANUAL' ? colors.ac : 'rgba(255,255,255,0.12)', opacity: pressed ? 0.8 : 1 })}
          >
            <Icon name={pause === 'MANUAL' ? 'play' : 'pause'} size={20} color={pause === 'MANUAL' ? colors.acInk : '#ffffff'} />
            <Text style={{ fontFamily: fonts.semi, fontSize: 16, color: pause === 'MANUAL' ? colors.acInk : '#ffffff' }}>{pause === 'MANUAL' ? 'Tiếp tục' : 'Tạm dừng'}</Text>
          </Pressable>
        )}
        <Pressable
          onPress={onFinish}
          disabled={busy}
          accessibilityRole="button"
          style={({ pressed }) => ({ flex: 1, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bad, opacity: pressed || busy ? 0.8 : 1 })}
        >
          {busy ? <ActivityIndicator color="#ffffff" /> : <Text style={{ fontFamily: fonts.semi, fontSize: 16, color: '#ffffff' }}>Kết thúc</Text>}
        </Pressable>
      </View>
    </View>
  );
}
