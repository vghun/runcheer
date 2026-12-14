import {
  addDays,
  addMonths,
  describeWorkout,
  displayStatus,
  formatPaceSeconds,
  localDate,
  monthGrid,
  parsePaceInput,
  shortDate,
  weekDays,
  weekdayShort,
  workoutTypeInfo,
  WORKOUT_STATUS_LABEL,
  WORKOUT_TYPES,
  workoutSteps,
  type AssignedWorkout,
  type IsoDate,
  type PersonalPlanDay,
  type Workout,
  type WorkoutStatus,
  type WorkoutType,
} from '@runcheer/geo-core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { addPlanDays, ApiError, createWorkout, deletePlanDay, deleteWorkout, listWorkouts, updatePlanDay, updateWorkout } from '../api';
import { AssignedActions, kmText, MyGroups, PersonalStatus, StepsList, toneOf } from '../plan-ui';
import { PlanPaste } from './coach-screen';
import { clearAuth } from '../storage';
import { colors, fonts, s } from '../theme';
import { BackButton, Button, Chevron, Field, RoundButton, Sheet } from '../ui';

type View_ = 'week' | 'month';
const MONTHS = ['Tháng 1', 'Tháng 2', 'Tháng 3', 'Tháng 4', 'Tháng 5', 'Tháng 6', 'Tháng 7', 'Tháng 8', 'Tháng 9', 'Tháng 10', 'Tháng 11', 'Tháng 12'];
const WEEK_HEAD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const todayVN = () => localDate(Date.now());
const num = (text: string) => {
  const v = Number(text.trim().replace(',', '.'));
  return text.trim() && Number.isFinite(v) ? v : undefined;
};

