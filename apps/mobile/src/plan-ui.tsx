import { describeWorkout, isPlanItem, planTone, PLAN_TONES, workoutTypeInfo, type AssignedWorkout, type FocusItem, type PersonalPlanDay, type StepLink, type WorkoutStatus, type WorkoutSteps } from '@runcheer/geo-core';
import { celebrate } from './celebrate';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, Pressable, Text, TextInput, View } from 'react-native';
import { ApiError, joinGroup, leaveGroup, myGroups, previewInvite, updateMyAssignment, updatePlanDay, type JoinedGroup } from './api';
import { colors, fonts, s } from './theme';
import { Button, Icon } from './ui';

/** Colours of a coach workout from words in its title (geo-core `planTone`). */
export const toneOf = (title: string) => PLAN_TONES[planTone(title)];
/** '10 km' / '7,5 km': what the coach wrote. */
export const kmText = (km: number) => `${km.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km`;

/** Colours, title and distance of a workout of the day, whoever wrote it (coach, pasted plan, the Runner's own). */
export const focusColors = (item: FocusItem) => (isPlanItem(item) ? toneOf(item.workout.title) : workoutTypeInfo(item.workout.type));
export const focusTitle = (item: FocusItem) => (isPlanItem(item) ? item.workout.title : workoutTypeInfo(item.workout.type).label);
export const focusKm = (item: FocusItem): string | undefined =>
  isPlanItem(item) ? (item.workout.plannedKm !== undefined ? kmText(item.workout.plannedKm) : undefined) : describeWorkout(item.workout) || undefined;

