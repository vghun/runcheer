import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { addDays, formatDay, formatTime, localMidnight, stepDay, stepHour, stepMinute, type StartPick } from './race-time';
import { colors, fonts } from './theme';

/** Common start times of road races in Vietnam; the steppers cover everything else. */
const QUICK_TIMES = [
  { hour: 4, minute: 30 },
  { hour: 5, minute: 0 },
  { hour: 5, minute: 30 },
  { hour: 6, minute: 0 },
];

/** Square 40–44 px button of a stepper (‹ ›, − +). */
export function StepButton({ text, onPress, label, disabled, size = 44 }: { text: string; onPress: () => void; label: string; disabled?: boolean; size?: number }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      style={({ pressed }) => ({ width: size, height: size, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? colors.ac : colors.sf2, opacity: disabled ? 0.35 : 1, transform: [{ scale: pressed ? 0.93 : 1 }] })}
    >
      <Text style={{ fontFamily: fonts.medium, fontSize: 20, lineHeight: 24, color: colors.ink }}>{text}</Text>
    </Pressable>
  );
}

export function Chip({ text, on, onPress, grow }: { text: string; on: boolean; onPress: () => void; grow?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={({ pressed }) => ({ height: grow ? 40 : 38, flex: grow ? 1 : undefined, paddingHorizontal: grow ? 4 : 16, borderRadius: grow ? 13 : 19, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.ink : colors.sf2, transform: [{ scale: pressed ? 0.95 : 1 }] })}
    >
      <Text style={{ fontFamily: fonts.semi, fontSize: grow ? 14 : 13, color: on ? colors.bg : colors.ink }}>{text}</Text>
    </Pressable>
  );
}

const box = { flexDirection: 'row' as const, alignItems: 'center' as const, backgroundColor: colors.sf, borderRadius: 20, borderWidth: 1, borderColor: colors.line };

function Stepper({ unit, label, value, onMinus, onPlus }: { unit: string; label: string; value: string; onMinus: () => void; onPlus: () => void }) {
  return (
    <View style={[box, { flex: 1, justifyContent: 'space-between', padding: 8 }]}>
      <StepButton text="−" size={40} onPress={onMinus} label={`Giảm ${label}`} />
      <View style={{ alignItems: 'center' }}>
        <Text style={{ fontFamily: fonts.display, fontSize: 34, lineHeight: 40, letterSpacing: -0.5, color: colors.ink }}>{value}</Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 10.5, color: colors.mut }}>{unit}</Text>
      </View>
      <StepButton text="+" size={40} onPress={onPlus} label={`Tăng ${label}`} />
    </View>
  );
}

/**
 * Day (‹ › and Hôm nay / Ngày mai) and time (quick chips, hour and minute steppers). Used to create and to edit a
 * race. The titles are passed in so each screen can number them or not.
 */
export function StartTimePicker({ value, onChange, now, dayTitle, timeTitle }: { value: StartPick; onChange: (p: StartPick) => void; now: number; dayTitle?: ReactNode; timeTitle?: ReactNode }) {
  const today = localMidnight(now);
  return (
    <>
      <View style={{ gap: 10 }}>
        {dayTitle}
        <View style={[box, { gap: 8, padding: 6 }]}>
          <StepButton text="‹" onPress={() => onChange(stepDay(value, -1, now))} label="Ngày trước" disabled={value.day <= today} />
          <Text style={{ flex: 1, textAlign: 'center', fontFamily: fonts.semi, fontSize: 15, color: colors.ink }}>{formatDay(value.day, now)}</Text>
          <StepButton text="›" onPress={() => onChange(stepDay(value, 1, now))} label="Ngày sau" />
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Chip text="Hôm nay" on={value.day === today} onPress={() => onChange({ ...value, day: today })} />
          <Chip text="Ngày mai" on={value.day === addDays(today, 1)} onPress={() => onChange({ ...value, day: addDays(today, 1) })} />
        </View>
      </View>

      <View style={{ gap: 10 }}>
        {timeTitle}
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {QUICK_TIMES.map((q) => (
            <Chip key={formatTime(q)} grow text={formatTime(q)} on={value.hour === q.hour && value.minute === q.minute} onPress={() => onChange({ ...value, ...q })} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Stepper unit="giờ" label="giờ" value={String(value.hour).padStart(2, '0')} onMinus={() => onChange(stepHour(value, -1))} onPlus={() => onChange(stepHour(value, 1))} />
          <Stepper unit="phút · bước 5" label="phút" value={String(value.minute).padStart(2, '0')} onMinus={() => onChange(stepMinute(value, -1))} onPlus={() => onChange(stepMinute(value, 1))} />
        </View>
      </View>
    </>
  );
}
