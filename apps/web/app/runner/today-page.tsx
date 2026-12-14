'use client';

import {
  addDays,
  describeWorkout,
  localDate,
  ownWorkoutSteps,
  planTone,
  PLAN_TONES,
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
import Link from 'next/link';
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { AssignedActions, kmText, PersonalStatus, statusLabel, StepsList } from './plan-ui';
import { RunnerShell, useRunner } from './runner-shell';
import { TrainingTabs } from './training-tabs';

const WEEKDAY_LONG = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];
/** Coach workouts and the Runner's own ones are looked up this many days ahead for "next". */
const LOOK_AHEAD_DAYS = 30;

const itemStyle = (item: FocusItem) => {
  const c = isPlanItem(item) ? PLAN_TONES[planTone(item.workout.title)] : workoutTypeInfo(item.workout.type);
  return { '--wt': c.color, '--wt-ink': c.ink } as CSSProperties;
};
const itemTitle = (item: FocusItem) => (isPlanItem(item) ? item.workout.title : workoutTypeInfo(item.workout.type).label);
const itemKm = (item: FocusItem) =>
  isPlanItem(item) ? (item.workout.plannedKm !== undefined ? kmText(item.workout.plannedKm) : undefined) : describeWorkout(item.workout) || undefined;

/** /training: today's workout first, step by step. The calendar is one tap away (/training/plan). */
export function TodayPage() {
  return (
    <RunnerShell active="training">
      <TrainingTabs on="today" />
      <Today />
    </RunnerShell>
  );
}

function Today() {
  const { call } = useRunner();
  const [today] = useState<IsoDate>(() => localDate(Date.now()));
  const [own, setOwn] = useState<Workout[]>();
  const [assigned, setAssigned] = useState<AssignedWorkout[]>([]);
  const [personal, setPersonal] = useState<PersonalPlanDay[]>([]);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    try {
      const r = await call<{ workouts: Workout[]; assigned?: AssignedWorkout[]; personal?: PersonalPlanDay[] }>(`/training?from=${today}&to=${addDays(today, LOOK_AHEAD_DAYS)}`);
      setOwn(r.workouts);
      setAssigned(r.assigned ?? []);
      setPersonal(r.personal ?? []);
      setError(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được lịch tập.');
    }
  }, [call, today]);
  useEffect(() => void load(), [load]);

  const focus = own ? todayFocus(own, assigned, today, personal) : undefined;
  const weekday = WEEKDAY_LONG[(new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7];

  const setOwnStatus = async (w: Workout, status: WorkoutStatus) => {
    try {
      const r = await call<{ workout: Workout }>(`/training/${w.id}`, { method: 'PATCH', json: { status } });
      setOwn((list) => list?.map((x) => (x.id === w.id ? r.workout : x)));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không lưu được.');
    }
  };

  return (
    <div className="rn-page td-page">
      <span className="td-date">{weekday}, {Number(today.slice(8))}/{Number(today.slice(5, 7))}</span>
      {error && <p className="rn-err" role="alert">{error}</p>}
      {!focus && !error && <p className="rn-hint">Đang tải bài tập hôm nay…</p>}

      {focus && focus.today.length === 0 && (
        <section className="td-empty">
          <h1 className="td-title">Hôm nay không có bài tập</h1>
          <p>Bạn có thể tự thêm bài hoặc dán cả giáo án vào lịch, hoặc tham gia nhóm của HLV bằng mã mời để nhận giáo án.</p>
          <Link href="/training/plan" className="sp-btn rl-sm">Mở lịch tập</Link>
        </section>
      )}

      {focus?.today.map((item, i) =>
        item.kind === 'ASSIGNED' ? (
          <AssignedToday key={item.workout.id} workout={item.workout} today={today} first={i === 0} style={itemStyle(item)}
            onChange={(w) => setAssigned((list) => list.map((x) => (x.id === w.id ? w : x)))} />
        ) : item.kind === 'PERSONAL' ? (
          <PersonalToday key={item.workout.id} day={item.workout} today={today} first={i === 0} style={itemStyle(item)}
            onChange={(d) => setPersonal((list) => list.map((x) => (x.id === d.id ? d : x)))} />
        ) : (
          <OwnToday key={item.workout.id} workout={item.workout} today={today} first={i === 0} style={itemStyle(item)} onStatus={(s) => void setOwnStatus(item.workout, s)} />
        ),
      )}

      {focus?.next && (
        <Link href="/training/plan" className="td-next" style={itemStyle(focus.next)}>
          <div>
            <span>Bài kế tiếp · {shortDayLabel(focus.next.workout.date)}</span>
            <b>{itemTitle(focus.next)}{itemKm(focus.next) ? ` · ${itemKm(focus.next)}` : ''}</b>
          </div>
          <span>Xem cả lịch →</span>
        </Link>
      )}
    </div>
  );
}

