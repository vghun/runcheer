import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import { colors, fonts, s } from './theme';

/**
 * Small building blocks of the "RunCheer App" design, drawn with plain Views (no SVG library, so no native rebuild):
 * round icon buttons, chevrons, the source tags (ROUTE / GPS / ESTIMATED / CONFIRMED), step titles, the main
 * buttons and the bottom sheet.
 */

/** A chevron drawn from two borders of a turned square. */
export function Chevron({ dir = 'right', size = 8, color = colors.ink, weight = 2 }: { dir?: 'left' | 'right'; size?: number; color?: string; weight?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderColor: color,
        borderLeftWidth: dir === 'left' ? weight : 0,
        borderBottomWidth: dir === 'left' ? weight : 0,
        borderRightWidth: dir === 'right' ? weight : 0,
        borderTopWidth: dir === 'right' ? weight : 0,
        borderRadius: 1,
        transform: [{ rotate: '45deg' }],
        marginLeft: dir === 'left' ? size / 3 : 0,
        marginRight: dir === 'right' ? size / 3 : 0,
      }}
    />
  );
}

/** Arrow out of a tray: "share". */
export function ShareIcon({ color = colors.ink }: { color?: string }) {
  return (
    <View style={{ width: 16, height: 17, alignItems: 'center' }}>
      <View style={{ position: 'absolute', top: 1, width: 7, height: 7, borderColor: color, borderLeftWidth: 1.8, borderTopWidth: 1.8, transform: [{ rotate: '45deg' }] }} />
      <View style={{ position: 'absolute', top: 1, width: 1.8, height: 10, backgroundColor: color, borderRadius: 1 }} />
      <View style={{ position: 'absolute', bottom: 0, width: 14, height: 8, borderColor: color, borderWidth: 1.8, borderTopWidth: 0, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 }} />
    </View>
  );
}

/** A small padlock: "not open yet". */
export function LockIcon({ color = colors.mut }: { color?: string }) {
  return (
    <View style={{ width: 10, height: 12, alignItems: 'center' }}>
      <View style={{ width: 7, height: 6, borderColor: color, borderWidth: 1.6, borderBottomWidth: 0, borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />
      <View style={{ width: 10, height: 7, borderRadius: 2, borderWidth: 1.6, borderColor: color }} />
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
export function Button({ title, onPress, tone = 'accent', busy, disabled, style, height = 56 }: { title: string; onPress: () => void; tone?: BtnTone; busy?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>; height?: number }) {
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
      {busy ? <ActivityIndicator color={t.fg} size="small" /> : null}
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
