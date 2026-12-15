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
import { celebrate } from '../celebrate';
import { syncWorkoutReminders } from '../workout-reminders';
import { addPlanDays, ApiError, createWorkout, deletePlanDay, deleteWorkout, listWorkouts, updatePlanDay, updateWorkout } from '../api';
import { AssignedActions, kmText, MyGroups, PersonalStatus, StepsList, toneOf, TrainingTabs, type TrainingTab } from '../plan-ui';
import { PlanPaste } from './coach-screen';
import { clearAuth } from '../storage';
import { colors, fonts, s } from '../theme';
import { BackButton, Button, Chevron, Chip, Field, Icon, RoundButton, Sheet } from '../ui';

type View_ = 'week' | 'month';
const MONTHS = ['Tháng 1', 'Tháng 2', 'Tháng 3', 'Tháng 4', 'Tháng 5', 'Tháng 6', 'Tháng 7', 'Tháng 8', 'Tháng 9', 'Tháng 10', 'Tháng 11', 'Tháng 12'];
const WEEK_HEAD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const todayVN = () => localDate(Date.now());
const num = (text: string) => {
  const v = Number(text.trim().replace(',', '.'));
  return text.trim() && Number.isFinite(v) ? v : undefined;
};

/** Training plan: a week or a month; add, edit, delete, mark done. Own data only (the server checks). */
export function TrainingScreen({ onBack, onTab, onSignedOut }: { onBack: () => void; onTab: (tab: TrainingTab) => void; onSignedOut: () => void }) {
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
  const [menu, setMenu] = useState(false);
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
      void syncWorkoutReminders();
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
      if (status === 'DONE' && w.status !== 'DONE') celebrate({ title: workoutTypeInfo(w.type).label, planned: describeWorkout(w) || undefined });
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
  // The km of the workouts marked done (what was planned for them: runs are not matched to workouts).
  const doneKm =
    inPeriod.filter((w) => w.status === 'DONE').reduce((sum, w) => sum + (w.distanceMeters ?? (w.intervals ? w.intervals.reps * w.intervals.repMeters : 0)), 0) / 1000 +
    assignedInPeriod.filter((w) => w.status === 'DONE').reduce((sum, w) => sum + (w.plannedKm ?? 0), 0);
  const fmtKm = (v: number) => v.toLocaleString('vi-VN', { maximumFractionDigits: 1 });
  /** Where "+" at the top adds: the day picked in the month, else today when it is in the week shown, else its Monday. */
  const addDay = view === 'month' ? selected : week.includes(now) ? now : week[0]!;
  const count = inPeriod.length + assignedInPeriod.length;

  /** One day as a row: its label on the left, its workouts as cards; a rest day is one faint dashed line with "+". */
  const dayRow = (day: IsoDate) => {
    const list = byDay.get(day) ?? [];
    const fromCoach = assignedByDay.get(day) ?? [];
    const pasted = personalByDay.get(day) ?? [];
    const empty = list.length + fromCoach.length + pasted.length === 0;
    const isToday = day === now;
    return (
      <View key={day} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
        <Pressable onPress={() => setEditing({ date: day })} accessibilityRole="button" accessibilityLabel={`Thêm buổi tập ngày ${shortDate(day)}`} style={{ width: 46, alignItems: 'center', paddingTop: empty ? 6 : 9 }}>
          <Text style={{ fontFamily: fonts.semi, fontSize: 11, letterSpacing: 0.6, color: colors.mut }}>{weekdayShort(day)}</Text>
          <Text style={{ fontFamily: fonts.numBold, fontSize: 18, color: day < now ? colors.mut : colors.ink }}>{Number(day.slice(8))}</Text>
        </Pressable>
        <View style={{ flex: 1, gap: 6 }}>
          {empty ? (
            <Pressable onPress={() => setEditing({ date: day })} accessibilityRole="button" accessibilityLabel={`Ngày ${shortDate(day)} nghỉ. Thêm buổi tập`} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 20, borderWidth: isToday ? 2 : 1, borderStyle: isToday ? 'solid' : 'dashed', borderColor: isToday ? colors.ink : 'rgba(18,19,20,0.2)', backgroundColor: pressed ? colors.sf : 'transparent' })}>
              <Text style={{ fontFamily: fonts.body, fontSize: 13.5, color: colors.mut }}>{isToday ? 'Hôm nay nghỉ' : 'Nghỉ'}</Text>
              <Icon name="plus" size={18} color={colors.mut} />
            </Pressable>
          ) : (
            <>
              {fromCoach.map((w) => (
                <PlanRow key={w.id} title={w.title} km={w.plannedKm !== undefined && w.plannedKm > 0 ? kmText(w.plannedKm) : undefined} color={toneOf(w.title).color} tag="HLV" status={displayStatus(w, now)} today={isToday} onPress={() => setOpenAssigned(w.id)} />
              ))}
              {pasted.map((d) => (
                <PlanRow key={d.id} title={d.title} km={d.plannedKm !== undefined && d.plannedKm > 0 ? kmText(d.plannedKm) : undefined} color={toneOf(d.title).color} tag="Tự dán" status={displayStatus(d, now)} today={isToday} onPress={() => setOpenPersonal(d.id)} />
              ))}
              {list.map((w) => (
                <PlanRow key={w.id} title={workoutTypeInfo(w.type).label} km={describeWorkout(w) || undefined} color={workoutTypeInfo(w.type).color} status={displayStatus(w, now)} today={isToday} onPress={() => setEditing({ workout: w, date: w.date })} />
              ))}
            </>
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 48, gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <BackButton onPress={onBack} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <RoundButton label={`Thêm buổi tập ngày ${shortDate(addDay)}`} tone="sf" onPress={() => setEditing({ date: addDay })}>
              <Icon name="plus" size={22} />
            </RoundButton>
            <RoundButton label="Thêm" tone="sf" onPress={() => setMenu(true)}>
              <Icon name="ellipsis" />
            </RoundButton>
          </View>
        </View>
        <TrainingTabs active="plan" onTab={onTab} />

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
        ) : null}

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <RoundButton label={view === 'week' ? 'Tuần trước' : 'Tháng trước'} tone="sf" size={42} onPress={() => move(-1)}>
            <Chevron dir="left" />
          </RoundButton>
          <Pressable onPress={() => { setAnchor(now); setSelected(now); }} accessibilityRole="button" accessibilityHint="Về hôm nay" style={{ flex: 1 }}>
            <Text style={{ textAlign: 'center', fontFamily: fonts.display, fontSize: 18, letterSpacing: -0.2, color: colors.ink }}>{label}</Text>
          </Pressable>
          <RoundButton label={view === 'week' ? 'Tuần sau' : 'Tháng sau'} tone="sf" size={42} onPress={() => move(1)}>
            <Chevron />
          </RoundButton>
        </View>
        {workouts ? (
          <View
            style={{ paddingVertical: 12, paddingHorizontal: 14, borderRadius: 22, backgroundColor: colors.sf, borderWidth: 1, borderColor: colors.line, gap: 8 }}
            accessibilityLabel={`${fmtKm(doneKm)} trên ${fmtKm(plannedKm)} km theo kế hoạch đã hoàn thành, ${done} trên ${count} buổi`}
          >
            <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
              <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.mut }}>
                <Text style={{ fontFamily: fonts.numBold, fontSize: 16, color: colors.ink }}>{fmtKm(doneKm)}</Text> / {fmtKm(plannedKm)} km
              </Text>
              <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.mut }}>{done} / {count} buổi</Text>
            </View>
            <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.sf2, overflow: 'hidden' }}>
              {(plannedKm > 0 ? doneKm / plannedKm : count > 0 ? done / count : 0) > 0 ? (
                <View style={{ width: `${Math.min(100, (plannedKm > 0 ? doneKm / plannedKm : done / count) * 100)}%`, height: '100%', borderRadius: 4, backgroundColor: colors.ac, borderRightWidth: 2, borderRightColor: colors.ink }} />
              ) : null}
            </View>
          </View>
        ) : null}
        {error ? <Text style={s.err}>{error}</Text> : null}
        {!workouts && !error ? <ActivityIndicator color={colors.ink} /> : null}

        {view === 'week' ? (
          <View style={{ gap: 7 }}>{week.map((d) => dayRow(d))}</View>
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
            <View style={{ marginTop: 4 }}>{dayRow(selected)}</View>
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

      <Sheet open={menu} onClose={() => setMenu(false)}>
        {[
          { label: 'Dán giáo án', onPress: () => setPasting(true) },
          { label: view === 'week' ? 'Xem theo tháng' : 'Xem theo tuần', onPress: () => setView(view === 'week' ? 'month' : 'week') },
        ].map((m) => (
          <Pressable
            key={m.label}
            onPress={() => {
              setMenu(false);
              m.onPress();
            }}
            style={({ pressed }) => ({ height: 52, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 16, backgroundColor: pressed ? colors.sf2 : colors.sf, borderWidth: 1, borderColor: colors.line })}
          >
            <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: colors.ink }}>{m.label}</Text>
          </Pressable>
        ))}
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

