import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { ApiError, createRace } from '../api';
import { PickedSummary, pickGpx, type Picked } from '../gpx-pick';
import { defaultPick, formatDay, formatTime, startAt, startProblem, type StartPick } from '../race-time';
import { emptyDraft, kindBody, type KindDraft } from '../race-kind';
import { RaceKindFields } from '../race-kind-fields';
import { loadRaces } from '../races';
import { StartTimePicker } from '../start-picker';
import { colors, fonts, s } from '../theme';
import { BackButton, Button, DashedButton, Field, StepTitle } from '../ui';

/** FR-063 on the phone: GPX + name + start time; the same POST /races as the web. */
export function CreateRaceScreen({ onBack, onCreated, onSignedOut }: { onBack: () => void; onCreated: () => void; onSignedOut: () => void }) {
  const [picked, setPicked] = useState<Picked>({ kind: 'idle' });
  const [name, setName] = useState('');
  const [start, setStart] = useState<StartPick>(() => defaultPick(Date.now()));
  const [kind, setKind] = useState<KindDraft>(emptyDraft);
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
    const k = kindBody(kind);
    if (!k.ok) return setError(k.message);
    setBusy(true);
    setError(undefined);
    try {
      await createRace({ name: name.trim(), scheduledStartAt: startAt(start), ...k.body, ...picked.payload });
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

  const kindCheck = kindBody(kind);
  const hint = picked.kind !== 'ready' ? 'Chọn file GPX trước.' : !kind.kind ? 'Chọn giải chạy hay buổi tập.' : !kindCheck.ok ? kindCheck.message : !name.trim() ? 'Đặt tên cho race.' : undefined;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 24, gap: 26 }}>
        <View style={{ gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <BackButton onPress={onBack} />
            <Text style={{ fontFamily: fonts.display, fontSize: 30, letterSpacing: -0.6, color: colors.ink }} accessibilityRole="header">Tạo race</Text>
          </View>
          <Text style={[s.p, { fontSize: 14.5, lineHeight: 22, paddingHorizontal: 2 }]}>Chọn file GPX của tuyến và giờ xuất phát. Ngày race, mở app ở vạch xuất phát và bấm "Sẵn sàng".</Text>
        </View>

        <View>
          <StepTitle n={1} title="Tuyến" />
          {picked.kind === 'ready' ? (
            <PickedSummary picked={picked} onChange={() => void pick()} />
          ) : (
            <View style={{ gap: 10 }}>
              <DashedButton big onPress={() => void pick()} title="Chọn file GPX" sub="Cự ly, D+/D- tính ngay trên máy" />
              <PickedSummary picked={picked} />
            </View>
          )}
        </View>

        <View>
          <StepTitle n={2} title="Loại" />
          <RaceKindFields value={kind} onChange={setKind} disabled={busy} />
        </View>

        <View>
          <StepTitle n={3} title="Tên race" />
          <Field value={name} onChangeText={setName} placeholder="Ví dụ: Half marathon Đà Lạt" />
        </View>

        <StartTimePicker value={start} onChange={setStart} now={now} dayTitle={<StepTitle n={4} title="Ngày xuất phát" />} timeTitle={<StepTitle n={5} title="Giờ xuất phát" />} />
        {problem ? <Text style={[s.err, { marginTop: -14 }]}>{problem}</Text> : null}
        {error ? <Text style={[s.err, { marginTop: -14 }]}>{error}</Text> : null}
      </ScrollView>

      <View style={{ paddingHorizontal: 18, paddingTop: 10, paddingBottom: 30, gap: 8, backgroundColor: colors.bg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10, paddingRight: 10, paddingLeft: 18, borderRadius: 24, backgroundColor: colors.blk, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 20, shadowOffset: { width: 0, height: 14 } }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontFamily: fonts.medium, fontSize: 11, letterSpacing: 0.9, color: colors.blkmut }}>XUẤT PHÁT</Text>
            <Text style={{ fontFamily: fonts.display, fontSize: 24, lineHeight: 28, letterSpacing: -0.35, color: colors.onblk }}>{formatTime(start)}</Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.blkmut }} numberOfLines={1}>{formatDay(start.day, now)}</Text>
          </View>
          <Button title="Tạo race" height={54} busy={busy} disabled={picked.kind !== 'ready' || !name.trim() || problem !== undefined || !kindCheck.ok} onPress={() => void create()} style={{ paddingHorizontal: 22 }} />
        </View>
        {hint ? <Text style={{ textAlign: 'center', fontFamily: fonts.body, fontSize: 12.5, color: colors.mut }}>{hint}</Text> : null}
      </View>
    </KeyboardAvoidingView>
  );
}