/** The three training tabs, same as the web's `TrainingTabs`: one screen each, back always goes home. */
export type TrainingTab = 'today' | 'plan' | 'coach';
const TABS: Array<[TrainingTab, string]> = [
  ['today', 'Hôm nay'],
  ['plan', 'Lịch'],
  ['coach', 'Nhóm'],
];
export function TrainingTabs({ active, onTab }: { active: TrainingTab; onTab: (tab: TrainingTab) => void }) {
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', padding: 4, gap: 2, borderRadius: 16, backgroundColor: colors.sf2 }}>
      {TABS.map(([key, label]) => {
        const on = key === active;
        return (
          <Pressable key={key} onPress={() => !on && onTab(key)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={{ flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 12, backgroundColor: on ? colors.sf : 'transparent' }}>
            <Text style={{ fontFamily: fonts.semi, fontSize: 14, color: on ? colors.ink : colors.mut }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Links written with a step (a demo video): a pill that opens the browser or the YouTube app. */
function StepLinks({ links, dark = false }: { links?: StepLink[]; dark?: boolean }) {
  if (!links?.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
      {links.map((l) => (
        <Pressable
          key={l.href}
          accessibilityRole="link"
          accessibilityLabel={`Mở ${l.label}`}
          onPress={() => void Linking.openURL(l.href).catch(() => Alert.alert('Không mở được liên kết', l.href))}
          style={({ pressed }) => ({
            flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34, paddingHorizontal: 12, borderRadius: 999,
            backgroundColor: pressed ? colors.ac : dark ? 'rgba(255,255,255,0.12)' : colors.sf,
            borderWidth: dark ? 0 : 1, borderColor: colors.line,
          })}
        >
          {({ pressed }) => (
            <>
              <Text style={{ fontSize: 10, color: pressed ? colors.acInk : dark ? colors.onblk : colors.ink }}>▶</Text>
              <Text style={{ fontFamily: fonts.semi, fontSize: 13, color: pressed ? colors.acInk : dark ? colors.onblk : colors.ink }}>{l.label}</Text>
            </>
          )}
        </Pressable>
      ))}
    </View>
  );
}

/**
 * The steps of a workout, in the order to run them. On the black block (`dark`) a vertical timeline: the main step
 * (the one with a target pace) is marked in lime. Elsewhere numbered cards.
 */
export function StepsList({ steps, dark = false, accent }: { steps: WorkoutSteps; dark?: boolean; accent?: { color: string; ink: string } }) {
  if (!steps.summary && !steps.steps.length) return null;
  if (dark) {
    const main = steps.steps.findIndex((st) => st.segments.some((g) => g.pace));
    return (
      <View style={{ borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.1)' }}>
        {steps.summary ? <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: colors.blkmut, paddingTop: 10 }}>{steps.summary}</Text> : null}
        {steps.steps.map((st, i) => {
          const on = i === main;
          return (
            <View key={i} style={{ flexDirection: 'row', gap: 12, paddingVertical: 10 }}>
              <View style={{ alignItems: 'center', width: 26 }}>
                <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.ac : 'rgba(255,255,255,0.12)' }}>
                  <Text style={{ fontFamily: fonts.semi, fontSize: 12, color: on ? colors.acInk : colors.onblk }}>{i + 1}</Text>
                </View>
                {i < steps.steps.length - 1 ? <View style={{ flex: 1, width: 1.5, marginTop: 4, marginBottom: -14, backgroundColor: 'rgba(255,255,255,0.12)' }} /> : null}
              </View>
              <View style={{ flex: 1, gap: 2, paddingTop: 3 }}>
                <Text style={{ fontFamily: fonts.semi, fontSize: 15, lineHeight: 21, color: colors.onblk }}>
                  {st.segments.map((g, j) =>
                    g.pace ? (
                      <Text key={j} style={{ fontFamily: fonts.numBold, color: colors.ac }}>{g.text} </Text>
                    ) : (
                      <Text key={j}>{g.text} </Text>
                    ),
                  )}
                </Text>
                {st.note ? <Text style={{ fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.blkmut }}>{st.note}</Text> : null}
                <StepLinks links={st.links} dark />
              </View>
            </View>
          );
        })}
      </View>
    );
  }
  return (
    <View style={{ gap: 8 }}>
      {steps.summary ? <Text style={{ fontFamily: fonts.display, fontSize: 15, color: colors.mut }}>{steps.summary}</Text> : null}
      {steps.steps.map((st, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start', padding: 12, borderRadius: 14, backgroundColor: colors.bg }}>
          <View style={{ width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: accent?.color ?? colors.ink }}>
            <Text style={{ fontFamily: fonts.display, fontSize: 15, color: accent?.ink ?? colors.bg }}>{i + 1}</Text>
          </View>
          <View style={{ flex: 1, gap: 4, paddingTop: 5 }}>
            <Text style={{ fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.ink }}>
              {st.segments.map((g, j) =>
                g.pace ? (
                  <Text key={j} style={{ fontFamily: fonts.bold, color: colors.acInk, backgroundColor: colors.ac }}> {g.text} </Text>
                ) : (
                  <Text key={j}>{g.text} </Text>
                ),
              )}
            </Text>
            {st.note ? <Text style={{ fontFamily: fonts.body, fontSize: 13.5, lineHeight: 21, color: colors.mut }}>{st.note}</Text> : null}
            <StepLinks links={st.links} />
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * "Hoàn thành" (lime, with a check) and "Bỏ lỡ": tap again to undo. Marked: green or red. Same for every kind of
 * workout (coach's, pasted, own).
 */
export function MarkButtons({ status, onMark, busy = false, dark = false }: { status: WorkoutStatus; onMark: (s: WorkoutStatus) => void; busy?: boolean; dark?: boolean }) {
  const one = (st: 'DONE' | 'SKIPPED') => {
    const on = status === st;
    const bg = on ? (st === 'DONE' ? colors.ok : colors.bad) : st === 'DONE' ? (dark ? colors.ac : colors.sf2) : dark ? 'rgba(255,255,255,0.1)' : colors.sf2;
    const fg = on ? '#ffffff' : st === 'DONE' ? colors.ink : dark ? colors.onblk : colors.ink;
    return (
      <Pressable
        key={st}
        onPress={() => onMark(on ? 'PLANNED' : st)}
        disabled={busy}
        accessibilityRole="button"
        accessibilityState={{ selected: on, disabled: busy }}
        style={({ pressed }) => ({ flex: st === 'DONE' ? 1.5 : 1, height: 50, borderRadius: 17, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: bg, opacity: busy ? 0.6 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] })}
      >
        {st === 'DONE' ? <Icon name="check" size={18} color={fg} strokeWidth={2.6} /> : null}
        <Text style={{ fontFamily: fonts.semi, fontSize: 15.5, color: fg }}>{st === 'DONE' ? (on ? 'Đã hoàn thành' : 'Hoàn thành') : on ? 'Đã bỏ lỡ' : 'Bỏ lỡ'}</Text>
      </Pressable>
    );
  };
  return <View style={{ flexDirection: 'row', gap: 8 }}>{one('DONE')}{one('SKIPPED')}</View>;
}

/** Done / skipped and a line to the coach, for one assigned workout. */
/** Done / skipped buttons for a day the Runner pasted for themself. */
export function PersonalStatus({ day, onChange, dark = false, onFail }: { day: PersonalPlanDay; onChange: (d: PersonalPlanDay) => void; dark?: boolean; onFail: (e: unknown, fallback: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const save = async (status: WorkoutStatus) => {
    setBusy(true);
    try {
      onChange((await updatePlanDay(day.id, { status })).day);
      if (status === 'DONE' && day.status !== 'DONE') celebrate({ title: day.title, planned: day.plannedKm !== undefined ? kmText(day.plannedKm) : undefined });
    } catch (e) {
      await onFail(e, 'Không lưu được.');
    } finally {
      setBusy(false);
    }
  };
  return <MarkButtons status={day.status} busy={busy} dark={dark} onMark={(st) => void save(st)} />;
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
      if (patch.status === 'DONE' && workout.status !== 'DONE') celebrate({ title: workout.title, planned: workout.plannedKm !== undefined ? kmText(workout.plannedKm) : undefined });
      if ('feedback' in patch) setSaved(true);
    } catch (e) {
      await onFail(e, 'Không lưu được.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <MarkButtons status={workout.status} busy={busy} dark={dark} onMark={(st) => void save({ status: st })} />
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
