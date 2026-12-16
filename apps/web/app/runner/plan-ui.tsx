'use client';

import {
  parsePlan,
  planSample,
  planTone,
  planTotals,
  PLAN_TONES,
  shortDayLabel,
  validatePlanDay,
  WORKOUT_STATUS_LABEL,
  type AssignedWorkout,
  type IsoDate,
  type PersonalPlanDay,
  type PlanDay,
  type WorkoutStatus,
  type WorkoutSteps,
} from '@runcheer/geo-core';
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import './plan.css';
import { useRunner } from './runner-shell';

/** Colours of a coach's workout from words in its title (geo-core `planTone`), as CSS variables. */
export const toneStyle = (title: string) => {
  const t = PLAN_TONES[planTone(title)];
  return { '--wt': t.color, '--wt-ink': t.ink } as CSSProperties;
};

/** '10 km' / '7,5 km'. The km is what the coach wrote. */
export const kmText = (km: number) => `${km.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} km`;

/** The steps of a workout, numbered because they are the order to run them in. Links show as buttons (▶ Video trên YouTube). */
export function StepsList({ steps, big = false }: { steps: WorkoutSteps; big?: boolean }) {
  if (!steps.summary && !steps.steps.length) return null;
  return (
    <div className={`pl-steps${big ? ' big' : ''}`}>
      {steps.summary && <p className="pl-summary">{steps.summary}</p>}
      {steps.steps.length > 0 && (
        <ol>
          {steps.steps.map((s, i) => (
            <li key={i}>
              <span className="pl-n" aria-hidden>{i + 1}</span>
              <div>
                <p>
                  {s.segments.map((g, j) => (g.pace ? <strong key={j} className="pl-pace">{g.text}</strong> : <span key={j}>{g.text} </span>))}
                </p>
                {s.note && <p className="pl-note">{s.note}</p>}
                {s.links && s.links.length > 0 && (
                  <div className="pl-links">
                    {s.links.map((l) => (
                      <a key={l.href} className="pl-link" href={l.href} target="_blank" rel="noopener noreferrer">
                        <span aria-hidden>▶</span> {l.label}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Done / skipped and a line to the coach, for one assigned workout. Saves on each button. */
export function AssignedActions({ workout, onChange, dark = false }: { workout: AssignedWorkout; onChange: (w: AssignedWorkout) => void; dark?: boolean }) {
  const { call } = useRunner();
  const [feedback, setFeedback] = useState(workout.feedback ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  useEffect(() => setFeedback(workout.feedback ?? ''), [workout.feedback]);

  const save = async (patch: { status?: WorkoutStatus; feedback?: string | null }) => {
    setBusy(true);
    setError(undefined);
    setSaved(false);
    try {
      const r = await call<{ status: WorkoutStatus; feedback?: string }>(`/assignments/${workout.id}/me`, { method: 'PATCH', json: patch });
      const { feedback: _old, ...rest } = workout;
      onChange({ ...rest, status: r.status, ...(r.feedback !== undefined ? { feedback: r.feedback } : {}) });
      if ('feedback' in patch) setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không lưu được.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`pl-actions${dark ? ' dark' : ''}`}>
      <div className="pl-status-row" role="group" aria-label="Đánh dấu bài tập">
        <button type="button" className={`pl-mark done${workout.status === 'DONE' ? ' on' : ''}`} disabled={busy} aria-pressed={workout.status === 'DONE'}
          onClick={() => void save({ status: workout.status === 'DONE' ? 'PLANNED' : 'DONE' })}>
          ✓ Hoàn thành
        </button>
        <button type="button" className={`pl-mark skip${workout.status === 'SKIPPED' ? ' on' : ''}`} disabled={busy} aria-pressed={workout.status === 'SKIPPED'}
          onClick={() => void save({ status: workout.status === 'SKIPPED' ? 'PLANNED' : 'SKIPPED' })}>
          Bỏ lỡ
        </button>
      </div>
      <form
        className="pl-feedback"
        onSubmit={(e) => {
          e.preventDefault();
          void save({ feedback: feedback.trim() || null });
        }}
      >
        <label htmlFor={`fb-${workout.id}`}>Phản hồi cho HLV {workout.group.coachName}</label>
        <div>
          <input id={`fb-${workout.id}`} type="text" maxLength={300} value={feedback} onChange={(e) => { setFeedback(e.target.value); setSaved(false); }} placeholder="Ví dụ: km 5 hơi đuối, nhịp tim cao" />
          <button type="submit" className="pl-send" disabled={busy || feedback.trim() === (workout.feedback ?? '')}>Gửi</button>
        </div>
        {saved && <p className="pl-saved">Đã gửi cho HLV.</p>}
      </form>
      {error && <p className="rn-err" role="alert">{error}</p>}
    </div>
  );
}

/** Done / skipped for a day the Runner pasted for themself (PATCH /training/plan/:id). */
export function PersonalStatus({ day, onChange, dark = false }: { day: PersonalPlanDay; onChange: (d: PersonalPlanDay) => void; dark?: boolean }) {
  const { call } = useRunner();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const save = async (status: WorkoutStatus) => {
    setBusy(true);
    setError(undefined);
    try {
      const r = await call<{ day: PersonalPlanDay }>(`/training/plan/${day.id}`, { method: 'PATCH', json: { status } });
      onChange(r.day);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không lưu được.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`pl-actions${dark ? ' dark' : ''}`}>
      <div className="pl-status-row" role="group" aria-label="Đánh dấu bài tập">
        <button type="button" className={`pl-mark done${day.status === 'DONE' ? ' on' : ''}`} disabled={busy} aria-pressed={day.status === 'DONE'} onClick={() => void save(day.status === 'DONE' ? 'PLANNED' : 'DONE')}>✓ Hoàn thành</button>
        <button type="button" className={`pl-mark skip${day.status === 'SKIPPED' ? ' on' : ''}`} disabled={busy} aria-pressed={day.status === 'SKIPPED'} onClick={() => void save(day.status === 'SKIPPED' ? 'PLANNED' : 'SKIPPED')}>Bỏ lỡ</button>
      </div>
      {error && <p className="rn-err" role="alert">{error}</p>}
    </div>
  );
}

/** Centred dialog on wide screens, bottom sheet on phones. Esc and a tap outside close it. */
export function Sheet({ title, onClose, children, wide = false }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="tr-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`tr-sheet pl-sheet${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        <div className="tr-sheet-head">
          <h2 className="rn-h3">{title}</h2>
          <button type="button" className="tr-close" onClick={onClose} aria-label="Đóng">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const statusLabel = (status: WorkoutStatus, date: IsoDate, today: IsoDate) =>
  WORKOUT_STATUS_LABEL[status === 'PLANNED' && date < today ? 'MISSED' : status];

// ---------------------------------------------------------------------------------------------------------------
// Pasting a plan (coach)

interface Row extends PlanDay {
  key: string;
  /** Problems found while reading the paste (wrong weekday…); gone once the coach edits the row. */
  readErrors: string[];
}

const kmInput = (km: number | undefined) => (km === undefined ? '' : String(km).replace('.', ','));

/**
 * The coach pastes a week as written; the preview splits it into days that can be fixed one by one before
 * giving them. Nothing is sent until "Giao". Without `members` it is the Runner's own plan (owner request
 * 14/12/2026): same paste and preview, no audience, "Thêm vào lịch".
 */
export function PlanImport({
  today,
  members,
  onAssign,
}: {
  today: IsoDate;
  members?: Array<{ runnerId: string; displayName: string }>;
  onAssign: (body: { days: PlanDay[]; runnerIds?: string[]; replace: boolean }) => Promise<void>;
}) {
  const self = members === undefined;
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Row[]>();
  const [batch, setBatch] = useState(0);
  const [stray, setStray] = useState<Array<{ line: number; text: string }>>([]);
  const [everyone, setEveryone] = useState(true);
  const [chosen, setChosen] = useState<string[]>([]);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string>();

  const preview = () => {
    const plan = parsePlan(text, today);
    const b = batch + 1;
    setBatch(b);
    setRows(plan.days.map((d, i) => ({ key: `${b}-${i}`, date: d.date, title: d.title, detail: d.detail, ...(d.plannedKm !== undefined ? { plannedKm: d.plannedKm } : {}), readErrors: d.errors.filter((e) => !validatePlanDay(d).includes(e) && !e.startsWith('Trùng ngày')) })));
    setStray(plan.stray);
    setDone(undefined);
    setError(undefined);
  };

  const errorsOf = useMemo(() => {
    const first = new Map<string, string>();
    const out = new Map<string, string[]>();
    for (const r of rows ?? []) {
      const errs = [...r.readErrors, ...validatePlanDay(r)];
      if (r.date) {
        const f = first.get(r.date);
        if (f !== undefined) errs.push(`Trùng ngày với ${shortDayLabel(r.date)} ở trên.`);
        else first.set(r.date, r.key);
      }
      out.set(r.key, [...new Set(errs)]);
    }
    return out;
  }, [rows]);

  const edit = (key: string, patch: Partial<PlanDay>) =>
    setRows((list) => list?.map((r) => (r.key === key ? { ...r, ...patch, readErrors: [] } : r)));
  const remove = (key: string) => setRows((list) => list?.filter((r) => r.key !== key));

  const bad = [...errorsOf.values()].some((e) => e.length > 0);
  const totals = planTotals(rows ?? []);

  const submit = async () => {
    if (!rows?.length || bad) return;
    if (!self && !everyone && !chosen.length) return setError('Chọn ít nhất một học viên.');
    setBusy(true);
    setError(undefined);
    try {
      const days = rows.map(({ date, title, detail, plannedKm }) => ({ date, title, detail, ...(plannedKm !== undefined ? { plannedKm } : {}) }));
      await onAssign({ days, ...(everyone || self ? {} : { runnerIds: chosen }), replace });
      setDone(self ? `Đã thêm ${days.length} ngày vào lịch.` : `Đã giao ${days.length} ngày.`);
      setRows(undefined);
      setText('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không giao được.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pl-import">
      <div className="pl-paste">
        <label htmlFor="pl-text">Dán giáo án</label>
        <textarea
          id="pl-text"
          rows={rows ? 4 : 10}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={'Mỗi ngày 4 dòng: ngày, tên bài, mô tả, số km.\nVí dụ:\nT3 15/12\nInterval\nKĐ 2 km, 6×1 km @4:40 (nghỉ 2 phút), TL 2 km\n10\n\nChép từ Google Sheets/Excel (mỗi ngày một hàng) cũng được.'}
        />
        <div className="pl-paste-actions">
          <button type="button" className="sp-btn rl-sm" onClick={preview} disabled={!text.trim()}>Xem trước</button>
          <button type="button" className="rn-quiet" onClick={() => { setText(planSample(today)); setRows(undefined); }}>Xem mẫu</button>
        </div>
      </div>

      {done && <p className="rn-ok" role="status">{done}</p>}

      {rows && (
        <div className="pl-preview">
          <div className="pl-preview-head">
            <b>{rows.length} ngày</b>
            <span>· {kmText(totals.km)} dự kiến{totals.daysWithoutKm ? ` (${totals.daysWithoutKm} ngày chưa ghi km)` : ''}</span>
          </div>
          {stray.length > 0 && (
            <p className="rn-warn">Bỏ qua {stray.length} dòng không thuộc ngày nào: {stray.map((s) => `“${s.text}”`).join(', ')}.</p>
          )}
          {rows.length === 0 && <p className="rn-warn">Không đọc được ngày nào. Mỗi ngày cần bắt đầu bằng một dòng ngày, ví dụ “T3 15/12”.</p>}
          <ol className="pl-rows">
            {rows.map((r) => {
              const errs = errorsOf.get(r.key) ?? [];
              return (
                <li key={r.key} className={`pl-row${errs.length ? ' bad' : ''}`} style={toneStyle(r.title)}>
                  <div className="pl-row-top">
                    <input aria-label="Ngày" type="date" value={r.date} onChange={(e) => edit(r.key, { date: e.target.value })} />
                    <input aria-label="Tên bài" type="text" value={r.title} maxLength={40} onChange={(e) => edit(r.key, { title: e.target.value })} placeholder="Tên bài" />
                    <input aria-label="Km dự kiến" type="text" inputMode="decimal" className="pl-km" defaultValue={kmInput(r.plannedKm)}
                      onChange={(e) => {
                        const t = e.target.value.trim();
                        const v = Number(t.replace(',', '.'));
                        const { plannedKm: _k, ...rest } = r;
                        setRows((list) => list?.map((x) => (x.key === r.key ? (t === '' ? { ...rest, readErrors: [] } : { ...rest, plannedKm: Number.isFinite(v) ? v : -1, readErrors: [] }) : x)));
                      }}
                      placeholder="km" />
                    <button type="button" className="tr-close" onClick={() => remove(r.key)} aria-label={`Bỏ ngày ${r.date}`}>×</button>
                  </div>
                  <textarea aria-label="Mô tả" rows={2} maxLength={1000} value={r.detail} onChange={(e) => edit(r.key, { detail: e.target.value })} />
                  {errs.length > 0 && <p className="pl-row-err">{errs.join(' ')}</p>}
                </li>
              );
            })}
          </ol>

          {members && (
            <fieldset className="pl-audience">
              <legend>Giao cho</legend>
              <label className={everyone ? 'on' : ''}><input type="radio" name="aud" checked={everyone} onChange={() => setEveryone(true)} /> Cả nhóm ({members.length})</label>
              <label className={!everyone ? 'on' : ''}><input type="radio" name="aud" checked={!everyone} onChange={() => setEveryone(false)} /> Chọn người</label>
            </fieldset>
          )}
          {members && !everyone && (
            <div className="pl-people">
              {members.length === 0 && <span className="rn-hint">Nhóm chưa có học viên.</span>}
              {members.map((m) => (
                <label key={m.runnerId} className={chosen.includes(m.runnerId) ? 'on' : ''}>
                  <input type="checkbox" checked={chosen.includes(m.runnerId)} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, m.runnerId] : c.filter((x) => x !== m.runnerId)))} />
                  {m.displayName}
                </label>
              ))}
            </div>
          )}
          <label className="pl-check">
            <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
            {self ? 'Thay các bài đã dán trước trong những ngày này' : 'Thay các bài nhóm đã có trong những ngày này'}
          </label>
          {members && everyone && members.length === 0 && <p className="rn-hint">Nhóm chưa có học viên: ai vào nhóm sau sẽ nhận các bài từ ngày vào nhóm trở đi.</p>}
          {error && <p className="rn-err" role="alert">{error}</p>}
          <div className="rn-actions">
            <button type="button" className="sp-btn rn-big" disabled={busy || bad || rows.length === 0} onClick={() => void submit()}>
              {self ? `Thêm ${rows.length} ngày vào lịch` : `Giao ${rows.length} ngày`}
            </button>
            {bad && <span className="rn-hint">Sửa các ngày tô đỏ trước khi {self ? 'thêm' : 'giao'}.</span>}
          </div>
        </div>
      )}
    </div>
  );
}

/** The groups the Runner joined, with "leave", and a box to join with a code. */
export function MyGroups() {
  const { call } = useRunner();
  const [groups, setGroups] = useState<Array<{ id: string; name: string; coachName: string; joinedAt: number }>>();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();

  const load = async () => {
    try {
      setGroups((await call<{ groups: Array<{ id: string; name: string; coachName: string; joinedAt: number }> }>('/groups')).groups);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được nhóm.');
    }
  };
  useEffect(() => void load(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const leave = async (id: string, name: string) => {
    if (!window.confirm(`Rời nhóm “${name}”? Các bài HLV giao trong nhóm này sẽ biến mất khỏi lịch của bạn.`)) return;
    try {
      await call(`/groups/${id}/membership`, { method: 'DELETE' });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không rời nhóm được.');
    }
  };

  return (
    <section className="rn-box pl-groups">
      <div className="rn-box-head">
        <h2 className="rn-h3">Nhóm bạn tham gia</h2>
        <span>HLV chỉ thấy trạng thái và phản hồi của các bài họ giao, không thấy lịch sử chạy hay bài bạn tự thêm.</span>
      </div>
      {groups && groups.length > 0 && (
        <ul className="pl-group-list">
          {groups.map((g) => (
            <li key={g.id}>
              <div><b>{g.name}</b><span>HLV {g.coachName}</span></div>
              <button type="button" className="rn-quiet bad" onClick={() => void leave(g.id, g.name)}>Rời nhóm</button>
            </li>
          ))}
        </ul>
      )}
      {groups && groups.length === 0 && <p className="rn-hint">Bạn chưa tham gia nhóm nào.</p>}
      <form
        className="pl-join"
        onSubmit={(e) => {
          e.preventDefault();
          const c = code.replace(/[\s-]/g, '').toUpperCase();
          if (c) window.location.href = `/join/${encodeURIComponent(c)}`;
        }}
      >
        <label htmlFor="pl-code">Mã mời của HLV</label>
        <div>
          <input id="pl-code" type="text" autoCapitalize="characters" autoComplete="off" maxLength={12} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Ví dụ: K7M2QX9A" />
          <button type="submit" className="sp-btn rl-sm" disabled={!code.trim()}>Tham gia</button>
        </div>
      </form>
      {error && <p className="rn-err" role="alert">{error}</p>}
    </section>
  );
}