/**
 * One workout in the week: a square in its colour, its name and km, and where it stands: a green check when done,
 * "Bỏ lỡ" when skipped or past, "Hôm nay" today. Coach's and pasted days carry a small tag.
 */
function PlanRow({ title, km, color, tag, status, today, onPress }: { title: string; km?: string | undefined; color: string; tag?: string; status: ReturnType<typeof displayStatus>; today: boolean; onPress: () => void }) {
  const done = status === 'DONE';
  const bad = status === 'MISSED' || status === 'SKIPPED';
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}${km ? `, ${km}` : ''}, ${WORKOUT_STATUS_LABEL[status]}`} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 20, backgroundColor: pressed ? colors.sf2 : colors.sf, borderWidth: today ? 2 : 1, borderColor: today ? colors.ink : colors.line })}>
      <View style={{ width: 12, height: 12, borderRadius: 4, backgroundColor: color, opacity: bad ? 0.4 : 1 }} />
      <Text style={{ flex: 1, fontFamily: fonts.semi, fontSize: 15, color: bad ? colors.mut : colors.ink }} numberOfLines={1}>
        {title}
        {km ? <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.mut }}> · {km}</Text> : null}
      </Text>
      {tag ? (
        <View style={{ paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6, borderWidth: 1, borderColor: colors.mut }}>
          <Text style={{ fontFamily: fonts.semi, fontSize: 9.5, letterSpacing: 0.8, color: colors.mut }}>{tag.toUpperCase()}</Text>
        </View>
      ) : null}
      {done ? (
        <Icon name="check" size={20} color={colors.ok} strokeWidth={2.6} />
      ) : bad ? (
        <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, backgroundColor: colors.badbg }}>
          <Text style={{ fontFamily: fonts.semi, fontSize: 11, color: '#8a1418' }}>{WORKOUT_STATUS_LABEL[status]}</Text>
        </View>
      ) : today ? (
        <Chip text="Hôm nay" tone="ac" />
      ) : null}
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
      if (status === 'DONE' && workout?.status !== 'DONE') celebrate({ title: workoutTypeInfo(type).label });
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