function AssignedToday({ workout, today, first, style, onChange }: { workout: AssignedWorkout; today: IsoDate; first: boolean; style: CSSProperties; onChange: (w: AssignedWorkout) => void }) {
  const steps = workoutSteps(workout.detail);
  const status = statusLabel(workout.status, workout.date, today);
  return (
    <section className="td-hero" style={style} aria-label={`Bài tập: ${workout.title}`}>
      <p className="td-lead">{first ? 'Bài tập hôm nay của bạn là' : 'Thêm một bài hôm nay'}</p>
      <h1 className="td-title">{workout.title}<i aria-hidden /></h1>
      <div className="td-meta">
        {workout.plannedKm !== undefined && workout.plannedKm > 0 && <span className="td-chip km">{kmText(workout.plannedKm)} dự kiến</span>}
        <span className="td-chip">HLV {workout.group.coachName} · {workout.group.name}</span>
        {workout.status !== 'PLANNED' && <span className={`td-chip st-${workout.status.toLowerCase()}`}>{status}</span>}
      </div>
      <StepsList steps={steps} big />
      {workout.detail && (
        <details className="td-raw">
          <summary>Lời HLV viết</summary>
          <p>{workout.detail}</p>
        </details>
      )}
      <AssignedActions workout={workout} onChange={onChange} dark />
    </section>
  );
}

function PersonalToday({ day, today, first, style, onChange }: { day: PersonalPlanDay; today: IsoDate; first: boolean; style: CSSProperties; onChange: (d: PersonalPlanDay) => void }) {
  const status = statusLabel(day.status, day.date, today);
  return (
    <section className="td-hero" style={style} aria-label={`Bài tập: ${day.title}`}>
      <p className="td-lead">{first ? 'Bài tập hôm nay của bạn là' : 'Thêm một bài hôm nay'}</p>
      <h1 className="td-title">{day.title}<i aria-hidden /></h1>
      <div className="td-meta">
        {day.plannedKm !== undefined && day.plannedKm > 0 && <span className="td-chip km">{kmText(day.plannedKm)} dự kiến</span>}
        <span className="td-chip">Giáo án bạn tự dán</span>
        {day.status !== 'PLANNED' && <span className={`td-chip st-${day.status.toLowerCase()}`}>{status}</span>}
      </div>
      <StepsList steps={workoutSteps(day.detail)} big />
      {day.detail && (
        <details className="td-raw">
          <summary>Nguyên văn bạn đã dán</summary>
          <p>{day.detail}</p>
        </details>
      )}
      <PersonalStatus day={day} onChange={onChange} dark />
    </section>
  );
}

function OwnToday({ workout, today, first, style, onStatus }: { workout: Workout; today: IsoDate; first: boolean; style: CSSProperties; onStatus: (s: WorkoutStatus) => void }) {
  const info = workoutTypeInfo(workout.type);
  const shown = workout.status === 'PLANNED' && workout.date < today ? 'MISSED' : workout.status;
  return (
    <section className="td-hero" style={style} aria-label={`Bài tập: ${info.label}`}>
      <p className="td-lead">{first ? 'Bài tập hôm nay của bạn là' : 'Thêm một bài hôm nay'}</p>
      <h1 className="td-title">{info.label}<i aria-hidden /></h1>
      <div className="td-meta">
        <span className="td-chip">Bài bạn tự thêm</span>
        {workout.status !== 'PLANNED' && <span className={`td-chip st-${shown.toLowerCase()}`}>{WORKOUT_STATUS_LABEL[shown]}</span>}
      </div>
      <StepsList steps={ownWorkoutSteps(workout)} big />
      {workout.notes && <p className="td-own-note">{workout.notes}</p>}
      <div className="pl-actions dark">
        <div className="pl-status-row" role="group" aria-label="Đánh dấu bài tập">
          <button type="button" className={`pl-mark done${workout.status === 'DONE' ? ' on' : ''}`} aria-pressed={workout.status === 'DONE'} onClick={() => onStatus(workout.status === 'DONE' ? 'PLANNED' : 'DONE')}>✓ Hoàn thành</button>
          <button type="button" className={`pl-mark skip${workout.status === 'SKIPPED' ? ' on' : ''}`} aria-pressed={workout.status === 'SKIPPED'} onClick={() => onStatus(workout.status === 'SKIPPED' ? 'PLANNED' : 'SKIPPED')}>Bỏ lỡ</button>
        </div>
      </div>
    </section>
  );
}
