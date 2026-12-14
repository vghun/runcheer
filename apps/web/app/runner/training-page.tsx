'use client';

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
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent } from 'react';
import Link from 'next/link';
import { AssignedActions, kmText, MyGroups, PersonalStatus, PlanImport, Sheet, statusLabel, StepsList, toneStyle } from './plan-ui';
import { RunnerShell, useRunner } from './runner-shell';
import { TrainingTabs } from './training-tabs';

type View = 'week' | 'month';

const MONTHS = ['Tháng 1', 'Tháng 2', 'Tháng 3', 'Tháng 4', 'Tháng 5', 'Tháng 6', 'Tháng 7', 'Tháng 8', 'Tháng 9', 'Tháng 10', 'Tháng 11', 'Tháng 12'];
const WEEK_HEAD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const today = () => localDate(Date.now());
const typeStyle = (type: WorkoutType) => {
  const t = workoutTypeInfo(type);
  return { '--wt': t.color, '--wt-ink': t.ink } as CSSProperties;
};

/** /training/plan: the whole calendar, a week or a month. Own workouts: add, edit, delete, mark done; coach workouts: mark and reply. */
export function TrainingPage() {
  return (
    <RunnerShell active="training">
      <TrainingTabs on="plan" />
      <TrainingCalendar />
    </RunnerShell>
  );
}

