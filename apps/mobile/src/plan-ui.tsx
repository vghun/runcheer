import { planTone, PLAN_TONES, type AssignedWorkout, type PersonalPlanDay, type WorkoutStatus, type WorkoutSteps } from '@runcheer/geo-core';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { ApiError, joinGroup, leaveGroup, myGroups, previewInvite, updateMyAssignment, updatePlanDay, type JoinedGroup } from './api';
import { colors, fonts, s } from './theme';
import { Button } from './ui';

/** Colours of a coach workout from words in its title (geo-core `planTone`). */
export const toneOf = (title: string) => PLAN_TONES[planTone(title)];
/** '10 km' / '7,5 km': what the coach wrote. */
export const kmText = (km: number) => `${km.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km`;

/** The steps of a workout, numbered because they are the order to run them in. `dark` for the black block. */
export function StepsList({ steps, dark = false, accent }: { steps: WorkoutSteps; dark?: boolean; accent?: { color: string; ink: string } }) {
  if (!steps.summary && !steps.steps.length) return null;
  const big = dark;
  return (
    <View style={{ gap: 8 }}>
      {steps.summary ? <Text style={{ fontFamily: fonts.display, fontSize: big ? 17 : 15, color: dark ? colors.blkmut : colors.mut }}>{steps.summary}</Text> : null}
      {steps.steps.map((st, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start', padding: big ? 16 : 12, borderRadius: big ? 20 : 14, backgroundColor: dark ? 'rgba(255,255,255,0.07)' : colors.bg }}>
          <View style={{ width: big ? 46 : 32, height: big ? 46 : 32, borderRadius: big ? 14 : 10, alignItems: 'center', justifyContent: 'center', backgroundColor: accent?.color ?? colors.ink }}>
            <Text style={{ fontFamily: fonts.display, fontSize: big ? 22 : 15, color: accent?.ink ?? colors.bg }}>{i + 1}</Text>
          </View>
          <View style={{ flex: 1, gap: 4, paddingTop: big ? 8 : 5 }}>
            <Text style={{ fontFamily: big ? fonts.display : fonts.medium, fontSize: big ? 21 : 15, lineHeight: big ? 27 : 21, letterSpacing: big ? -0.4 : 0, color: dark ? colors.onblk : colors.ink }}>
              {st.segments.map((g, j) =>
                g.pace ? (
                  <Text key={j} style={{ fontFamily: fonts.bold, color: colors.acInk, backgroundColor: colors.ac }}> {g.text} </Text>
                ) : (
                  <Text key={j}>{g.text} </Text>
                ),
              )}
            </Text>
            {st.note ? <Text style={{ fontFamily: fonts.body, fontSize: big ? 15 : 13.5, lineHeight: 21, color: dark ? colors.blkmut : colors.mut }}>{st.note}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

/** Done / skipped and a line to the coach, for one assigned workout. */
/** Done / skipped buttons for a day the Runner pasted for themself. */
export function PersonalStatus({ day, onChange, dark = false, onFail }: { day: PersonalPlanDay; onChange: (d: PersonalPlanDay) => void; dark?: boolean; onFail: (e: unknown, fallback: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const save = async (status: WorkoutStatus) => {
    setBusy(true);
    try {
      onChange((await updatePlanDay(day.id, { status })).day);
    } catch (e) {
      await onFail(e, 'Không lưu được.');
    } finally {
      setBusy(false);
    }
  };
  const mark = (status: WorkoutStatus, label: string, onColor: string, offBg: string, offInk: string) => {
    const on = day.status === status;
    return (
      <Pressable
        onPress={() => void save(on ? 'PLANNED' : status)}
        disabled={busy}
        accessibilityRole="button"
        accessibilityState={{ selected: on, disabled: busy }}
        style={({ pressed }) => ({ flex: 1, height: 54, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? onColor : offBg, opacity: busy ? 0.6 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] })}
      >
        <Text style={{ fontFamily: fonts.semi, fontSize: 15.5, color: on ? '#fff' : offInk }}>{label}</Text>
      </Pressable>
    );
  };
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      {mark('DONE', '✓ Hoàn thành', colors.ok, dark ? colors.ac : colors.sf2, colors.ink)}
      {mark('SKIPPED', 'Bỏ lỡ', colors.bad, dark ? 'rgba(255,255,255,0.1)' : colors.sf2, dark ? colors.onblk : colors.ink)}
    </View>
  );
}

export function AssignedActions({ workout, onChange, dark = false, onFail }: { workout: AssignedWorkout; onChange: (w: AssignedWorkout) => void; dark?: boolean; onFail: (e: unknown, fallback: string) => Promise<void> }) {
  const [feedback, setFeedback] = useState(workout.feedback ?? '');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => setFeedback(workout.feedback ?? ''), [workout.feedback]);

  const save = async (patch: { status?: WorkoutStatus; feedback?: string | null }) => {
    setBusy(true);
    setSaved(false);
    try {
      const r = await updateMyAssignment(workout.id, patch);
      const { feedback: _old, ...rest } = workout;
      onChange({ ...rest, status: r.status, ...(r.feedback !== undefined ? { feedback: r.feedback } : {}) });
      if ('feedback' in patch) setSaved(true);
    } catch (e) {
      await onFail(e, 'Không lưu được.');
    } finally {
      setBusy(false);
    }
  };

  const mark = (status: WorkoutStatus, label: string, on: boolean, onColor: string, offBg: string, offInk: string) => (
    <Pressable
      onPress={() => void save({ status: on ? 'PLANNED' : status })}
      disabled={busy}
      accessibilityRole="button"
      accessibilityState={{ selected: on, disabled: busy }}
      style={({ pressed }) => ({ flex: 1, height: 54, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? onColor : offBg, opacity: busy ? 0.6 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] })}
    >
      <Text style={{ fontFamily: fonts.semi, fontSize: 15.5, color: on ? '#fff' : offInk }}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {mark('DONE', '✓ Hoàn thành', workout.status === 'DONE', colors.ok, dark ? colors.ac : colors.sf2, colors.ink)}
        {mark('SKIPPED', 'Bỏ lỡ', workout.status === 'SKIPPED', colors.bad, dark ? 'rgba(255,255,255,0.1)' : colors.sf2, dark ? colors.onblk : colors.ink)}
      </View>
      <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: dark ? colors.blkmut : colors.mut }}>Phản hồi cho HLV {workout.group.coachName}</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput
          value={feedback}
          onChangeText={(t) => {
            setFeedback(t);
            setSaved(false);
          }}
          maxLength={300}
          placeholder="Ví dụ: km 5 hơi đuối"
          placeholderTextColor={dark ? colors.blkmut : colors.mut}
          style={[s.input, { flex: 1, height: 50, backgroundColor: dark ? 'rgba(255,255,255,0.07)' : colors.sf, color: dark ? colors.onblk : colors.ink, borderColor: dark ? 'rgba(255,255,255,0.12)' : colors.line }]}
        />
        <Pressable
          onPress={() => void save({ feedback: feedback.trim() || null })}
          disabled={busy || feedback.trim() === (workout.feedback ?? '')}
          accessibilityRole="button"
          style={{ height: 50, paddingHorizontal: 18, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? colors.onblk : colors.ink, opacity: busy || feedback.trim() === (workout.feedback ?? '') ? 0.4 : 1 }}
        >
          <Text style={{ fontFamily: fonts.semi, fontSize: 14, color: dark ? colors.blk : colors.bg }}>Gửi</Text>
        </Pressable>
      </View>
      {saved ? <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: dark ? colors.ac : colors.acTx }}>Đã gửi cho HLV.</Text> : null}
    </View>
  );
}

