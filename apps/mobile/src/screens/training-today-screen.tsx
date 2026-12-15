import {
  describeWorkout,
  workoutTypeInfo,
  addDays,
  localDate,
  ownWorkoutSteps,
  shortDayLabel,
  weekDays,
  weekdayShort,
  todayFocus,
  isPlanItem,
  workoutSteps,
  WORKOUT_STATUS_LABEL,
  type AssignedWorkout,
  type FocusItem,
  type PersonalPlanDay,
  type IsoDate,
  type Workout,
  type WorkoutStatus,
} from '@runcheer/geo-core';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { celebrate } from '../celebrate';
import { ReminderSetting } from '../reminder-setting';
import { syncWorkoutReminders } from '../workout-reminders';
import { ApiError, listWorkouts, updateWorkout } from '../api';
import { AssignedActions, focusColors, focusKm, focusTitle, MarkButtons, PersonalStatus, StepsList, TrainingTabs, type TrainingTab } from '../plan-ui';
import { clearAuth } from '../storage';
import { colors, fonts, s } from '../theme';
import { BackButton, BlackBlock, Chip, Icon } from '../ui';

const LOOK_AHEAD_DAYS = 30;

const colorsOf = focusColors;
const titleOf = focusTitle;
const kmOf = focusKm;

/** "HLV Minh · Nhóm Sáng", "Giáo án bạn tự dán", "Bài bạn tự thêm". */
const whoOf = (item: FocusItem) => (item.kind === 'ASSIGNED' ? `HLV ${item.workout.group.coachName} · ${item.workout.group.name}` : item.kind === 'PERSONAL' ? 'Giáo án bạn tự dán' : 'Bài bạn tự thêm');

/**
 * "Hôm nay", first tab of Tập luyện: this week as a strip (a dot in the colour of each day's workout), today's workout
 * on black with its steps as a timeline, "Hoàn thành" / "Bỏ lỡ", and the next one.
 */
