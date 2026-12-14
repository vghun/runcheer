import {
  addDays,
  describeWorkout,
  localDate,
  ownWorkoutSteps,
  shortDayLabel,
  todayFocus,
  isPlanItem,
  workoutSteps,
  workoutTypeInfo,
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
import { ApiError, listWorkouts, updateWorkout } from '../api';
import { AssignedActions, kmText, PersonalStatus, StepsList, toneOf } from '../plan-ui';
import { clearAuth } from '../storage';
import { colors, fonts, s } from '../theme';
import { BackButton, Button } from '../ui';

const WEEKDAY_LONG = ['THỨ HAI', 'THỨ BA', 'THỨ TƯ', 'THỨ NĂM', 'THỨ SÁU', 'THỨ BẢY', 'CHỦ NHẬT'];
const LOOK_AHEAD_DAYS = 30;

const colorsOf = (item: FocusItem) => (isPlanItem(item) ? toneOf(item.workout.title) : workoutTypeInfo(item.workout.type));
const titleOf = (item: FocusItem) => (isPlanItem(item) ? item.workout.title : workoutTypeInfo(item.workout.type).label);
const kmOf = (item: FocusItem) =>
  isPlanItem(item) ? (item.workout.plannedKm !== undefined ? kmText(item.workout.plannedKm) : undefined) : describeWorkout(item.workout) || undefined;

/** "Bài tập hôm nay": today's workout step by step; the calendar is one tap away. */
export function TrainingTodayScreen({ onBack, onCalendar, onCoach, onSignedOut }: { onBack: () => void; onCalendar: () => void; onCoach: () => void; onSignedOut: () => void }) {
  const [today] = useState<IsoDate>(() => localDate(Date.now()));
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
      const r = await listWorkouts(today, addDays(today, LOOK_AHEAD_DAYS));
      setOwn(r.workouts);
      setAssigned(r.assigned ?? []);
      setPersonal(r.personal ?? []);
      setError(undefined);
    } catch (e) {
      await fail(e, 'Không tải được lịch tập.');
    }
  }, [today, fail]);
  useEffect(() => void load(), [load]);

  const focus = own ? todayFocus(own, assigned, today, personal) : undefined;
  const weekday = WEEKDAY_LONG[(new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7];

  const setOwnStatus = async (w: Workout, status: WorkoutStatus) => {
    try {
      const r = await updateWorkout(w.id, { status });
      setOwn((list) => list?.map((x) => (x.id === w.id ? r.workout : x)));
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
        <Text style={{ fontFamily: fonts.semi, fontSize: 12, letterSpacing: 1.5, color: colors.mut }}>
          {weekday}, {Number(today.slice(8))}/{Number(today.slice(5, 7))}
        </Text>
        {error ? <Text style={s.err}>{error}</Text> : null}
        {!focus && !error ? <ActivityIndicator color={colors.ink} /> : null}

        {focus && focus.today.length === 0 ? (
          <View style={{ gap: 10, padding: 22, borderRadius: 28, backgroundColor: colors.sf, borderWidth: 1, borderColor: colors.line }}>
            <Text style={{ fontFamily: fonts.display, fontSize: 36, lineHeight: 38, letterSpacing: -1.4, color: colors.ink }}>Hôm nay không có bài tập</Text>
            <Text style={s.p}>Bạn có thể tự thêm bài hoặc dán cả giáo án trong lịch, hoặc nhập mã mời của HLV để nhận giáo án.</Text>
          </View>
        ) : null}

        {focus?.today.map((item, i) => {
          const c = colorsOf(item);
          const shown = item.workout.status === 'PLANNED' && item.workout.date < today ? 'MISSED' : item.workout.status;
          return (
            <View key={item.workout.id} style={{ gap: 18, padding: 20, borderRadius: 30, backgroundColor: colors.blk }}>
              <View style={{ gap: 2 }}>
                <Text style={{ fontFamily: fonts.medium, fontSize: 17, color: colors.blkmut }}>{i === 0 ? 'Bài tập hôm nay của bạn là' : 'Thêm một bài hôm nay'}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Text style={{ flexShrink: 1, fontFamily: fonts.display, fontSize: 52, lineHeight: 56, letterSpacing: -2.4, color: colors.onblk }}>{titleOf(item)}</Text>
                  <View style={{ width: 16, height: 16, borderRadius: 5, backgroundColor: c.color, marginTop: 8 }} />
                </View>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {isPlanItem(item) && item.workout.plannedKm !== undefined && item.workout.plannedKm > 0 ? (
                  <Chip text={`${kmText(item.workout.plannedKm)} dự kiến`} bg={colors.ac} ink={colors.acInk} />
                ) : null}
                <Chip text={item.kind === 'ASSIGNED' ? `HLV ${item.workout.group.coachName} · ${item.workout.group.name}` : item.kind === 'PERSONAL' ? 'Giáo án bạn tự dán' : 'Bài bạn tự thêm'} bg="rgba(255,255,255,0.09)" ink={colors.onblk} />
                {item.workout.status !== 'PLANNED' ? (
                  <Chip text={WORKOUT_STATUS_LABEL[shown]} bg={item.workout.status === 'DONE' ? colors.ok : colors.bad} ink="#fff" />
                ) : null}
              </View>
              <StepsList steps={isPlanItem(item) ? workoutSteps(item.workout.detail) : ownWorkoutSteps(item.workout)} dark accent={c} />
              {item.kind === 'OWN' && item.workout.notes ? (
                <Text style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.onblk }}>{item.workout.notes}</Text>
              ) : null}
              {item.kind === 'ASSIGNED' ? (
                <AssignedActions workout={item.workout} dark onFail={fail} onChange={(w) => setAssigned((list) => list.map((x) => (x.id === w.id ? w : x)))} />
              ) : item.kind === 'PERSONAL' ? (
                <PersonalStatus day={item.workout} dark onFail={fail} onChange={(d) => setPersonal((list) => list.map((x) => (x.id === d.id ? d : x)))} />
              ) : (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {(['DONE', 'SKIPPED'] as const).map((st) => {
                    const on = item.workout.status === st;
                    return (
                      <Pressable
                        key={st}
                        onPress={() => void setOwnStatus(item.workout, on ? 'PLANNED' : st)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        style={{ flex: 1, height: 54, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? (st === 'DONE' ? colors.ok : colors.bad) : st === 'DONE' ? colors.ac : 'rgba(255,255,255,0.1)' }}
                      >
                        <Text style={{ fontFamily: fonts.semi, fontSize: 15.5, color: on ? '#fff' : st === 'DONE' ? colors.acInk : colors.onblk }}>{st === 'DONE' ? '✓ Hoàn thành' : 'Bỏ lỡ'}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          );
        })}

        {focus?.next ? (
          <Pressable onPress={onCalendar} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 20, backgroundColor: colors.sf, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }}>
            <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 6, backgroundColor: colorsOf(focus.next).color }} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontFamily: fonts.semi, fontSize: 12.5, color: colors.mut }}>Bài kế tiếp · {shortDayLabel(focus.next.workout.date)}</Text>
              <Text style={{ fontFamily: fonts.display, fontSize: 19, color: colors.ink }}>
                {titleOf(focus.next)}
                {kmOf(focus.next) ? ` · ${kmOf(focus.next)}` : ''}
              </Text>
            </View>
            <Text style={{ fontFamily: fonts.semi, fontSize: 13, color: colors.mut }}>Lịch →</Text>
          </Pressable>
        ) : null}

        <Button title="Xem cả lịch" tone="ink" onPress={onCalendar} />
        <Button title="Nhóm HLV" tone="soft" onPress={onCoach} />
      </ScrollView>
    </View>
  );
}

function Chip({ text, bg, ink }: { text: string; bg: string; ink: string }) {
  return (
    <View style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 99, backgroundColor: bg }}>
      <Text style={{ fontFamily: fonts.semi, fontSize: 13.5, color: ink }}>{text}</Text>
    </View>
  );
}
