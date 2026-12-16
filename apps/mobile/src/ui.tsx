import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import { colors, fonts, s } from './theme';
import ArrowDown from 'lucide-react-native/icons/arrow-down';
import ArrowRight from 'lucide-react-native/icons/arrow-right';
import Award from 'lucide-react-native/icons/award';
import Bell from 'lucide-react-native/icons/bell';
import Check from 'lucide-react-native/icons/check';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import Ellipsis from 'lucide-react-native/icons/ellipsis';
import ImageIcon from 'lucide-react-native/icons/image';
import Info from 'lucide-react-native/icons/info';
import Lock from 'lucide-react-native/icons/lock';
import Palette from 'lucide-react-native/icons/palette';
import Pause from 'lucide-react-native/icons/pause';
import PenLine from 'lucide-react-native/icons/pen-line';
import Play from 'lucide-react-native/icons/play';
import Plus from 'lucide-react-native/icons/plus';
import RotateCw from 'lucide-react-native/icons/rotate-cw';
import RouteIcon from 'lucide-react-native/icons/route';
import Scissors from 'lucide-react-native/icons/scissors';
import Share2 from 'lucide-react-native/icons/share-2';
import Trophy from 'lucide-react-native/icons/trophy';

/**
 * Small building blocks of the "RunCheer App" design: icons (Lucide, stroke 2, coloured like the text), round icon
 * buttons, the source tags (ROUTE / GPS / ESTIMATED / CONFIRMED / FILE), chips, the black block, step titles, the
 * main buttons and the bottom sheet.
 */

/** The Lucide icons the app uses (mobile redesign 15/12/2026). */
const ICONS = {
  'arrow-down': ArrowDown,
  'arrow-right': ArrowRight,
  award: Award,
  bell: Bell,
  check: Check,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  ellipsis: Ellipsis,
  image: ImageIcon,
  info: Info,
  lock: Lock,
  palette: Palette,
  pause: Pause,
  'pen-line': PenLine,
  play: Play,
  plus: Plus,
  'rotate-cw': RotateCw,
  route: RouteIcon,
  scissors: Scissors,
  'share-2': Share2,
  trophy: Trophy,
} as const;
export type IconName = keyof typeof ICONS;

/** A Lucide icon: stroke 2, 18–22 px, the colour of the text next to it. */
export function Icon({ name, size = 20, color = colors.ink, strokeWidth = 2 }: { name: IconName; size?: number; color?: string; strokeWidth?: number }) {
  const C = ICONS[name];
  return <C size={size} color={color} strokeWidth={strokeWidth} />;
}

/** Back / open chevron. `size` is the old drawn size (6–10); the icon is about twice that. */
export function Chevron({ dir = 'right', size = 8, color = colors.ink, weight = 2 }: { dir?: 'left' | 'right'; size?: number; color?: string; weight?: number }) {
  return <Icon name={dir === 'left' ? 'chevron-left' : 'chevron-right'} size={Math.round(size * 2.2)} color={color} strokeWidth={weight} />;
}

/** "Share". */
export function ShareIcon({ color = colors.ink }: { color?: string }) {
  return <Icon name="share-2" size={19} color={color} />;
}

/** A small padlock: "not open yet". */
export function LockIcon({ color = colors.mut }: { color?: string }) {
  return <Icon name="lock" size={13} color={color} strokeWidth={2.2} />;
}

type ChipTone = 'ac' | 'ink' | 'sf2' | 'onBlack';
const CHIPS: Record<ChipTone, { bg: string; fg: string }> = {
  ac: { bg: colors.ac, fg: colors.acInk },
  ink: { bg: colors.ink, fg: colors.bg },
  sf2: { bg: colors.sf2, fg: colors.ink },
  onBlack: { bg: 'rgba(255,255,255,0.1)', fg: colors.onblk },
};

/** Small pill in capitals, slightly spaced ("CÒN 12 NGÀY", "PR"). Pressable when `onPress` is given. */
export function Chip({ text, tone = 'sf2', icon, onPress, label }: { text: string; tone?: ChipTone; icon?: IconName; onPress?: () => void; label?: string }) {
  const t = CHIPS[tone];
  const body = (
    <>
      {icon ? <Icon name={icon} size={15} color={t.fg} strokeWidth={2.4} /> : null}
      <Text style={{ fontFamily: fonts.semi, fontSize: 11.5, letterSpacing: 0.9, textTransform: 'uppercase', color: t.fg }}>{text}</Text>
    </>
  );
  const box: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingHorizontal: 12, borderRadius: 15, backgroundColor: t.bg, alignSelf: 'flex-start' };
  if (!onPress) return <View style={box} accessibilityLabel={label}>{body}</View>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label ?? text} hitSlop={6} style={({ pressed }) => [box, { opacity: pressed ? 0.75 : 1 }]}>
      {body}
    </Pressable>
  );
}