/** Training plan: a week or a month; add, edit, delete, mark done. Own data only (the server checks). */
export function TrainingScreen({ onBack, onSignedOut }: { onBack: () => void; onSignedOut: () => void }) {
  const [view, setView] = useState<View_>('week');
  const [anchor, setAnchor] = useState<IsoDate>(todayVN);
  const [selected, setSelected] = useState<IsoDate>(todayVN);
  const [workouts, setWorkouts] = useState<Workout[]>();
  const [assigned, setAssigned] = useState<AssignedWorkout[]>([]);
  const [openAssigned, setOpenAssigned] = useState<string>();
  /** Days the Runner pasted for themself (free text, like a coach's plan). */
  const [personal, setPersonal] = useState<PersonalPlanDay[]>([]);
  const [openPersonal, setOpenPersonal] = useState<string>();
  const [pasting, setPasting] = useState(false);
  const [error, setError] = useState<string>();
  const [editing, setEditing] = useState<{ workout?: Workout; date: IsoDate }>();
  const now = todayVN();

  const days = useMemo(() => (view === 'week' ? weekDays(anchor) : monthGrid(anchor).weeks.flat()), [view, anchor]);
  const from = days[0]!;
  const to = days[days.length - 1]!;

  const fail = useCallback(
    async (e: unknown, fallback: string) => {
      if (e instanceof ApiError && e.status === 401) {
        await clearAuth();
        onSignedOut();
        return;
      }
      setError(e instanceof Error ? e.message : fallback);
    },
    [onSignedOut],
  );

  const load = useCallback(async () => {
    try {
      const r = await listWorkouts(from, to);
      setWorkouts(r.workouts);
      setAssigned(r.assigned ?? []);
      setPersonal(r.personal ?? []);
      setError(undefined);
    } catch (e) {
      await fail(e, 'Không tải được lịch tập.');
    }
  }, [from, to, fail]);

  useEffect(() => {
    setWorkouts(undefined);
    void load();
  }, [load]);

  const byDay = useMemo(() => {
    const map = new Map<IsoDate, Workout[]>();
    for (const w of workouts ?? []) map.set(w.date, [...(map.get(w.date) ?? []), w]);
    return map;
  }, [workouts]);
  const assignedByDay = useMemo(() => {
    const map = new Map<IsoDate, AssignedWorkout[]>();
    for (const w of assigned) map.set(w.date, [...(map.get(w.date) ?? []), w]);
    return map;
  }, [assigned]);
  const opened = assigned.find((w) => w.id === openAssigned);
  const personalByDay = useMemo(() => {
    const map = new Map<IsoDate, PersonalPlanDay[]>();
    for (const d of personal) map.set(d.date, [...(map.get(d.date) ?? []), d]);
    return map;
  }, [personal]);
  const openedPersonal = personal.find((d) => d.id === openPersonal);
  const updatePersonal = (d: PersonalPlanDay) => setPersonal((list) => list.map((x) => (x.id === d.id ? d : x)));

  const move = (step: number) => {
    const next = view === 'week' ? addDays(anchor, 7 * step) : addMonths(anchor, step);
    setAnchor(next);
    setSelected(view === 'week' ? weekDays(next)[0]! : `${next.slice(0, 8)}01`);
  };

  const setStatus = async (w: Workout, status: WorkoutStatus) => {
    try {
      const r = await updateWorkout(w.id, { status });
      setWorkouts((list) => list?.map((x) => (x.id === w.id ? r.workout : x)));
    } catch (e) {
      await fail(e, 'Không lưu được.');
    }
  };

  const grid = monthGrid(anchor);
  const week = weekDays(anchor);
  const label = view === 'week' ? `${shortDate(week[0]!)} – ${shortDate(week[6]!)}` : `${MONTHS[grid.month - 1]} ${grid.year}`;
  const inView = (date: IsoDate) => view === 'week' || date.slice(0, 7) === anchor.slice(0, 7);
  const inPeriod = (workouts ?? []).filter((w) => inView(w.date));
  const assignedInPeriod = [...assigned, ...personal].filter((w) => inView(w.date));
  // Own workouts: the km entered; coach and pasted days: the km written in the plan.
  const plannedKm =
    inPeriod.reduce((sum, w) => sum + (w.distanceMeters ?? (w.intervals ? w.intervals.reps * w.intervals.repMeters : 0)), 0) / 1000 +
    assignedInPeriod.reduce((sum, w) => sum + (w.plannedKm ?? 0), 0);
  const done = inPeriod.filter((w) => w.status === 'DONE').length + assignedInPeriod.filter((w) => w.status === 'DONE').length;
  const count = inPeriod.length + assignedInPeriod.length;

  const dayBlock = (day: IsoDate, compact: boolean) => {
    const list = byDay.get(day) ?? [];
    const fromCoach = assignedByDay.get(day) ?? [];
    const pasted = personalByDay.get(day) ?? [];
    const empty = list.length + fromCoach.length + pasted.length === 0;
    return (
      <View key={day} style={{ padding: 12, gap: 8, borderRadius: 20, backgroundColor: colors.sf, borderWidth: day === now ? 2 : 1, borderColor: day === now ? colors.ink : colors.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ fontFamily: fonts.semi, fontSize: 12, letterSpacing: 1, color: colors.mut }}>{weekdayShort(day)}</Text>
          <Text style={{ fontFamily: fonts.display, fontSize: 20, letterSpacing: -0.3, color: day < now ? colors.mut : colors.ink }}>{shortDate(day)}</Text>
          {day === now ? (
            <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, backgroundColor: colors.ac }}>
              <Text style={{ fontFamily: fonts.semi, fontSize: 11, color: colors.acInk }}>Hôm nay</Text>
            </View>
          ) : null}
          <View style={{ flex: 1 }} />
          {compact && empty ? <AddButton onPress={() => setEditing({ date: day })} /> : null}
        </View>
        {fromCoach.map((w) => (
          <AssignedCard key={w.id} workout={w} label={`HLV · ${w.group.name}`} today={now} onOpen={() => setOpenAssigned(w.id)} />
        ))}
        {pasted.map((d) => (
          <AssignedCard key={d.id} workout={d} label="Tự dán" today={now} onOpen={() => setOpenPersonal(d.id)} />
        ))}
        {list.map((w) => (
          <WorkoutCard key={w.id} workout={w} today={now} onOpen={() => setEditing({ workout: w, date: w.date })} onStatus={(st) => void setStatus(w, st)} />
        ))}
        {!compact || !empty ? <AddButton onPress={() => setEditing({ date: day })} wide /> : null}
      </View>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 48, gap: 14 }}>
        <BackButton onPress={onBack} />
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 }}>
          <View>
            <Text style={{ fontFamily: fonts.semi, fontSize: 11, letterSpacing: 1.5, color: colors.mut }}>KẾ HOẠCH CỦA BẠN</Text>
            <Text style={[s.h1, { marginBottom: 0 }]}>Lịch tập</Text>
          </View>
          <View style={{ flexDirection: 'row', padding: 4, borderRadius: 15, backgroundColor: colors.sf2 }}>
            {(['week', 'month'] as const).map((v) => (
              <Pressable key={v} onPress={() => setView(v)} accessibilityRole="tab" accessibilityState={{ selected: view === v }} style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: 11, backgroundColor: view === v ? colors.sf : 'transparent' }}>
                <Text style={{ fontFamily: fonts.semi, fontSize: 14, color: view === v ? colors.ink : colors.mut }}>{v === 'week' ? 'Tuần' : 'Tháng'}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {pasting ? (
          <View style={{ gap: 8 }}>
            <PlanPaste
              today={now}
              onFail={fail}
              onAssign={async (body) => {
                await addPlanDays(body.days, body.replace);
                await load();
              }}
            />
            <Button title="Đóng" tone="soft" height={46} onPress={() => setPasting(false)} />
          </View>
        ) : (
          <Button title="Dán giáo án" tone="ink" height={48} onPress={() => setPasting(true)} />
        )}

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {WORKOUT_TYPES.map((t) => (
            <View key={t.type} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 99, backgroundColor: colors.sf, borderWidth: 1, borderColor: colors.line }}>
              <View style={{ width: 10, height: 10, borderRadius: 4, backgroundColor: t.color, borderWidth: 1, borderColor: 'rgba(18,19,20,0.2)' }} />
              <Text style={{ fontFamily: fonts.semi, fontSize: 12.5, color: colors.ink }}>{t.label}</Text>
            </View>
          ))}
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <RoundButton label={view === 'week' ? 'Tuần trước' : 'Tháng trước'} tone="sf" size={42} onPress={() => move(-1)}>
            <Chevron dir="left" />
          </RoundButton>
          <Text style={{ flex: 1, textAlign: 'center', fontFamily: fonts.display, fontSize: 18, letterSpacing: -0.2, color: colors.ink }}>{label}</Text>
          <RoundButton label={view === 'week' ? 'Tuần sau' : 'Tháng sau'} tone="sf" size={42} onPress={() => move(1)}>
            <Chevron />
          </RoundButton>
          <Pressable onPress={() => { setAnchor(now); setSelected(now); }} style={{ paddingHorizontal: 10, paddingVertical: 10 }} accessibilityRole="button">
            <Text style={{ fontFamily: fonts.semi, fontSize: 14, color: colors.mut }}>Hôm nay</Text>
          </Pressable>
        </View>
        {workouts ? (
          <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.mut }}>
            <Text style={{ fontFamily: fonts.semi, color: colors.ink }}>{plannedKm.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}</Text> km theo kế hoạch ·{' '}
            <Text style={{ fontFamily: fonts.semi, color: colors.ink }}>{done}</Text>/{count} buổi hoàn thành
          </Text>
        ) : null}
        {error ? <Text style={s.err}>{error}</Text> : null}
        {!workouts && !error ? <ActivityIndicator color={colors.ink} /> : null}

        {view === 'week' ? (
          <View style={{ gap: 8 }}>{week.map((d) => dayBlock(d, true))}</View>
        ) : (
          <>
            <View style={{ flexDirection: 'row' }}>
              {WEEK_HEAD.map((d) => (
                <Text key={d} style={{ flex: 1, textAlign: 'center', fontFamily: fonts.semi, fontSize: 11.5, color: colors.mut }}>{d}</Text>
              ))}
            </View>
            {grid.weeks.map((row) => (
              <View key={row[0]} style={{ flexDirection: 'row', gap: 4 }}>
                {row.map((day) => {
                  const list = byDay.get(day) ?? [];
                  const fromCoach = [...(assignedByDay.get(day) ?? []), ...(personalByDay.get(day) ?? [])];
                  const outside = day.slice(0, 7) !== anchor.slice(0, 7);
                  return (
                    <Pressable
                      key={day}
                      onPress={() => setSelected(day)}
                      accessibilityLabel={`${shortDate(day)}: ${list.length + fromCoach.length ? `${list.length + fromCoach.length} buổi tập` : 'chưa có buổi tập'}`}
                      style={{ flex: 1, minHeight: 58, alignItems: 'center', gap: 4, paddingVertical: 6, borderRadius: 12, backgroundColor: outside ? 'transparent' : colors.sf, borderWidth: day === selected ? 2 : 1, borderColor: day === selected ? colors.ink : colors.line }}
                    >
                      <View style={{ minWidth: 22, height: 22, paddingHorizontal: 4, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: day === now ? colors.ac : 'transparent' }}>
                        <Text style={{ fontFamily: fonts.display, fontSize: 13, color: outside ? colors.mut : colors.ink }}>{Number(day.slice(8))}</Text>
                      </View>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 3 }}>
                        {fromCoach.slice(0, 4).map((w) => {
                          const st = displayStatus(w, now);
                          return <View key={w.id} style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: toneOf(w.title).color, borderWidth: 1, borderColor: 'rgba(18,19,20,0.25)', opacity: st === 'MISSED' || st === 'SKIPPED' ? 0.35 : 1 }} />;
                        })}
                        {list.slice(0, Math.max(0, 4 - fromCoach.length)).map((w) => {
                          const st = displayStatus(w, now);
                          return <View key={w.id} style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: workoutTypeInfo(w.type).color, borderWidth: 1, borderColor: 'rgba(18,19,20,0.25)', opacity: st === 'MISSED' || st === 'SKIPPED' ? 0.35 : 1 }} />;
                        })}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ))}
            {dayBlock(selected, false)}
          </>
        )}

        <MyGroups onFail={fail} onChanged={() => void load()} />
      </ScrollView>

      <Sheet open={!!opened} onClose={() => setOpenAssigned(undefined)} {...(opened ? { title: opened.title } : {})}>
        {opened ? (
          <>
            <Text style={{ fontFamily: fonts.body, fontSize: 13.5, color: colors.mut }}>
              <Text style={{ fontFamily: fonts.semi, color: colors.ink }}>{weekdayShort(opened.date)} {shortDate(opened.date)}</Text>
              {opened.plannedKm !== undefined ? ` · ${kmText(opened.plannedKm)} dự kiến` : ''} · HLV {opened.group.coachName}, nhóm {opened.group.name}
            </Text>
            <StepsList steps={workoutSteps(opened.detail)} />
            <AssignedActions workout={opened} onFail={fail} onChange={(w) => setAssigned((list) => list.map((x) => (x.id === w.id ? w : x)))} />
            <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.mut }}>Bài do HLV giao: chỉ HLV sửa được nội dung. Bạn đánh dấu và gửi phản hồi.</Text>
          </>
        ) : null}
      </Sheet>

      <PersonalSheet key={openedPersonal?.id ?? 'none'} day={openedPersonal} today={now} onClose={() => setOpenPersonal(undefined)} onChange={updatePersonal} onDeleted={() => { setOpenPersonal(undefined); void load(); }} onFail={fail} />

      <WorkoutSheet
        key={editing ? `${editing.workout?.id ?? 'new'}-${editing.date}` : 'closed'}
        open={!!editing}
        date={editing?.date ?? now}
        {...(editing?.workout ? { workout: editing.workout } : {})}
        onClose={() => setEditing(undefined)}
        onSaved={() => {
          setEditing(undefined);
          void load();
        }}
        onFail={fail}
      />
    </View>
  );
}