export function TrainingTodayScreen({ onBack, onTab, onSignedOut }: { onBack: () => void; onTab: (tab: TrainingTab) => void; onSignedOut: () => void }) {
  const [today] = useState<IsoDate>(() => localDate(Date.now()));
  const week = weekDays(today);
  const [own, setOwn] = useState<Workout[]>();
  const [assigned, setAssigned] = useState<AssignedWorkout[]>([]);
  const [personal, setPersonal] = useState<PersonalPlanDay[]>([]);
  const [error, setError] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);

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
      // From this Monday (the week strip) to a month ahead (the next workout).
      const r = await listWorkouts(weekDays(today)[0]!, addDays(today, LOOK_AHEAD_DAYS));
      setOwn(r.workouts);
      setAssigned(r.assigned ?? []);
      setPersonal(r.personal ?? []);
      setError(undefined);
      void syncWorkoutReminders();
    } catch (e) {
      await fail(e, 'Không tải được lịch tập.');
    }
  }, [today, fail]);
  useEffect(() => void load(), [load]);

  const focus = own ? todayFocus(own, assigned, today, personal) : undefined;
  /** The first workout of each day of this week (same order as today's: coach, pasted, own). */
  const firstOf = (day: IsoDate) => (own ? todayFocus(own, assigned, day, personal).today[0] : undefined);

  const setOwnStatus = async (w: Workout, status: WorkoutStatus) => {
    try {
      const r = await updateWorkout(w.id, { status });
      setOwn((list) => list?.map((x) => (x.id === w.id ? r.workout : x)));
      if (status === 'DONE' && w.status !== 'DONE') celebrate({ title: workoutTypeInfo(w.type).label, planned: describeWorkout(w) || undefined });
    } catch (e) {
      await fail(e, 'Không lưu được.');
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 48, gap: 14 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}
      >
        <BackButton onPress={onBack} />
        <TrainingTabs active="today" onTab={onTab} />

        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }} accessibilityLabel="Tuần này">
          {week.map((day) => {
            const first = firstOf(day);
            const on = day === today;
            return (
              <Pressable key={day} onPress={() => onTab('plan')} accessibilityRole="button" accessibilityLabel={`${weekdayShort(day)} ${Number(day.slice(8))}${first ? `: ${titleOf(first)}` : ''}`} style={{ width: 41, alignItems: 'center', gap: 6 }}>
                <Text style={{ fontFamily: fonts.semi, fontSize: 11, letterSpacing: 0.6, color: on ? colors.ink : colors.mut }}>{weekdayShort(day)}</Text>
                <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.ink : colors.sf, borderWidth: 1, borderColor: on ? colors.ink : colors.line }}>
                  <Text style={{ fontFamily: fonts.num, fontSize: 15, color: on ? colors.bg : day < today ? colors.mut : colors.ink }}>{Number(day.slice(8))}</Text>
                </View>
                <View style={{ width: 6, height: 6, borderRadius: 2, backgroundColor: first ? colorsOf(first).color : 'transparent' }} />
              </Pressable>
            );
          })}
        </View>

        {error ? <Text style={s.err}>{error}</Text> : null}
        {!focus && !error ? <ActivityIndicator color={colors.ink} /> : null}

        {focus && focus.today.length === 0 ? (
          <View style={{ gap: 8, padding: 20, borderRadius: 26, borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(18,19,20,0.28)' }}>
            <Text style={{ fontFamily: fonts.display, fontSize: 26, lineHeight: 32, letterSpacing: -0.4, color: colors.ink }}>Hôm nay không có bài</Text>
            <Text style={[s.p, { fontSize: 14, lineHeight: 21 }]}>Thêm bài hoặc dán giáo án ở tab Lịch; nhận giáo án của HLV bằng mã mời ở tab Nhóm.</Text>
          </View>
        ) : null}

        {focus?.today.map((item) => {
          const c = colorsOf(item);
          const km = kmOf(item);
          const shown = item.workout.status === 'PLANNED' && item.workout.date < today ? 'MISSED' : item.workout.status;
          return (
            <BlackBlock key={item.workout.id} style={{ paddingTop: 18, paddingHorizontal: 18, paddingBottom: 16, gap: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 12.5, color: colors.blkmut }} numberOfLines={1}>{whoOf(item)}</Text>
                {item.workout.status !== 'PLANNED' ? <Chip text={WORKOUT_STATUS_LABEL[shown]} tone={item.workout.status === 'DONE' ? 'ac' : 'onBlack'} /> : km && isPlanItem(item) ? <Chip text={km} tone="ac" /> : null}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 2 }}>
                <Text style={{ flexShrink: 1, fontFamily: fonts.num, fontSize: 44, lineHeight: 50, letterSpacing: -1, color: colors.onblk }}>{titleOf(item)}</Text>
                <View style={{ width: 14, height: 14, borderRadius: 5, backgroundColor: c.color, marginTop: 6 }} />
              </View>
              {!isPlanItem(item) && km ? <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: colors.blkmut, marginBottom: 2 }}>{km}</Text> : null}
              <StepsList steps={isPlanItem(item) ? workoutSteps(item.workout.detail) : ownWorkoutSteps(item.workout)} dark />
              {item.kind === 'OWN' && item.workout.notes ? (
                <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: colors.onblk, marginBottom: 4 }}>{item.workout.notes}</Text>
              ) : null}
              <View style={{ marginTop: 6 }}>
                {item.kind === 'ASSIGNED' ? (
                  <AssignedActions workout={item.workout} dark onFail={fail} onChange={(w) => setAssigned((list) => list.map((x) => (x.id === w.id ? w : x)))} />
                ) : item.kind === 'PERSONAL' ? (
                  <PersonalStatus day={item.workout} dark onFail={fail} onChange={(d) => setPersonal((list) => list.map((x) => (x.id === d.id ? d : x)))} />
                ) : (
                  <MarkButtons status={item.workout.status} dark onMark={(st) => void setOwnStatus(item.workout, st)} />
                )}
              </View>
            </BlackBlock>
          );
        })}

        {focus?.next ? (
          <Pressable onPress={() => onTab('plan')} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 22, backgroundColor: pressed ? colors.sf2 : colors.sf, borderWidth: 1, borderColor: colors.line })}>
            <View style={{ width: 12, height: 12, borderRadius: 4, backgroundColor: colorsOf(focus.next).color }} />
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={{ fontFamily: fonts.semi, fontSize: 12, color: colors.mut }}>Kế tiếp · {shortDayLabel(focus.next.workout.date)}</Text>
              <Text style={{ fontFamily: fonts.semi, fontSize: 16, color: colors.ink }} numberOfLines={1}>
                {titleOf(focus.next)}
                {kmOf(focus.next) ? ` · ${kmOf(focus.next)}` : ''}
              </Text>
            </View>
            <Icon name="chevron-right" />
          </Pressable>
        ) : null}
        <ReminderSetting />
      </ScrollView>
    </View>
  );
}