/**
 * The black block for a screen's main figures: faint diagonal stripes and a lime slash cut at the top left edge,
 * like a race bib. Children sit above the stripes.
 */
export function BlackBlock({ children, style, slash = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; slash?: boolean }) {
  return (
    <View style={[{ backgroundColor: colors.blk, borderRadius: 26, overflow: 'hidden' }, style]}>
      <View pointerEvents="none" style={{ position: 'absolute', left: -300, top: -300, width: 1200, height: 1200, flexDirection: 'row', gap: 26, transform: [{ rotate: '22deg' }] }}>
        {Array.from({ length: 42 }, (_, i) => (
          <View key={i} style={{ width: 2, height: '100%', backgroundColor: 'rgba(205,242,63,0.05)' }} />
        ))}
      </View>
      {slash ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 18, top: 0, flexDirection: 'row' }}>
          <View style={{ width: 78, height: 5, backgroundColor: colors.ac }} />
          <View style={{ width: 0, height: 0, borderTopWidth: 5, borderTopColor: colors.ac, borderRightWidth: 8, borderRightColor: 'transparent' }} />
        </View>
      ) : null}
      {children}
    </View>
  );
}

type Tone = 'sf' | 'sf2' | 'glass' | 'glassDark' | 'onBlack';
const TONES: Record<Tone, ViewStyle> = {
  sf: { backgroundColor: colors.sf, borderWidth: 1, borderColor: colors.line },
  sf2: { backgroundColor: colors.sf2 },
  glass: { backgroundColor: 'rgba(242,241,236,0.88)', shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } },
  glassDark: { backgroundColor: 'rgba(255,255,255,0.22)' },
  onBlack: { backgroundColor: 'rgba(255,255,255,0.1)' },
};

/** Round 42–44 px button holding an icon. */
export function RoundButton({ onPress, label, tone = 'sf2', size = 42, children, disabled }: { onPress: () => void; label: string; tone?: Tone; size?: number; children: ReactNode; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }, TONES[tone]]}
    >
      {children}
    </Pressable>
  );
}

export function BackButton({ onPress, tone = 'sf2' }: { onPress: () => void; tone?: Tone }) {
  const light = tone === 'glassDark' || tone === 'onBlack';
  return (
    <RoundButton onPress={onPress} label="Quay lại" tone={tone} size={tone === 'sf2' ? 42 : 44}>
      <Chevron dir="left" size={10} weight={2.2} color={light ? '#ffffff' : colors.ink} />
    </RoundButton>
  );
}

/**
 * Where a figure comes from (CLAUDE.md rule 2). Solid border for figures from the file or confirmed by the Runner,
 * dashed for estimates.
 */
/** `text` replaces the shown words (FILE · Garmin); the label still decides the look. */
export function SourceTag({ label, onDark, filled, text }: { label: 'ROUTE' | 'GPS' | 'ESTIMATED' | 'CONFIRMED' | 'FILE'; onDark?: boolean; filled?: boolean; text?: string }) {
  const color = filled ? '#ffffff' : onDark ? colors.blkmut : colors.mut;
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        paddingHorizontal: 6,
        paddingVertical: 3,
        borderRadius: 6,
        borderWidth: 1,
        borderStyle: label === 'ESTIMATED' ? 'dashed' : 'solid',
        borderColor: filled ? colors.ok : color,
        backgroundColor: filled ? colors.ok : 'transparent',
      }}
    >
      <Text style={{ fontFamily: fonts.semi, fontSize: 9.5, lineHeight: 11, letterSpacing: 1, color }}>{text ?? label}</Text>
    </View>
  );
}

/** "01  Tuyến": the numbered steps of a form whose order matters. */
export function StepTitle({ n, title }: { n: number; title: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, paddingHorizontal: 2, marginBottom: 10 }}>
      <Text style={{ fontFamily: fonts.display, fontSize: 13, color: colors.acTx }}>{String(n).padStart(2, '0')}</Text>
      <Text style={{ fontFamily: fonts.semi, fontSize: 16, color: colors.ink }}>{title}</Text>
    </View>
  );
}

export function SectionTitle({ children, count, style }: { children: ReactNode; count?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'baseline', gap: 6, marginBottom: 10 }, style]}>
      <Text style={{ fontFamily: fonts.display, fontSize: 20, letterSpacing: -0.3, color: colors.ink }}>{children}</Text>
      {count !== undefined ? <Text style={{ fontFamily: fonts.body, fontSize: 20, color: colors.mut }}>{count}</Text> : null}
    </View>
  );
}