function AddButton({ onPress, wide }: { onPress: () => void; wide?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Thêm buổi tập"
      style={({ pressed }) => ({ alignSelf: wide ? 'flex-start' : 'auto', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: pressed ? colors.ink : 'rgba(18,19,20,0.25)' })}
    >
      <Text style={{ fontFamily: fonts.semi, fontSize: 13.5, color: colors.mut }}>+ Thêm</Text>
    </Pressable>
  );
}

/** A day written as free text: from a coach (label "HLV · nhóm") or pasted by the Runner ("Tự dán"). */
function AssignedCard({ workout, label, today, onOpen }: { workout: AssignedWorkout | PersonalPlanDay; label: string; today: IsoDate; onOpen: () => void }) {
  const tone = toneOf(workout.title);
  const shown = displayStatus(workout, today);
  const bad = shown === 'MISSED' || shown === 'SKIPPED';
  return (
    <Pressable onPress={onOpen} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 14, backgroundColor: colors.bg, overflow: 'hidden' }}>
      <View style={{ width: 6, alignSelf: 'stretch', backgroundColor: tone.color }} />
      <View style={{ flex: 1, paddingVertical: 10, paddingLeft: 12, gap: 3 }}>
        <View style={{ alignSelf: 'flex-start', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 99, backgroundColor: colors.ink }}>
          <Text style={{ fontFamily: fonts.semi, fontSize: 10.5, color: colors.bg }}>{label}</Text>
        </View>
        <Text style={{ fontFamily: fonts.display, fontSize: 15.5, color: colors.ink, textDecorationLine: workout.status === 'DONE' ? 'line-through' : 'none' }}>
          {workout.title}
          {workout.plannedKm !== undefined && workout.plannedKm > 0 ? ` · ${kmText(workout.plannedKm)}` : ''}
        </Text>
        {workout.detail ? <Text numberOfLines={2} style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.mut }}>{workout.detail}</Text> : null}
      </View>
      <View style={{ marginHorizontal: 10, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, backgroundColor: workout.status === 'DONE' ? colors.ok : bad ? colors.badbg : colors.sf2 }}>
        <Text style={{ fontFamily: fonts.semi, fontSize: 11, color: workout.status === 'DONE' ? '#fff' : bad ? '#8a1418' : colors.mut }}>{WORKOUT_STATUS_LABEL[shown]}</Text>
      </View>
    </Pressable>
  );
}

