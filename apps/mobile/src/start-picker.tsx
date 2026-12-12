import { Pressable, Text, View } from 'react-native';
import { addDays, formatDay, formatTime, localMidnight, stepDay, stepHour, stepMinute, type StartPick } from './race-time';
import { colors, fonts, s } from './theme';

/** Common start times of road races in Vietnam; the steppers cover everything else. */
const QUICK_TIMES = [
  { hour: 4, minute: 30 },
  { hour: 5, minute: 0 },
  { hour: 5, minute: 30 },
  { hour: 6, minute: 0 },
];

export function RoundButton({ text, onPress, label, disabled }: { text: string; onPress: () => void; label: string; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: colors.text, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? colors.text : 'transparent', opacity: disabled ? 0.3 : 1 })}
    >
      {({ pressed }) => <Text style={{ fontFamily: fonts.bold, fontSize: 22, lineHeight: 26, color: pressed ? colors.onInk : colors.text }}>{text}</Text>}
    </Pressable>
  );
}

export function Chip({ text, on, onPress }: { text: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, borderWidth: 1.5, borderColor: colors.text, backgroundColor: on ? colors.text : 'transparent' }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: on ? colors.onInk : colors.text }}>{text}</Text>
    </Pressable>
  );
}

function Stepper({ label, value, onMinus, onPlus }: { label: string; value: string; onMinus: () => void; onPlus: () => void }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text style={[s.label, { marginTop: 0 }]}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <RoundButton text="−" onPress={onMinus} label={`Giảm ${label.toLowerCase()}`} />
        <Text style={{ fontFamily: fonts.display, fontSize: 44, lineHeight: 52, color: colors.text, minWidth: 56, textAlign: 'center' }}>{value}</Text>
        <RoundButton text="+" onPress={onPlus} label={`Tăng ${label.toLowerCase()}`} />
      </View>
    </View>
  );
}

/** Day (Hôm nay / Ngày mai / ‹ ›) and time (quick chips, hour and minute steppers). Used to create and to edit a race. */
export function StartTimePicker({ value, onChange, now, dayLabel = 'Ngày xuất phát', timeLabel = 'Giờ xuất phát' }: { value: StartPick; onChange: (p: StartPick) => void; now: number; dayLabel?: string; timeLabel?: string }) {
  const today = localMidnight(now);
  return (
    <>
      <Text style={[s.label, { marginTop: 24 }]}>{dayLabel}</Text>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Chip text="HÔM NAY" on={value.day === today} onPress={() => onChange({ ...value, day: today })} />
        <Chip text="NGÀY MAI" on={value.day === addDays(today, 1)} onPress={() => onChange({ ...value, day: addDays(today, 1) })} />
      </View>
      <View style={[s.card, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}>
        <RoundButton text="‹" onPress={() => onChange(stepDay(value, -1, now))} label="Ngày trước" disabled={value.day <= today} />
        <Text style={{ flex: 1, textAlign: 'center', fontFamily: fonts.bold, fontSize: 16, color: colors.text, paddingHorizontal: 8 }}>{formatDay(value.day, now)}</Text>
        <RoundButton text="›" onPress={() => onChange(stepDay(value, 1, now))} label="Ngày sau" />
      </View>

      <Text style={[s.label, { marginTop: 24 }]}>{timeLabel}</Text>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {QUICK_TIMES.map((q) => (
          <Chip key={formatTime(q)} text={formatTime(q)} on={value.hour === q.hour && value.minute === q.minute} onPress={() => onChange({ ...value, ...q })} />
        ))}
      </View>
      <View style={[s.card, { flexDirection: 'row' }]}>
        <Stepper label="Giờ" value={String(value.hour).padStart(2, '0')} onMinus={() => onChange(stepHour(value, -1))} onPlus={() => onChange(stepHour(value, 1))} />
        <Stepper label="Phút" value={String(value.minute).padStart(2, '0')} onMinus={() => onChange(stepMinute(value, -1))} onPlus={() => onChange(stepMinute(value, 1))} />
      </View>
    </>
  );
}
