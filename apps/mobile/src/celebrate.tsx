import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Modal, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { colors, fonts } from './theme';
import { Button, Icon } from './ui';

/**
 * "Chúc mừng" when the Runner marks a workout done (owner's decision 16/12/2026, app only). Any screen calls
 * `celebrate(...)`; the one `CelebrationHost` at the app's root shows it. Only the workout's own name and the km
 * written in the plan: no advice of any kind (CLAUDE.md rule 7).
 */
export interface Celebration {
  title: string;
  /** What the plan said ("8 km", "45 phút"), shown as planned, never as measured. */
  planned?: string | undefined;
}

let show: ((c: Celebration) => void) | undefined;

export function celebrate(c: Celebration): void {
  show?.(c);
}

/** Proposed: the card closes on its own after this long. */
const AUTO_CLOSE_MS = 4500;
const PIECES = 22;
const PIECE_COLORS = [colors.ac, colors.ink, colors.gold, '#ffffff'];

/** Bits of paper falling behind the card; none when the phone asks for reduced motion. */
function Confetti({ run }: { run: boolean }) {
  const { width, height } = useWindowDimensions();
  const pieces = useRef(
    Array.from({ length: PIECES }, (_, i) => ({
      x: ((i * 97) % 100) / 100,
      delay: (i % 7) * 90,
      size: 6 + (i % 4) * 2,
      turn: i % 2 ? 1 : -1,
      color: PIECE_COLORS[i % PIECE_COLORS.length]!,
      fall: new Animated.Value(0),
    })),
  ).current;
  useEffect(() => {
    if (!run) return;
    const all = Animated.parallel(
      pieces.map((p) => Animated.timing(p.fall, { toValue: 1, duration: 2200 + p.delay * 4, delay: p.delay, easing: Easing.in(Easing.quad), useNativeDriver: true })),
    );
    all.start();
    return () => {
      all.stop();
      pieces.forEach((p) => p.fall.setValue(0));
    };
  }, [run, pieces]);
  if (!run) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', inset: 0 }}>
      {pieces.map((p, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute',
            left: p.x * width,
            top: -20,
            width: p.size,
            height: p.size * 1.6,
            borderRadius: 2,
            backgroundColor: p.color,
            transform: [
              { translateY: p.fall.interpolate({ inputRange: [0, 1], outputRange: [0, height + 40] }) },
              { rotate: p.fall.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${p.turn * 540}deg`] }) },
            ],
          }}
        />
      ))}
    </View>
  );
}

/** Mounted once at the app's root. */
export function CelebrationHost() {
  const [current, setCurrent] = useState<Celebration>();
  const [still, setStill] = useState(false);
  const pop = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    show = (c) => setCurrent(c);
    void AccessibilityInfo.isReduceMotionEnabled().then(setStill);
    return () => {
      show = undefined;
    };
  }, []);

  useEffect(() => {
    if (!current) return;
    pop.setValue(still ? 1 : 0);
    if (!still) Animated.spring(pop, { toValue: 1, friction: 5, tension: 90, useNativeDriver: true }).start();
    AccessibilityInfo.announceForAccessibility(`Chúc mừng! Bạn đã hoàn thành ${current.title}.`);
    const t = setTimeout(() => setCurrent(undefined), AUTO_CLOSE_MS);
    return () => clearTimeout(t);
  }, [current, still, pop]);

  const close = () => setCurrent(undefined);
  return (
    <Modal visible={!!current} transparent animationType="fade" onRequestClose={close}>
      <Pressable onPress={close} style={{ flex: 1, backgroundColor: 'rgba(11,11,12,0.55)', alignItems: 'center', justifyContent: 'center', padding: 28 }} accessibilityLabel="Đóng">
        <Confetti run={!!current && !still} />
        {current ? (
          <Animated.View
            style={{
              width: '100%',
              maxWidth: 360,
              borderRadius: 30,
              backgroundColor: colors.ac,
              paddingHorizontal: 22,
              paddingTop: 28,
              paddingBottom: 20,
              alignItems: 'center',
              gap: 10,
              opacity: pop,
              transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }],
            }}
          >
            <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: colors.gold }}>
              <Icon name="check" size={44} color={colors.ac} strokeWidth={3} />
            </View>
            <Text style={{ fontFamily: fonts.displayBold, fontSize: 30, letterSpacing: -0.5, color: colors.acInk, marginTop: 6 }} accessibilityRole="header">
              Chúc mừng!
            </Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: colors.acInk, textAlign: 'center' }}>
              Bạn đã hoàn thành <Text style={{ fontFamily: fonts.semi }}>{current.title}</Text>
              {current.planned ? ` · ${current.planned} theo kế hoạch` : ''}.
            </Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: 'rgba(18,19,20,0.7)', textAlign: 'center' }}>Thêm một buổi trên hành trình của bạn.</Text>
            <Button title="Tuyệt!" tone="ink" height={50} onPress={close} style={{ alignSelf: 'stretch', marginTop: 8 }} />
          </Animated.View>
        ) : null}
      </Pressable>
    </Modal>
  );
}