/** One pasted day: steps, done / skipped, edit (the Runner wrote it), delete. */
function PersonalSheet({ day, today, onClose, onChange, onDeleted, onFail }: {
  day: PersonalPlanDay | undefined;
  today: IsoDate;
  onClose: () => void;
  onChange: (d: PersonalPlanDay) => void;
  onDeleted: () => void;
  onFail: (e: unknown, fallback: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState(day?.date ?? today);
  const [title, setTitle] = useState(day?.title ?? '');
  const [detail, setDetail] = useState(day?.detail ?? '');
  const [km, setKm] = useState(day?.plannedKm !== undefined ? String(day.plannedKm).replace('.', ',') : '');
  const [busy, setBusy] = useState(false);
  if (!day) return <Sheet open={false} onClose={onClose}>{null}</Sheet>;

  const save = async () => {
    const k = km.trim() === '' ? null : num(km);
    if (k === undefined) return Alert.alert('Số km không hợp lệ.');
    setBusy(true);
    try {
      const r = await updatePlanDay(day.id, { date, title, detail, plannedKm: k });
      onChange(r.day);
      setEditing(false);
      if (r.day.date !== day.date) onDeleted(); // moved: reload the period
    } catch (e) {
      await onFail(e, 'Không lưu được.');
    } finally {
      setBusy(false);
    }
  };
  const remove = () =>
    Alert.alert(`Xoá bài "${day.title}"?`, `Ngày ${shortDate(day.date)}. Không khôi phục được.`, [
      { text: 'Giữ lại', style: 'cancel' },
      {
        text: 'Xoá',
        style: 'destructive',
        onPress: async () => {
          try {
            await deletePlanDay(day.id);
            onDeleted();
          } catch (e) {
            await onFail(e, 'Không xoá được.');
          }
        },
      },
    ]);

  return (
    <Sheet open onClose={onClose} title={day.title}>
      <Text style={{ fontFamily: fonts.body, fontSize: 13.5, color: colors.mut }}>
        <Text style={{ fontFamily: fonts.semi, color: colors.ink }}>{weekdayShort(day.date)} {shortDate(day.date)}</Text>
        {day.plannedKm !== undefined ? ` · ${kmText(day.plannedKm)} dự kiến` : ''} · giáo án bạn tự dán
      </Text>
      {editing ? (
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <RoundButton label="Ngày trước" tone="sf" size={38} onPress={() => setDate(addDays(date, -1))}><Chevron dir="left" size={7} /></RoundButton>
            <Text style={{ flex: 1, textAlign: 'center', fontFamily: fonts.display, fontSize: 17, color: colors.ink }}>{weekdayShort(date)} {shortDate(date)}</Text>
            <RoundButton label="Ngày sau" tone="sf" size={38} onPress={() => setDate(addDays(date, 1))}><Chevron size={7} /></RoundButton>
          </View>
          <Field label="Tên bài" value={title} onChangeText={setTitle} maxLength={40} />
          <Field label="Mô tả" value={detail} onChangeText={setDetail} maxLength={1000} multiline style={{ height: 110, paddingTop: 14, textAlignVertical: 'top' }} />
          <Field label="Km dự kiến" value={km} onChangeText={setKm} keyboardType="decimal-pad" placeholder="Bỏ trống nếu không ghi" />
          <Button title="Lưu" onPress={() => void save()} busy={busy} disabled={!title.trim()} />
          <Button title="Huỷ" tone="soft" onPress={() => setEditing(false)} />
        </View>
      ) : (
        <>
          <StepsList steps={workoutSteps(day.detail)} />
          <PersonalStatus day={day} onChange={onChange} onFail={onFail} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Sửa" tone="soft" height={46} style={{ flex: 1 }} onPress={() => setEditing(true)} />
            <Button title="Xoá" tone="soft" height={46} style={{ flex: 1 }} onPress={remove} />
          </View>
        </>
      )}
    </Sheet>
  );
}

function WorkoutCard({ workout, today, onOpen, onStatus }: { workout: Workout; today: IsoDate; onOpen: () => void; onStatus: (st: WorkoutStatus) => void }) {
  const info = workoutTypeInfo(workout.type);
  const shown = displayStatus(workout, today);
  const isDone = workout.status === 'DONE';
  const bad = shown === 'MISSED' || shown === 'SKIPPED';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 14, backgroundColor: colors.bg, overflow: 'hidden' }}>
      <View style={{ width: 6, alignSelf: 'stretch', backgroundColor: info.color }} />
      <Pressable onPress={onOpen} accessibilityRole="button" style={{ flex: 1, paddingVertical: 10, paddingLeft: 12, gap: 2 }}>
        <Text style={{ fontFamily: fonts.display, fontSize: 15.5, color: colors.ink, textDecorationLine: isDone ? 'line-through' : 'none' }}>{info.label}</Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.ink, textDecorationLine: isDone ? 'line-through' : 'none' }}>{describeWorkout(workout)}</Text>
        {workout.notes ? <Text numberOfLines={1} style={{ fontFamily: fonts.body, fontSize: 12, color: colors.mut }}>{workout.notes}</Text> : null}
      </Pressable>
      {bad ? (
        <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, backgroundColor: colors.badbg }}>
          <Text style={{ fontFamily: fonts.semi, fontSize: 11, color: '#8a1418' }}>{WORKOUT_STATUS_LABEL[shown]}</Text>
        </View>
      ) : null}
      <Pressable
        onPress={() => onStatus(isDone ? 'PLANNED' : 'DONE')}
        accessibilityRole="button"
        accessibilityLabel={isDone ? 'Bỏ đánh dấu hoàn thành' : 'Đánh dấu hoàn thành'}
        style={{ width: 40, height: 40, margin: 8, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: isDone ? colors.ok : 'rgba(18,19,20,0.2)', backgroundColor: isDone ? colors.ok : colors.sf }}
      >
        <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: isDone ? '#fff' : colors.mut }}>✓</Text>
      </Pressable>
    </View>
  );
}

