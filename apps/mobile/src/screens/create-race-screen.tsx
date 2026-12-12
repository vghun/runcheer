import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { ApiError, createRace } from '../api';
import { Brand } from '../brand';
import { PickedSummary, pickGpx, type Picked } from '../gpx-pick';
import { addDays, defaultPick, formatDay, formatTime, localMidnight, startAt, startProblem, stepDay, stepHour, stepMinute, type StartPick } from '../race-time';
import { loadRaces } from '../races';
import { colors, fonts, s } from '../theme';

/** Common start times of road races in Vietnam; the steppers cover everything else. */
const QUICK_TIMES = [
  { hour: 4, minute: 30 },
  { hour: 5, minute: 0 },
  { hour: 5, minute: 30 },
  { hour: 6, minute: 0 },
];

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

function RoundButton({ text, onPress, label, disabled }: { text: string; onPress: () => void; label: string; disabled?: boolean }) {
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

function Chip({ text, on, onPress }: { text: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, borderWidth: 1.5, borderColor: colors.text, backgroundColor: on ? colors.text : 'transparent' }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: on ? colors.onInk : colors.text }}>{text}</Text>
    </Pressable>
  );
}

/** FR-063 on the phone: GPX + name + start time; the same POST /races as the web. */
export function CreateRaceScreen({ onBack, onCreated, onSignedOut }: { onBack: () => void; onCreated: () => void; onSignedOut: () => void }) {
  const [picked, setPicked] = useState<Picked>({ kind: 'idle' });
  const [name, setName] = useState('');
  const [start, setStart] = useState<StartPick>(() => defaultPick(Date.now()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const now = Date.now();
  const today = localMidnight(now);
  const problem = startProblem(start, now);

  async function pick() {
    setError(undefined);
    try {
      const next = await pickGpx();
      if (!next) return;
      if (next.kind === 'ready') setName((cur) => cur || (next.route.name ?? ''));
      setPicked(next);
    } catch {
      setError('Không đọc được file này.');
    }
  }

  async function create() {
    if (picked.kind !== 'ready') return;
    if (!name.trim()) return setError('Hãy đặt tên cho race.');
    if (problem) return setError(problem);
    setBusy(true);
    setError(undefined);
    try {
      await createRace({ name: name.trim(), scheduledStartAt: startAt(start), ...picked.payload });
      // Save the new race on the phone now, so "Sẵn sàng" works at the start line without a network.
      await loadRaces().catch(() => undefined);
      onCreated();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onSignedOut();
      setError(e instanceof Error ? e.message : 'Không tạo được race.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={s.screen} keyboardShouldPersistTaps="handled">
        <Pressable onPress={onBack} hitSlop={8}>
          <Text style={[s.link, { marginBottom: 16 }]}>← Quay lại</Text>
        </Pressable>
        <Brand />
        <Text style={s.h1}>Tạo race</Text>
        <Text style={s.p}>Chọn file GPX của tuyến và giờ xuất phát. Ngày race, mở app ở vạch xuất phát và bấm "Sẵn sàng".</Text>

        <Text style={[s.label, { marginTop: 24 }]}>1 · Tuyến</Text>
        <Pressable style={[s.btn, s.btnGhost, { marginTop: 4 }]} onPress={() => void pick()}>
          <Text style={s.btnGhostText}>{picked.kind === 'idle' ? 'Chọn file GPX' : 'Chọn file khác'}</Text>
        </Pressable>
        <PickedSummary picked={picked} />

        <Text style={[s.label, { marginTop: 24 }]}>2 · Tên race</Text>
        <TextInput style={s.input} value={name} onChangeText={setName} placeholder="Ví dụ: Half marathon Đà Lạt" placeholderTextColor={colors.muted} />

        <Text style={[s.label, { marginTop: 24 }]}>3 · Ngày xuất phát</Text>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Chip text="HÔM NAY" on={start.day === today} onPress={() => setStart({ ...start, day: today })} />
          <Chip text="NGÀY MAI" on={start.day === addDays(today, 1)} onPress={() => setStart({ ...start, day: addDays(today, 1) })} />
        </View>
        <View style={[s.card, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}>
          <RoundButton text="‹" onPress={() => setStart(stepDay(start, -1, now))} label="Ngày trước" disabled={start.day <= today} />
          <Text style={{ flex: 1, textAlign: 'center', fontFamily: fonts.bold, fontSize: 16, color: colors.text, paddingHorizontal: 8 }}>{formatDay(start.day, now)}</Text>
          <RoundButton text="›" onPress={() => setStart(stepDay(start, 1, now))} label="Ngày sau" />
        </View>

        <Text style={[s.label, { marginTop: 24 }]}>4 · Giờ xuất phát</Text>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {QUICK_TIMES.map((q) => (
            <Chip key={formatTime(q)} text={formatTime(q)} on={start.hour === q.hour && start.minute === q.minute} onPress={() => setStart({ ...start, ...q })} />
          ))}
        </View>
        <View style={[s.card, { flexDirection: 'row' }]}>
          <Stepper label="Giờ" value={String(start.hour).padStart(2, '0')} onMinus={() => setStart(stepHour(start, -1))} onPlus={() => setStart(stepHour(start, 1))} />
          <Stepper label="Phút" value={String(start.minute).padStart(2, '0')} onMinus={() => setStart(stepMinute(start, -1))} onPlus={() => setStart(stepMinute(start, 1))} />
        </View>

        <Text style={[s.card, s.band]}>
          <Text style={{ color: colors.nightMuted, fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1.6 }}>XUẤT PHÁT{'\n'}</Text>
          <Text style={{ color: colors.onInk, fontFamily: fonts.display, fontSize: 40, lineHeight: 46 }}>{formatTime(start)}{'\n'}</Text>
          <Text style={{ color: colors.nightMuted }}>{formatDay(start.day, now)}</Text>
        </Text>
        {problem ? <Text style={s.err}>{problem}</Text> : null}
        {error ? <Text style={s.err}>{error}</Text> : null}

        <Pressable style={[s.btn, s.btnRed, (busy || picked.kind !== 'ready' || !name.trim() || problem !== undefined) && { opacity: 0.4 }]} disabled={busy || picked.kind !== 'ready' || !name.trim() || problem !== undefined} onPress={() => void create()}>
          {busy ? <ActivityIndicator color={colors.onInk} /> : <Text style={s.btnText}>Tạo race</Text>}
        </Pressable>
        {picked.kind !== 'ready' ? <Text style={[s.p, { fontSize: 13, marginTop: 8, textAlign: 'center' }]}>Chọn file GPX trước.</Text> : null}
        <View style={{ height: 48 }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