type BtnTone = 'accent' | 'ink' | 'bad' | 'soft' | 'inkOnAccent';
const BTN: Record<BtnTone, { bg: string; fg: string }> = {
  accent: { bg: colors.ac, fg: colors.acInk },
  ink: { bg: colors.ink, fg: colors.bg },
  bad: { bg: colors.bad, fg: '#ffffff' },
  soft: { bg: colors.sf2, fg: colors.ink },
  inkOnAccent: { bg: colors.acInk, fg: colors.ac },
};

/** The main buttons: 56 px, rounded 18, a spinner while busy. */
export function Button({ title, onPress, tone = 'accent', busy, disabled, style, height = 56, icon }: { title: string; onPress: () => void; tone?: BtnTone; busy?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>; height?: number; icon?: IconName }) {
  const t = BTN[tone];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      style={({ pressed }) => [
        { height, borderRadius: height >= 54 ? 18 : 15, backgroundColor: t.bg, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, opacity: disabled ? 0.4 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
        tone === 'bad' ? { shadowColor: colors.bad, shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 8 } } : null,
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={t.fg} size="small" /> : icon ? <Icon name={icon} size={18} color={t.fg} /> : null}
      <Text style={{ color: t.fg, fontFamily: fonts.semi, fontSize: height >= 54 ? 16 : 14.5 }}>{title}</Text>
    </Pressable>
  );
}

/** A white rounded surface with a hairline edge. */
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ backgroundColor: colors.sf, borderRadius: 22, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }, style]}>{children}</View>;
}

/** Key/value rows inside a card (sheets "Vì sao chưa bắt đầu", "Ghi và gửi vị trí"). */
export function InfoRows({ rows }: { rows: Array<{ k: string; v: string }> }) {
  return (
    <Card style={{ borderRadius: 18 }}>
      {rows.map((r, i) => (
        <View key={r.k} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: colors.line }}>
          <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.mut }}>{r.k}</Text>
          <Text style={{ flexShrink: 1, fontFamily: fonts.semi, fontSize: 13, color: colors.ink, textAlign: 'right' }}>{r.v}</Text>
        </View>
      ))}
    </Card>
  );
}

/** Bottom sheet: dims the screen, slides up, closes on a tap outside. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  const y = useRef(new Animated.Value(400)).current;
  useEffect(() => {
    if (open) {
      y.setValue(400);
      Animated.spring(y, { toValue: 0, useNativeDriver: true, damping: 22, stiffness: 220, mass: 0.8 }).start();
    }
  }, [open, y]);
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.4)' }} onPress={onClose} accessibilityLabel="Đóng" />
        <Animated.View style={{ maxHeight: '86%', backgroundColor: colors.bg, borderTopLeftRadius: 32, borderTopRightRadius: 32, transform: [{ translateY: y }] }}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 40, gap: 14 }}>
            <View style={{ alignSelf: 'center', width: 40, height: 5, borderRadius: 5, backgroundColor: colors.line, marginBottom: 4 }} />
            {title ? <Text style={{ fontFamily: fonts.display, fontSize: 24, letterSpacing: -0.4, color: colors.ink }}>{title}</Text> : null}
            {children}
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Coloured dot used for states (GPS, link, race). */
export function Dot({ color, size = 7 }: { color: string; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />;
}

/** Dashed "add" button: pick a file, nothing chosen yet. */
export function DashedButton({ onPress, title, sub, big }: { onPress: () => void; title: string; sub?: string; big?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({ alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: big ? 26 : 16, paddingHorizontal: 16, borderRadius: big ? 22 : 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: pressed ? colors.ink : 'rgba(18,19,20,0.28)', backgroundColor: pressed ? colors.sf : 'transparent' })}
    >
      {big ? (
        <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: colors.ac, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.medium, fontSize: 24, lineHeight: 28, color: colors.acInk }}>+</Text>
        </View>
      ) : null}
      <Text style={{ fontFamily: fonts.semi, fontSize: 15, color: colors.ink }}>{title}</Text>
      {sub ? <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.mut }}>{sub}</Text> : null}
    </Pressable>
  );
}

/** Labelled text box; the edge turns ink while typing. */
export function Field({ label, hint, ...input }: { label?: string; hint?: string } & TextInputProps) {
  const [focus, setFocus] = useState(false);
  return (
    <View>
      {label ? (
        <Text style={[s.label, { marginTop: 0 }]}>
          {label}
          {hint ? <Text style={{ color: colors.mut, fontFamily: fonts.body }}> · {hint}</Text> : null}
        </Text>
      ) : null}
      <TextInput
        placeholderTextColor={colors.mut}
        {...input}
        style={[s.input, focus && s.inputFocus, input.style]}
        onFocus={(e) => {
          setFocus(true);
          input.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocus(false);
          input.onBlur?.(e);
        }}
      />
    </View>
  );
}