function Choice({ label, on, onPress, color, ink }: { label: string; on: boolean; onPress: () => void; color?: string; ink?: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 13, paddingVertical: 10, borderRadius: 13, backgroundColor: on ? (color ?? colors.ink) : colors.sf, borderWidth: on ? 0 : 1.5, borderColor: colors.line }}
    >
      {color && !on ? <View style={{ width: 10, height: 10, borderRadius: 4, backgroundColor: color, borderWidth: 1, borderColor: 'rgba(18,19,20,0.2)' }} /> : null}
      <Text style={{ fontFamily: fonts.semi, fontSize: 14, color: on ? (ink ?? colors.bg) : colors.ink }}>{label}</Text>
    </Pressable>
  );
}

function WorkoutSheet({ open, workout, date, onClose, onSaved, onFail }: { open: boolean; workout?: Workout; date: IsoDate; onClose: () => void; onSaved: () => void; onFail: (e: unknown, fallback: string) => Promise<void> }) {
  const [type, setType] = useState<WorkoutType>(workout?.type ?? 'EASY');
  const [day, setDay] = useState<IsoDate>(workout?.date ?? date);
  const [km, setKm] = useState(workout?.distanceMeters !== undefined ? String(workout.distanceMeters / 1000).replace('.', ',') : '');
  const [minutes, setMinutes] = useState(workout?.durationSeconds !== undefined ? String(Math.round(workout.durationSeconds / 60)) : '');
  const [pace, setPace] = useState(workout?.targetPaceSecondsPerKm !== undefined ? formatPaceSeconds(workout.targetPaceSecondsPerKm) : '');
  const [notes, setNotes] = useState(workout?.notes ?? '');
  const [status, setStatus] = useState<WorkoutStatus>(workout?.status ?? 'PLANNED');
  const [reps, setReps] = useState(workout?.intervals ? String(workout.intervals.reps) : '');
  const [repMeters, setRepMeters] = useState(workout?.intervals ? String(workout.intervals.repMeters) : '');
  const [repPace, setRepPace] = useState(workout?.intervals ? formatPaceSeconds(workout.intervals.repPaceSecondsPerKm) : '');
  const [rest, setRest] = useState(workout?.intervals ? String(workout.intervals.restSeconds) : '');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setError(undefined);
    const distance = num(km);
    const duration = num(minutes);
    const paceS = parsePaceInput(pace);
    if (km.trim() && distance === undefined) return setError('Cự ly phải là số km, ví dụ 8 hoặc 8,5.');
    if (minutes.trim() && duration === undefined) return setError('Thời lượng phải là số phút.');
    if (pace.trim() && paceS === undefined) return setError('Pace mục tiêu ghi dạng phút:giây, ví dụ 5:30.');
    const body: Record<string, unknown> = {
      date: day,
      type,
      status,
      notes: notes.trim() || null,
      distanceMeters: distance !== undefined ? Math.round(distance * 1000) : null,
      durationSeconds: duration !== undefined ? Math.round(duration * 60) : null,
      targetPaceSecondsPerKm: paceS ?? null,
      intervals: null,
    };
    if (type === 'INTERVAL') {
      const r = num(reps);
      const m = num(repMeters);
      const p = parsePaceInput(repPace);
      const sec = num(rest);
      if (r === undefined || m === undefined || p === undefined || sec === undefined)
        return setError('Interval cần số hiệp, cự ly mỗi hiệp (m), pace mỗi hiệp (phút:giây) và thời gian nghỉ (giây).');
      body['intervals'] = { reps: r, repMeters: m, repPaceSecondsPerKm: p, restSeconds: sec };
    } else if (distance === undefined && duration === undefined) return setError('Hãy nhập cự ly hoặc thời lượng.');
    setBusy(true);
    try {
      if (workout) await updateWorkout(workout.id, body);
      else await createWorkout(body);
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.status !== 401) setError(e.message);
      else await onFail(e, 'Không lưu được.');
    } finally {
      setBusy(false);
    }
  };

  const remove = () => {
    if (!workout) return;
    Alert.alert('Xoá buổi tập?', `${workoutTypeInfo(workout.type).label} ngày ${shortDate(workout.date)}`, [
      { text: 'Huỷ', style: 'cancel' },
      {
        text: 'Xoá',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            await deleteWorkout(workout.id);
            onSaved();
          } catch (e) {
            await onFail(e, 'Không xoá được.');
            setBusy(false);
          }
        },
      },
    ]);
  };

  const info = workoutTypeInfo(type);
  return (
    <Sheet open={open} onClose={onClose} title={workout ? 'Sửa buổi tập' : 'Thêm buổi tập'}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {WORKOUT_TYPES.map((t) => (
          <Choice key={t.type} label={t.label} on={type === t.type} color={t.color} ink={t.ink} onPress={() => setType(t.type)} />
        ))}
      </View>
      <Text style={{ fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.mut }}>{info.description}</Text>

      <View>
        <Text style={[s.label, { marginTop: 0 }]}>Ngày</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <RoundButton label="Ngày trước" tone="sf" size={44} onPress={() => setDay(addDays(day, -1))}>
            <Chevron dir="left" />
          </RoundButton>
          <Text style={{ flex: 1, textAlign: 'center', fontFamily: fonts.display, fontSize: 18, color: colors.ink }}>
            {weekdayShort(day)} · {shortDate(day)}/{day.slice(0, 4)}
          </Text>
          <RoundButton label="Ngày sau" tone="sf" size={44} onPress={() => setDay(addDays(day, 1))}>
            <Chevron />
          </RoundButton>
        </View>
      </View>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Field label="Cự ly (km)" value={km} onChangeText={setKm} keyboardType="decimal-pad" placeholder="8" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Thời lượng (phút)" value={minutes} onChangeText={setMinutes} keyboardType="number-pad" placeholder="45" />
        </View>
      </View>
      <Field label="Pace mục tiêu" hint="phút:giây mỗi km" value={pace} onChangeText={setPace} keyboardType="numbers-and-punctuation" placeholder="5:30" />
      {type !== 'INTERVAL' ? <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.mut }}>Nhập cự ly hoặc thời lượng (một trong hai là đủ).</Text> : null}

      {type === 'INTERVAL' ? (
        <View style={{ gap: 10, padding: 12, borderRadius: 18, backgroundColor: colors.sf2 }}>
          <Text style={{ fontFamily: fonts.semi, fontSize: 11, letterSpacing: 1.5, color: colors.mut }}>CÁC HIỆP</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Field label="Số hiệp" value={reps} onChangeText={setReps} keyboardType="number-pad" placeholder="6" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Mỗi hiệp (m)" value={repMeters} onChangeText={setRepMeters} keyboardType="number-pad" placeholder="800" />
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Field label="Pace hiệp" value={repPace} onChangeText={setRepPace} keyboardType="numbers-and-punctuation" placeholder="4:00" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Nghỉ (giây)" value={rest} onChangeText={setRest} keyboardType="number-pad" placeholder="90" />
            </View>
          </View>
        </View>
      ) : null}

      <Field label="Ghi chú" value={notes} onChangeText={setNotes} maxLength={500} multiline placeholder="Ví dụ: chạy công viên" style={{ height: 80, paddingTop: 14, textAlignVertical: 'top' }} />

      <View>
        <Text style={[s.label, { marginTop: 0 }]}>Trạng thái</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(['PLANNED', 'DONE', 'SKIPPED'] as const).map((st) => (
            <Choice key={st} label={WORKOUT_STATUS_LABEL[st]} on={status === st} onPress={() => setStatus(st)} />
          ))}
        </View>
      </View>

      {error ? <Text style={s.err}>{error}</Text> : null}
      <Button title={workout ? 'Lưu thay đổi' : 'Thêm buổi tập'} onPress={() => void save()} busy={busy} />
      {workout ? <Button title="Xoá buổi tập" tone="soft" onPress={remove} disabled={busy} /> : null}
    </Sheet>
  );
}