/** The groups the Runner joined (leave), and a box to join with the coach's code. */
export function MyGroups({ onFail, onChanged }: { onFail: (e: unknown, fallback: string) => Promise<void>; onChanged: () => void }) {
  const [groups, setGroups] = useState<JoinedGroup[]>();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    try {
      setGroups((await myGroups()).groups);
    } catch (e) {
      await onFail(e, 'Không tải được nhóm.');
    }
  }, [onFail]);
  useEffect(() => void load(), [load]);

  const join = async () => {
    const c = code.replace(/[\s-]/g, '').toUpperCase();
    if (!c) return;
    setBusy(true);
    setError(undefined);
    try {
      const { group } = await previewInvite(c);
      setBusy(false);
      if (group.isCoach) return setError('Bạn là HLV của nhóm này.');
      if (group.joined) return setError(`Bạn đã ở trong nhóm “${group.name}”.`);
      Alert.alert(`Vào nhóm “${group.name}”?`, `HLV ${group.coachName} · ${group.memberCount} học viên.\n\nHLV chỉ thấy bạn đánh dấu Hoàn thành / Bỏ lỡ và phản hồi bạn gửi; không thấy email, lịch sử chạy hay bài bạn tự thêm.`, [
        { text: 'Huỷ', style: 'cancel' },
        {
          text: 'Tham gia',
          onPress: async () => {
            try {
              await joinGroup(c);
              setCode('');
              await load();
              onChanged();
            } catch (e) {
              if (e instanceof ApiError && e.status !== 401) setError(e.message);
              else await onFail(e, 'Không tham gia được.');
            }
          },
        },
      ]);
    } catch (e) {
      setBusy(false);
      if (e instanceof ApiError && e.status !== 401) setError(e.message);
      else await onFail(e, 'Không mở được mã mời.');
    }
  };

  const leave = (g: JoinedGroup) =>
    Alert.alert(`Rời nhóm “${g.name}”?`, 'Các bài HLV giao trong nhóm này sẽ biến mất khỏi lịch của bạn.', [
      { text: 'Huỷ', style: 'cancel' },
      {
        text: 'Rời nhóm',
        style: 'destructive',
        onPress: async () => {
          try {
            await leaveGroup(g.id);
            await load();
            onChanged();
          } catch (e) {
            await onFail(e, 'Không rời nhóm được.');
          }
        },
      },
    ]);

  return (
    <View style={{ gap: 10, padding: 16, borderRadius: 22, backgroundColor: colors.sf, borderWidth: 1, borderColor: colors.line }}>
      <Text style={{ fontFamily: fonts.display, fontSize: 20, letterSpacing: -0.25, color: colors.ink }}>Nhóm bạn tham gia</Text>
      {groups?.length === 0 ? <Text style={{ fontFamily: fonts.body, fontSize: 13.5, color: colors.mut }}>Bạn chưa tham gia nhóm nào.</Text> : null}
      {groups?.map((g) => (
        <View key={g.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: colors.bg }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.display, fontSize: 16, color: colors.ink }}>{g.name}</Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.mut }}>HLV {g.coachName}</Text>
          </View>
          <Pressable onPress={() => leave(g)} accessibilityRole="button" hitSlop={8}>
            <Text style={{ fontFamily: fonts.semi, fontSize: 13.5, color: colors.bad }}>Rời nhóm</Text>
          </Pressable>
        </View>
      ))}
      <Text style={[s.label, { marginTop: 4, marginBottom: 0 }]}>Mã mời của HLV</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput
          value={code}
          onChangeText={setCode}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={12}
          placeholder="Ví dụ: K7M2QX9A"
          placeholderTextColor={colors.mut}
          style={[s.input, { flex: 1, height: 50, backgroundColor: colors.bg, letterSpacing: 1.5, fontFamily: fonts.semi }]}
        />
        <Button title="Tham gia" tone="ink" height={50} onPress={() => void join()} busy={busy} disabled={!code.trim()} />
      </View>
      {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
      <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18, color: colors.mut }}>HLV chỉ thấy trạng thái và phản hồi của các bài họ giao.</Text>
    </View>
  );
}