function TrainingCalendar() {
  const { call } = useRunner();
  const [view, setView] = useState<View>('week');
  const [anchor, setAnchor] = useState<IsoDate>(today);
  const [selected, setSelected] = useState<IsoDate>(today);
  const [workouts, setWorkouts] = useState<Workout[]>();
  const [assigned, setAssigned] = useState<AssignedWorkout[]>([]);
  const [openAssigned, setOpenAssigned] = useState<string>();
  /** Days the Runner pasted for themself (free text, like a coach's plan). */
  const [personal, setPersonal] = useState<PersonalPlanDay[]>([]);
  const [openPersonal, setOpenPersonal] = useState<string>();
  const [pasting, setPasting] = useState(false);
  const [error, setError] = useState<string>();
  const [editing, setEditing] = useState<{ workout?: Workout; date: IsoDate }>();
  const now = today();

  const days = useMemo(() => (view === 'week' ? weekDays(anchor) : monthGrid(anchor).weeks.flat()), [view, anchor]);
  const from = days[0]!;
  const to = days[days.length - 1]!;

  const load = useCallback(async () => {
    try {
      const r = await call<{ workouts: Workout[]; assigned?: AssignedWorkout[]; personal?: PersonalPlanDay[] }>(`/training?from=${from}&to=${to}`);
      setWorkouts(r.workouts);
      setAssigned(r.assigned ?? []);
      setPersonal(r.personal ?? []);
      setError(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được lịch tập.');
    }
  }, [call, from, to]);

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
  const personalByDay = useMemo(() => {
    const map = new Map<IsoDate, PersonalPlanDay[]>();
    for (const d of personal) map.set(d.date, [...(map.get(d.date) ?? []), d]);
    return map;
  }, [personal]);
  const updatePersonal = (d: PersonalPlanDay) => setPersonal((list) => list.map((x) => (x.id === d.id ? d : x)));
  const openedPersonal = personal.find((d) => d.id === openPersonal);
  const countOn = (day: IsoDate) => (byDay.get(day) ?? []).length + (assignedByDay.get(day) ?? []).length + (personalByDay.get(day) ?? []).length;
  const updateAssigned = (w: AssignedWorkout) => setAssigned((list) => list.map((x) => (x.id === w.id ? w : x)));
  const opened = assigned.find((w) => w.id === openAssigned);
  const dayItems = (day: IsoDate) => (
    <>
      {(assignedByDay.get(day) ?? []).map((w) => (
        <AssignedCard key={w.id} workout={w} today={now} onOpen={() => setOpenAssigned(w.id)} />
      ))}
      {(personalByDay.get(day) ?? []).map((d) => (
        <PersonalCard key={d.id} day={d} today={now} onOpen={() => setOpenPersonal(d.id)} />
      ))}
      {(byDay.get(day) ?? []).map((w) => (
        <WorkoutCard key={w.id} workout={w} today={now} onOpen={() => setEditing({ workout: w, date: w.date })} onStatus={(s) => void setStatus(w, s)} />
      ))}
    </>
  );

  const move = (step: number) => {
    const next = view === 'week' ? addDays(anchor, 7 * step) : addMonths(anchor, step);
    setAnchor(next);
    setSelected(view === 'week' ? weekDays(next)[0]! : next.slice(0, 8) + '01');
  };
  const goToday = () => {
    setAnchor(now);
    setSelected(now);
  };

  const setStatus = async (w: Workout, status: WorkoutStatus) => {
    try {
      const r = await call<{ workout: Workout }>(`/training/${w.id}`, { method: 'PATCH', json: { status } });
      setWorkouts((list) => list?.map((x) => (x.id === w.id ? r.workout : x)));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không lưu được.');
    }
  };

  const grid = monthGrid(anchor);
  const week = weekDays(anchor);
  const label =
    view === 'week'
      ? `${shortDate(week[0]!)} – ${shortDate(week[6]!)}/${week[6]!.slice(0, 4)}`
      : `${MONTHS[grid.month - 1]} ${grid.year}`;

  // Totals for the period shown (only what the Runner entered; nothing estimated).
  const inView = (date: IsoDate) => view === 'week' || date.slice(0, 7) === anchor.slice(0, 7);
  const inPeriod = (workouts ?? []).filter((w) => inView(w.date));
  const writtenInPeriod = [...assigned, ...personal].filter((w) => inView(w.date));
  // Own workouts: the km the Runner entered; coach and pasted days: the km written in the plan.
  const plannedKm =
    inPeriod.reduce((sum, w) => sum + (w.distanceMeters ?? (w.intervals ? w.intervals.reps * w.intervals.repMeters : 0)), 0) / 1000 +
    writtenInPeriod.reduce((sum, w) => sum + (w.plannedKm ?? 0), 0);
  const done = inPeriod.filter((w) => w.status === 'DONE').length + writtenInPeriod.filter((w) => w.status === 'DONE').length;
  const count = inPeriod.length + writtenInPeriod.length;

  return (
    <div className="rn-page tr-page">
      <div className="rn-top">
        <div>
          <span className="eyebrow">Kế hoạch của bạn</span>
          <h1 className="rn-h1">Lịch tập</h1>
        </div>
        <button type="button" className="sp-btn primary rl-sm" onClick={() => setPasting(true)}>Dán giáo án</button>
        <div className="tr-seg" role="tablist" aria-label="Kiểu xem">
          <button type="button" role="tab" aria-selected={view === 'week'} className={view === 'week' ? 'on' : ''} onClick={() => setView('week')}>Tuần</button>
          <button type="button" role="tab" aria-selected={view === 'month'} className={view === 'month' ? 'on' : ''} onClick={() => setView('month')}>Tháng</button>
        </div>
      </div>

      <ul className="tr-legend" aria-label="Loại buổi tập">
        {WORKOUT_TYPES.map((t) => (
          <li key={t.type} style={typeStyle(t.type)}>
            <i aria-hidden />
            <b>{t.label}</b>
            <span>{t.description}</span>
          </li>
        ))}
      </ul>

      <div className="tr-bar">
        <div className="tr-nav">
          <button type="button" className="tr-arrow" onClick={() => move(-1)} aria-label={view === 'week' ? 'Tuần trước' : 'Tháng trước'}><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg></button>
          <strong className="tr-period">{label}</strong>
          <button type="button" className="tr-arrow" onClick={() => move(1)} aria-label={view === 'week' ? 'Tuần sau' : 'Tháng sau'}><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg></button>
          <button type="button" className="rn-quiet" onClick={goToday}>Hôm nay</button>
        </div>
        {workouts && (
          <span className="tr-total">
            <b>{plannedKm.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}</b> km theo kế hoạch · <b>{done}</b>/{count} buổi hoàn thành
          </span>
        )}
      </div>

      {error && <p className="rn-err" role="alert">{error}</p>}

      {view === 'week' ? (
        <ol className="tr-week" aria-busy={!workouts}>
          {week.map((day) => (
            <li key={day} className={`tr-day${day === now ? ' today' : ''}${day < now ? ' past' : ''}${countOn(day) === 0 ? ' empty' : ''}`}>
              <div className="tr-day-head">
                <span>{weekdayShort(day)}</span>
                <b>{shortDate(day)}</b>
                {day === now && <em>Hôm nay</em>}
              </div>
              <div className="tr-day-body">
                {dayItems(day)}
                <button type="button" className="tr-add" onClick={() => setEditing({ date: day })} aria-label={`Thêm buổi tập ngày ${shortDate(day)}`}>
                  + Thêm
                </button>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <>
          <div className="tr-month" aria-busy={!workouts}>
            {WEEK_HEAD.map((d) => (
              <span key={d} className="tr-month-head">{d}</span>
            ))}
            {grid.weeks.flat().map((day) => {
              const list = byDay.get(day) ?? [];
              const fromCoach = [...(assignedByDay.get(day) ?? []), ...(personalByDay.get(day) ?? [])];
              const total = countOn(day);
              const outside = day.slice(0, 7) !== anchor.slice(0, 7);
              return (
                <button
                  type="button"
                  key={day}
                  className={`tr-cell${outside ? ' out' : ''}${day === now ? ' today' : ''}${day === selected ? ' sel' : ''}`}
                  onClick={() => setSelected(day)}
                  aria-label={`${shortDate(day)}: ${total ? `${total} buổi tập` : 'chưa có buổi tập'}`}
                  aria-pressed={day === selected}
                >
                  <span className="tr-cell-n">{Number(day.slice(8))}</span>
                  <span className="tr-cell-items">
                    {fromCoach.slice(0, 3).map((w) => (
                      <span key={w.id} className={`tr-chip st-${displayStatus(w, now).toLowerCase()}`} style={toneStyle(w.title)}>
                        <span>{w.title}</span>
                      </span>
                    ))}
                    {list.slice(0, Math.max(0, 3 - fromCoach.length)).map((w) => (
                      <span key={w.id} className={`tr-chip st-${displayStatus(w, now).toLowerCase()}`} style={typeStyle(w.type)}>
                        <span>{workoutTypeInfo(w.type).label}</span>
                      </span>
                    ))}
                    {total > 3 && <span className="tr-more">+{total - 3}</span>}
                  </span>
                </button>
              );
            })}
          </div>
          <section className="tr-selected" aria-live="polite">
            <div className="tr-day-head">
              <span>{weekdayShort(selected)}</span>
              <b>{shortDate(selected)}</b>
              {selected === now && <em>Hôm nay</em>}
            </div>
            <div className="tr-day-body">
              {dayItems(selected)}
              <button type="button" className="tr-add" onClick={() => setEditing({ date: selected })}>+ Thêm buổi tập</button>
            </div>
          </section>
        </>
      )}

      <MyGroups />

      {opened && (
        <Sheet title={opened.title} onClose={() => setOpenAssigned(undefined)}>
          <div className="pl-sheet-meta">
            <b>{weekdayShort(opened.date)} {shortDate(opened.date)}</b>
            {opened.plannedKm !== undefined && <span>· {kmText(opened.plannedKm)} dự kiến</span>}
            <span>· HLV {opened.group.coachName}, nhóm {opened.group.name}</span>
          </div>
          <StepsList steps={workoutSteps(opened.detail)} />
          <AssignedActions workout={opened} onChange={updateAssigned} />
          <p className="rn-hint">Bài do HLV giao: chỉ HLV sửa được nội dung. Bạn đánh dấu và gửi phản hồi.</p>
        </Sheet>
      )}

      {openedPersonal && <PersonalSheet day={openedPersonal} today={now} onClose={() => setOpenPersonal(undefined)} onChange={updatePersonal} onDeleted={() => { setOpenPersonal(undefined); void load(); }} />}

      {pasting && (
        <Sheet title="Dán giáo án vào lịch của bạn" onClose={() => setPasting(false)} wide>
          <p className="rn-hint">Dán giáo án theo đúng mẫu của HLV (mỗi ngày: ngày, tên bài, mô tả, số km; hoặc chép từ Google Sheets/Excel). Xem trước, sửa từng ngày rồi thêm vào lịch. Chỉ bạn thấy.</p>
          <PlanImport
            today={now}
            onAssign={async (body) => {
              await call('/training/plan', { method: 'POST', json: { days: body.days, replace: body.replace } });
              await load();
            }}
          />
        </Sheet>
      )}

      {editing && (
        <WorkoutSheet
          date={editing.date}
          {...(editing.workout ? { workout: editing.workout } : {})}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            void load();
          }}
        />
      )}
    </div>
  );
}

function WorkoutCard({ workout, today, onOpen, onStatus }: { workout: Workout; today: IsoDate; onOpen: () => void; onStatus: (s: WorkoutStatus) => void }) {
  const info = workoutTypeInfo(workout.type);
  const shown = displayStatus(workout, today);
  return (
    <div className={`tr-card st-${shown.toLowerCase()}`} style={typeStyle(workout.type)}>
      <button type="button" className="tr-card-main" onClick={onOpen}>
        <span className="tr-card-type">{info.label}</span>
        <span className="tr-card-desc">{describeWorkout(workout) || 'Chưa có cự ly'}</span>
        {workout.notes && <span className="tr-card-note">{workout.notes}</span>}
      </button>
      <div className="tr-card-side">
        <span className={`tr-status st-${shown.toLowerCase()}`}>{WORKOUT_STATUS_LABEL[shown]}</span>
        {workout.status === 'DONE' ? (
          <button type="button" className="tr-tick on" onClick={() => onStatus('PLANNED')} aria-label="Bỏ đánh dấu hoàn thành" title="Bỏ đánh dấu hoàn thành">✓</button>
        ) : (
          <button type="button" className="tr-tick" onClick={() => onStatus('DONE')} aria-label="Đánh dấu hoàn thành" title="Đánh dấu hoàn thành">✓</button>
        )}
      </div>
    </div>
  );
}

function AssignedCard({ workout, today, onOpen }: { workout: AssignedWorkout; today: IsoDate; onOpen: () => void }) {
  const shown = displayStatus(workout, today);
  return (
    <div className={`tr-card pl-card st-${shown.toLowerCase()}`} style={toneStyle(workout.title)}>
      <button type="button" className="tr-card-main" onClick={onOpen}>
        <span className="pl-coach">HLV · {workout.group.name}</span>
        <span className="tr-card-type">{workout.title}{workout.plannedKm !== undefined && workout.plannedKm > 0 ? ` · ${kmText(workout.plannedKm)}` : ''}</span>
        {workout.detail && <span className="tr-card-desc">{workout.detail}</span>}
      </button>
      <div className="tr-card-side">
        <span className={`tr-status st-${shown.toLowerCase()}`}>{statusLabel(workout.status, workout.date, today)}</span>
      </div>
    </div>
  );
}

function PersonalCard({ day, today, onOpen }: { day: PersonalPlanDay; today: IsoDate; onOpen: () => void }) {
  const shown = displayStatus(day, today);
  return (
    <div className={`tr-card pl-card st-${shown.toLowerCase()}`} style={toneStyle(day.title)}>
      <button type="button" className="tr-card-main" onClick={onOpen}>
        <span className="pl-coach">Tự dán</span>
        <span className="tr-card-type">{day.title}{day.plannedKm !== undefined && day.plannedKm > 0 ? ` · ${kmText(day.plannedKm)}` : ''}</span>
        {day.detail && <span className="tr-card-desc">{day.detail}</span>}
      </button>
      <div className="tr-card-side">
        <span className={`tr-status st-${shown.toLowerCase()}`}>{statusLabel(day.status, day.date, today)}</span>
      </div>
    </div>
  );
}

/** One pasted day: its steps, done / skipped, and the fields to fix (the Runner wrote it, so they may change it). */
function PersonalSheet({ day, today, onClose, onChange, onDeleted }: { day: PersonalPlanDay; today: IsoDate; onClose: () => void; onChange: (d: PersonalPlanDay) => void; onDeleted: () => void }) {
  const { call } = useRunner();
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState(day.date);
  const [title, setTitle] = useState(day.title);
  const [detail, setDetail] = useState(day.detail);
  const [km, setKm] = useState(day.plannedKm !== undefined ? String(day.plannedKm).replace('.', ',') : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const k = km.trim() === '' ? null : num(km);
    if (k === undefined) return setError('Số km không hợp lệ.');
    setBusy(true);
    setError(undefined);
    try {
      const r = await call<{ day: PersonalPlanDay }>(`/training/plan/${day.id}`, { method: 'PATCH', json: { date, title, detail, plannedKm: k } });
      onChange(r.day);
      setEditing(false);
      if (r.day.date !== day.date) onDeleted(); // moved out of view: reload
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không lưu được.');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!confirm(`Xoá bài "${day.title}" ngày ${shortDate(day.date)}?`)) return;
    setBusy(true);
    try {
      await call(`/training/plan/${day.id}`, { method: 'DELETE' });
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xoá được.');
      setBusy(false);
    }
  };

  return (
    <Sheet title={day.title} onClose={onClose}>
      <div className="pl-sheet-meta">
        <b>{weekdayShort(day.date)} {shortDate(day.date)}</b>
        {day.plannedKm !== undefined && <span>· {kmText(day.plannedKm)} dự kiến</span>}
        <span>· giáo án bạn tự dán</span>
      </div>
      {editing ? (
        <form className="rn-form pl-edit" onSubmit={save}>
          <label>Ngày<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
          <label>Tên bài<input type="text" value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} required /></label>
          <label>Mô tả<textarea rows={4} maxLength={1000} value={detail} onChange={(e) => setDetail(e.target.value)} /></label>
          <label>Km dự kiến<input type="text" inputMode="decimal" value={km} onChange={(e) => setKm(e.target.value)} placeholder="Bỏ trống nếu không ghi" /></label>
          {error && <p className="rn-err" role="alert">{error}</p>}
          <div className="rn-actions">
            <button type="submit" className="sp-btn rn-big" disabled={busy}>Lưu</button>
            <button type="button" className="rn-quiet" onClick={() => setEditing(false)}>Huỷ</button>
          </div>
        </form>
      ) : (
        <>
          <StepsList steps={workoutSteps(day.detail)} />
          <PersonalStatus day={day} onChange={onChange} />
          {error && <p className="rn-err" role="alert">{error}</p>}
          <div className="rn-actions">
            <button type="button" className="sp-btn rl-sm" onClick={() => setEditing(true)}>Sửa</button>
            <button type="button" className="rl-text-del" disabled={busy} onClick={() => void remove()}>Xoá bài này</button>
          </div>
          {day.status === 'PLANNED' && day.date < today && <p className="rn-hint">Ngày đã qua mà chưa đánh dấu nên hiện là bỏ lỡ.</p>}
        </>
      )}
    </Sheet>
  );
}

const num = (text: string) => {
  const v = Number(text.trim().replace(',', '.'));
  return text.trim() && Number.isFinite(v) ? v : undefined;
};

function WorkoutSheet({ workout, date, onClose, onSaved }: { workout?: Workout; date: IsoDate; onClose: () => void; onSaved: () => void }) {
  const { call } = useRunner();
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(undefined);
    const body: Record<string, unknown> = { date: day, type, status, notes: notes.trim() || null };
    const distance = num(km);
    const duration = num(minutes);
    const paceS = parsePaceInput(pace);
    if (km.trim() && distance === undefined) return setError('Cự ly phải là số km, ví dụ 8 hoặc 8,5.');
    if (minutes.trim() && duration === undefined) return setError('Thời lượng phải là số phút.');
    if (pace.trim() && paceS === undefined) return setError('Pace mục tiêu ghi dạng phút:giây, ví dụ 5:30.');
    body['distanceMeters'] = distance !== undefined ? Math.round(distance * 1000) : null;
    body['durationSeconds'] = duration !== undefined ? Math.round(duration * 60) : null;
    body['targetPaceSecondsPerKm'] = paceS ?? null;
    if (type === 'INTERVAL') {
      const r = num(reps);
      const m = num(repMeters);
      const p = parsePaceInput(repPace);
      const s = num(rest);
      if (r === undefined || m === undefined || p === undefined || s === undefined)
        return setError('Interval cần số hiệp, cự ly mỗi hiệp (m), pace mỗi hiệp (phút:giây) và thời gian nghỉ (giây).');
      body['intervals'] = { reps: r, repMeters: m, repPaceSecondsPerKm: p, restSeconds: s };
    } else {
      body['intervals'] = null;
      if (distance === undefined && duration === undefined) return setError('Hãy nhập cự ly hoặc thời lượng.');
    }
    setBusy(true);
    try {
      if (workout) await call(`/training/${workout.id}`, { method: 'PATCH', json: body });
      else await call('/training', { method: 'POST', json: body });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không lưu được.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!workout || !window.confirm('Xoá buổi tập này?')) return;
    setBusy(true);
    try {
      await call(`/training/${workout.id}`, { method: 'DELETE' });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xoá được.');
      setBusy(false);
    }
  };

  const info = workoutTypeInfo(type);
  return (
    <div className="tr-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="tr-sheet rn-form" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="tr-sheet-title">
        <div className="tr-sheet-head">
          <h2 id="tr-sheet-title" className="rn-h3">{workout ? 'Sửa buổi tập' : 'Thêm buổi tập'}</h2>
          <button type="button" className="tr-close" onClick={onClose} aria-label="Đóng">×</button>
        </div>

        <fieldset className="tr-types">
          <legend>Loại buổi</legend>
          {WORKOUT_TYPES.map((t) => (
            <label key={t.type} className={type === t.type ? 'on' : ''} style={typeStyle(t.type)}>
              <input type="radio" name="type" value={t.type} checked={type === t.type} onChange={() => setType(t.type)} />
              {t.label}
            </label>
          ))}
        </fieldset>
        <p className="rn-hint tr-type-desc">{info.description}</p>

        <div>
          <label htmlFor="tr-date">Ngày</label>
          <input id="tr-date" type="date" value={day} onChange={(e) => setDay(e.target.value)} required />
        </div>

        <div className="tr-row3">
          <div>
            <label htmlFor="tr-km">Cự ly (km)</label>
            <input id="tr-km" type="text" inputMode="decimal" placeholder="8" value={km} onChange={(e) => setKm(e.target.value)} />
          </div>
          <div>
            <label htmlFor="tr-min">Thời lượng (phút)</label>
            <input id="tr-min" type="text" inputMode="numeric" placeholder="45" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          </div>
          <div>
            <label htmlFor="tr-pace">Pace mục tiêu</label>
            <input id="tr-pace" type="text" inputMode="decimal" placeholder="5:30" value={pace} onChange={(e) => setPace(e.target.value)} />
          </div>
        </div>
        {type !== 'INTERVAL' && <p className="rn-hint tr-tight">Nhập cự ly hoặc thời lượng (một trong hai là đủ). Pace ghi dạng phút:giây mỗi km.</p>}

        {type === 'INTERVAL' && (
          <div className="tr-intervals">
            <span className="eyebrow">Các hiệp</span>
            <div className="tr-row4">
              <div>
                <label htmlFor="tr-reps">Số hiệp</label>
                <input id="tr-reps" type="text" inputMode="numeric" placeholder="6" value={reps} onChange={(e) => setReps(e.target.value)} />
              </div>
              <div>
                <label htmlFor="tr-rep-m">Mỗi hiệp (m)</label>
                <input id="tr-rep-m" type="text" inputMode="numeric" placeholder="800" value={repMeters} onChange={(e) => setRepMeters(e.target.value)} />
              </div>
              <div>
                <label htmlFor="tr-rep-pace">Pace hiệp</label>
                <input id="tr-rep-pace" type="text" inputMode="decimal" placeholder="4:00" value={repPace} onChange={(e) => setRepPace(e.target.value)} />
              </div>
              <div>
                <label htmlFor="tr-rest">Nghỉ (giây)</label>
                <input id="tr-rest" type="text" inputMode="numeric" placeholder="90" value={rest} onChange={(e) => setRest(e.target.value)} />
              </div>
            </div>
          </div>
        )}

        <div>
          <label htmlFor="tr-notes">Ghi chú</label>
          <textarea id="tr-notes" rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ví dụ: chạy công viên, khởi động 10 phút" />
        </div>

        <fieldset className="tr-statuses">
          <legend>Trạng thái</legend>
          {(['PLANNED', 'DONE', 'SKIPPED'] as const).map((s) => (
            <label key={s} className={status === s ? 'on' : ''}>
              <input type="radio" name="status" value={s} checked={status === s} onChange={() => setStatus(s)} />
              {WORKOUT_STATUS_LABEL[s]}
            </label>
          ))}
        </fieldset>

        {error && <p className="rn-err" role="alert">{error}</p>}
        <div className="rn-actions tr-sheet-actions">
          <button type="submit" className="sp-btn rn-big" disabled={busy}>{workout ? 'Lưu thay đổi' : 'Thêm buổi tập'}</button>
          <button type="button" className="rn-quiet" onClick={onClose}>Huỷ</button>
          {workout && <button type="button" className="rn-quiet bad tr-del" onClick={() => void remove()} disabled={busy}>Xoá buổi tập</button>}
        </div>
      </form>
    </div>
  );
}
