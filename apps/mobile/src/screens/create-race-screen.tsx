import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { ApiError, createRace } from '../api';
import { Brand } from '../brand';
import { PickedSummary, pickGpx, type Picked } from '../gpx-pick';
import { defaultPick, formatDay, formatTime, startAt, startProblem, type StartPick } from '../race-time';
import { loadRaces } from '../races';
import { StartTimePicker } from '../start-picker';
import { colors, fonts, s } from '../theme';

/** FR-063 on the phone: GPX + name + start time; the same POST /races as the web. */
export function CreateRaceScreen({ onBack, onCreated, onSignedOut }: { onBack: () => void; onCreated: () => void; onSignedOut: () => void }) {
  const [picked, setPicked] = useState<Picked>({ kind: 'idle' });
  const [name, setName] = useState('');
  const [start, setStart] = useState<StartPick>(() => defaultPick(Date.now()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const now = Date.now();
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

        <StartTimePicker value={start} onChange={setStart} now={now} dayLabel="3 · Ngày xuất phát" timeLabel="4 · Giờ xuất phát" />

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
