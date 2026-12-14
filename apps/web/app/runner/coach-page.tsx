'use client';

import {
  addDays,
  assignmentProgress,
  localDate,
  shortDate,
  weekDays,
  weekdayShort,
  weekStart,
  workoutSteps,
  type IsoDate,
  type PlanDay,
  type WorkoutStatus,
} from '@runcheer/geo-core';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { kmText, PlanImport, Sheet, statusLabel, StepsList, toneStyle } from './plan-ui';
import { RunnerShell, useRunner } from './runner-shell';
import { TrainingTabs } from './training-tabs';

interface Group { id: string; name: string; inviteCode: string; memberCount: number; createdAt: number }
interface Member { runnerId: string; displayName: string; joinedAt: number }
interface Assignment {
  id: string;
  date: IsoDate;
  title: string;
  detail: string;
  plannedKm?: number;
  audience: 'GROUP' | 'SELECTED';
  targets: Array<{ runnerId: string; status: WorkoutStatus; feedback?: string; statusAt?: number }>;
  createdAt: number;
  updatedAt: number;
}

const today = () => localDate(Date.now());

/** /coach: the groups the signed-in account coaches, and a new one. Anyone can start a group. */
export function CoachListPage() {
  return (
    <RunnerShell active="coach">
      <TrainingTabs on="coach" />
      <CoachList />
    </RunnerShell>
  );
}

function CoachList() {
  const { call } = useRunner();
  const router = useRouter();
  const [groups, setGroups] = useState<Group[]>();
  const [name, setName] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    call<{ groups: Group[] }>('/coach/groups').then((r) => setGroups(r.groups), (e: unknown) => setError(e instanceof Error ? e.message : 'Không tải được nhóm.'));
  }, [call]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const r = await call<{ group: Group }>('/coach/groups', { method: 'POST', json: { name } });
      router.push(`/coach/${r.group.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tạo được nhóm.');
      setBusy(false);
    }
  };

  return (
    <div className="rn-page">
      <div className="rn-top">
        <div>
          <span className="eyebrow">Huấn luyện viên</span>
          <h1 className="rn-h1">Nhóm HLV</h1>
        </div>
      </div>
      <div className="rn-intro">
        <p>Tạo nhóm, gửi mã mời cho học viên, rồi dán giáo án cả tuần để giao một lần. Học viên đánh dấu Hoàn thành / Bỏ lỡ và gửi phản hồi; bạn chỉ thấy những điều đó, không thấy lịch sử chạy hay email của họ.</p>
      </div>
      {groups && groups.length > 0 && (
        <div className="co-grid">
          {groups.map((g) => (
            <Link key={g.id} href={`/coach/${g.id}`} className="co-card">
              <b>{g.name}</b>
              <span>{g.memberCount} học viên · mã {g.inviteCode}</span>
            </Link>
          ))}
        </div>
      )}
      {groups && groups.length === 0 && <p className="rn-hint">Bạn chưa có nhóm nào.</p>}
      <form className="rn-box" onSubmit={create}>
        <div className="rn-box-head">
          <h2 className="rn-h3">Tạo nhóm mới</h2>
          <span>Ví dụ: CLB chạy Thủ Đức, Nhóm sub-4 HM</span>
        </div>
        <div className="co-new">
          <input type="text" aria-label="Tên nhóm" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Tên nhóm" required />
          <button type="submit" className="sp-btn rn-big" disabled={busy || !name.trim()}>Tạo nhóm</button>
        </div>
        {error && <p className="rn-err" role="alert">{error}</p>}
      </form>
    </div>
  );
}

/** /coach/[id]: invite, members, paste a plan, the week with each workout's progress. */
export function CoachGroupPage({ id }: { id: string }) {
  return (
    <RunnerShell active="coach">
      <CoachGroup id={id} />
    </RunnerShell>
  );
}

function CoachGroup({ id }: { id: string }) {
  const { call } = useRunner();
  const router = useRouter();
  const now = today();
  const [monday, setMonday] = useState<IsoDate>(() => weekStart(today()));
  const [data, setData] = useState<{ group: Group; members: Member[]; assignments: Assignment[] }>();
  const [error, setError] = useState<string>();
  const [note, setNote] = useState<string>();
  const [open, setOpen] = useState<{ assignment?: Assignment; date: IsoDate }>();
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);

  const load = useCallback(async () => {
    try {
      setData(await call(`/coach/groups/${encodeURIComponent(id)}?from=${monday}&to=${addDays(monday, 6)}`));
      setError(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được nhóm.');
    }
  }, [call, id, monday]);
  useEffect(() => void load(), [load]);

  if (!data) return <div className="rn-page">{error ? <p className="rn-err" role="alert">{error}</p> : <p className="rn-hint">Đang tải nhóm…</p>}</div>;
  const { group, members, assignments } = data;
  const link = `${origin}/join/${group.inviteCode}`;
  const nameOf = (runnerId: string) => members.find((m) => m.runnerId === runnerId)?.displayName ?? 'Học viên đã rời nhóm';

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setError(undefined);
    setNote(undefined);
    try {
      await fn();
      if (done) setNote(done);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Có lỗi xảy ra.');
    }
  };
  const copy = (text: string, done: string) => void navigator.clipboard?.writeText(text).then(() => setNote(done));

  return (
    <div className="rn-page">
      <div className="rn-top">
        <div>
          <Link href="/coach" className="rn-back">← Nhóm HLV</Link>
          <span className="eyebrow">Nhóm · {members.length} học viên</span>
          <h1 className="rn-h1">{group.name}</h1>
        </div>
        <div className="rn-actions">
          <button type="button" className="rn-quiet" onClick={() => {
            const name = window.prompt('Tên nhóm mới', group.name);
            if (name?.trim()) void act(() => call(`/coach/groups/${group.id}`, { method: 'PATCH', json: { name } }));
          }}>Đổi tên</button>
          <button type="button" className="rn-quiet bad" onClick={() => {
            if (window.confirm(`Xoá nhóm “${group.name}”? Mọi bài đã giao và phản hồi của học viên sẽ mất.`))
              void call(`/coach/groups/${group.id}`, { method: 'DELETE' }).then(() => router.replace('/coach'), (e: unknown) => setError(e instanceof Error ? e.message : 'Không xoá được.'));
          }}>Xoá nhóm</button>
        </div>
      </div>
      {error && <p className="rn-err" role="alert">{error}</p>}
      {note && <p className="rn-ok" role="status">{note}</p>}

      <div className="co-layout">
        <div className="rn-page" style={{ gap: 20, paddingBottom: 0 }}>
          <section className="rn-box">
            <div className="rn-box-head">
              <h2 className="rn-h3">Giao giáo án</h2>
              <span>Dán cả tuần như bạn vẫn viết: mỗi ngày gồm ngày, tên bài, mô tả, số km. Xem trước rồi mới giao.</span>
            </div>
            <PlanImport
              today={now}
              members={members}
              onAssign={async (body: { days: PlanDay[]; runnerIds?: string[]; replace: boolean }) => {
                await call(`/coach/groups/${group.id}/plan`, { method: 'POST', json: body });
                setMonday(weekStart(body.days[0]!.date));
                await load();
              }}
            />
          </section>

          <section className="rn-box">
            <div className="tr-bar">
              <div className="tr-nav">
                <button type="button" className="tr-arrow" onClick={() => setMonday(addDays(monday, -7))} aria-label="Tuần trước">‹</button>
                <strong className="tr-period">{shortDate(monday)} – {shortDate(addDays(monday, 6))}</strong>
                <button type="button" className="tr-arrow" onClick={() => setMonday(addDays(monday, 7))} aria-label="Tuần sau">›</button>
                <button type="button" className="rn-quiet" onClick={() => setMonday(weekStart(now))}>Tuần này</button>
              </div>
              <button type="button" className="sp-btn rl-sm" disabled={!assignments.length} onClick={() => {
                const to = addDays(monday, 7);
                if (window.confirm(`Chép ${assignments.length} bài của tuần này sang tuần ${shortDate(to)} – ${shortDate(addDays(to, 6))}?`))
                  void act(() => call(`/coach/groups/${group.id}/copy-week`, { method: 'POST', json: { fromMonday: monday, toMonday: to } }), 'Đã chép sang tuần sau.');
              }}>Chép tuần này sang tuần sau</button>
            </div>
            <ol className="tr-week">
              {weekDays(monday).map((day) => {
                const list = assignments.filter((a) => a.date === day);
                return (
                  <li key={day} className={`tr-day${day === now ? ' today' : ''}${day < now ? ' past' : ''}`}>
                    <div className="tr-day-head">
                      <span>{weekdayShort(day)}</span>
                      <b>{shortDate(day)}</b>
                      {day === now && <em>Hôm nay</em>}
                    </div>
                    <div className="tr-day-body">
                      {list.map((a) => {
                        const p = assignmentProgress(a.date, a.targets, now);
                        return (
                          <div key={a.id} className="tr-card pl-card" style={toneStyle(a.title)}>
                            <button type="button" className="tr-card-main" onClick={() => setOpen({ assignment: a, date: a.date })}>
                              <span className="tr-card-type">{a.title}{a.plannedKm !== undefined && a.plannedKm > 0 ? ` · ${kmText(a.plannedKm)}` : ''}</span>
                              {a.detail && <span className="tr-card-desc">{a.detail}</span>}
                              <span className="co-progress">
                                <b>{p.done}</b>/{p.total} hoàn thành{p.missed ? <> · <em>{p.missed} bỏ lỡ</em></> : ''}
                                {a.audience === 'SELECTED' ? ' · giao riêng' : ''}
                                {a.targets.some((t) => t.feedback) ? ' · có phản hồi' : ''}
                              </span>
                            </button>
                          </div>
                        );
                      })}
                      <button type="button" className="tr-add" onClick={() => setOpen({ date: day })} aria-label={`Thêm bài ngày ${shortDate(day)}`}>+ Thêm</button>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        </div>

        <aside className="co-side">
          <section className="co-invite">
            <span>Mã mời</span>
            <div className="co-code">{group.inviteCode}</div>
            <div className="co-link">{link}</div>
            <div className="co-invite-actions">
              <button type="button" className="main" onClick={() => copy(link, 'Đã chép link mời.')}>Chép link</button>
              <button type="button" onClick={() => copy(group.inviteCode, 'Đã chép mã.')}>Chép mã</button>
              <button type="button" onClick={() => {
                if (window.confirm('Làm mới mã? Mã và link cũ sẽ không dùng được nữa; học viên đã vào nhóm vẫn ở lại.'))
                  void act(() => call(`/coach/groups/${group.id}/code`, { method: 'POST' }), 'Đã làm mới mã mời.');
              }}>Làm mới mã</button>
            </div>
          </section>
          <section className="rn-box">
            <h2 className="rn-h3">Học viên</h2>
            {members.length === 0 && <p className="rn-hint">Chưa có ai. Gửi link mời ở trên cho học viên.</p>}
            <ul className="co-members">
              {members.map((m) => (
                <li key={m.runnerId}>
                  <span>{m.displayName}</span>
                  <button type="button" className="rn-quiet bad" onClick={() => {
                    if (window.confirm(`Xoá ${m.displayName} khỏi nhóm? Các bài đã giao cho họ sẽ biến mất khỏi lịch của họ.`))
                      void act(() => call(`/coach/groups/${group.id}/members/${m.runnerId}`, { method: 'DELETE' }));
                  }}>Xoá</button>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>

      {open && (
        <AssignmentSheet
          groupId={group.id}
          date={open.date}
          {...(open.assignment ? { assignment: open.assignment } : {})}
          nameOf={nameOf}
          today={now}
          onClose={() => setOpen(undefined)}
          onSaved={() => {
            setOpen(undefined);
            void load();
          }}
        />
      )}
    </div>
  );
}

function AssignmentSheet({ groupId, assignment, date, nameOf, today, onClose, onSaved }: {
  groupId: string;
  assignment?: Assignment;
  date: IsoDate;
  nameOf: (runnerId: string) => string;
  today: IsoDate;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { call } = useRunner();
  const [day, setDay] = useState(assignment?.date ?? date);
  const [title, setTitle] = useState(assignment?.title ?? '');
  const [detail, setDetail] = useState(assignment?.detail ?? '');
  const [km, setKm] = useState(assignment?.plannedKm !== undefined ? String(assignment.plannedKm).replace('.', ',') : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const t = km.trim();
    const v = Number(t.replace(',', '.'));
    if (t && !Number.isFinite(v)) return setError('Số km phải là số, ví dụ 10 hoặc 7,5.');
    setBusy(true);
    setError(undefined);
    try {
      if (assignment) {
        await call(`/coach/assignments/${assignment.id}`, { method: 'PATCH', json: { date: day, title, detail, plannedKm: t ? v : null } });
      } else {
        await call(`/coach/groups/${groupId}/plan`, { method: 'POST', json: { days: [{ date: day, title, detail, ...(t ? { plannedKm: v } : {}) }] } });
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không lưu được.');
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!assignment || !window.confirm('Xoá bài này? Trạng thái và phản hồi của học viên cho bài này cũng mất.')) return;
    setBusy(true);
    try {
      await call(`/coach/assignments/${assignment.id}`, { method: 'DELETE' });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xoá được.');
      setBusy(false);
    }
  };

  return (
    <Sheet title={assignment ? assignment.title : `Thêm bài ${weekdayShort(date)} ${shortDate(date)}`} onClose={onClose} wide>
      {assignment && (
        <>
          <StepsList steps={workoutSteps(assignment.detail)} />
          <div>
            <h3 className="rn-h3" style={{ fontSize: 18, marginBottom: 8 }}>Học viên ({assignment.targets.length})</h3>
            {assignment.targets.length === 0 && <p className="rn-hint">Chưa giao cho ai (nhóm chưa có học viên).</p>}
            <ul className="co-people">
              {assignment.targets.map((t) => (
                <li key={t.runnerId}>
                  <b>{nameOf(t.runnerId)}</b>
                  <span className={`tr-status st-${(t.status === 'PLANNED' && assignment.date < today ? 'missed' : t.status.toLowerCase())}`}>{statusLabel(t.status, assignment.date, today)}</span>
                  {t.feedback && <p>“{t.feedback}”</p>}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
      <form className="co-edit" onSubmit={save}>
        <div className="co-edit-row">
          <div>
            <label htmlFor="co-date">Ngày</label>
            <input id="co-date" type="date" value={day} onChange={(e) => setDay(e.target.value)} required />
          </div>
          <div>
            <label htmlFor="co-title">Tên bài</label>
            <input id="co-title" type="text" maxLength={40} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Interval" required />
          </div>
          <div>
            <label htmlFor="co-km">Km</label>
            <input id="co-km" type="text" inputMode="decimal" value={km} onChange={(e) => setKm(e.target.value)} placeholder="10" />
          </div>
        </div>
        <div>
          <label htmlFor="co-detail">Mô tả</label>
          <textarea id="co-detail" rows={3} maxLength={1000} value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="KĐ 2 km, 6×1 km @4:40 (nghỉ 2 phút), TL 2 km" />
        </div>
        {error && <p className="rn-err" role="alert">{error}</p>}
        <div className="rn-actions">
          <button type="submit" className="sp-btn rn-big" disabled={busy || !title.trim()}>{assignment ? 'Lưu thay đổi' : 'Giao cho cả nhóm'}</button>
          <button type="button" className="rn-quiet" onClick={onClose}>Huỷ</button>
          {assignment && <button type="button" className="rn-quiet bad tr-del" onClick={() => void remove()} disabled={busy}>Xoá bài</button>}
        </div>
      </form>
    </Sheet>
  );
}

/** /join/[code]: shows the group and its coach, then joins. */
export function JoinPage({ code }: { code: string }) {
  return (
    <RunnerShell active="training">
      <Join code={code} />
    </RunnerShell>
  );
}

function Join({ code }: { code: string }) {
  const { call } = useRunner();
  const [group, setGroup] = useState<{ name: string; coachName: string; memberCount: number; joined: boolean; isCoach: boolean }>();
  const [error, setError] = useState<string>();
  const [joined, setJoined] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    call<{ group: NonNullable<typeof group> }>(`/groups/join/${encodeURIComponent(code)}`).then(
      (r) => setGroup(r.group),
      (e: unknown) => setError(e instanceof Error ? e.message : 'Không mở được mã mời.'),
    );
  }, [call, code]);

  const join = async () => {
    setBusy(true);
    try {
      await call('/groups/join', { method: 'POST', json: { code } });
      setJoined(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tham gia được.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rn-page">
      <div className="rn-top">
        <div>
          <span className="eyebrow">Lời mời vào nhóm</span>
          <h1 className="rn-h1">{group ? group.name : 'Tham gia nhóm'}</h1>
        </div>
      </div>
      {error && <p className="rn-err" role="alert">{error}</p>}
      {!group && !error && <p className="rn-hint">Đang mở mã mời…</p>}
      {group && (
        <section className="rn-box">
          <p style={{ margin: 0, fontSize: 16, lineHeight: 1.55 }}>
            HLV <b>{group.coachName}</b> · {group.memberCount} học viên
          </p>
          <p className="rn-hint">Vào nhóm thì bài HLV giao hiện trong Lịch tập của bạn. HLV chỉ thấy bạn đánh dấu Hoàn thành / Bỏ lỡ và phản hồi bạn gửi; không thấy email, lịch sử chạy hay bài bạn tự thêm. Bạn rời nhóm lúc nào cũng được.</p>
          {group.isCoach ? (
            <p className="rn-warn">Bạn là HLV của nhóm này. <Link href="/coach">Mở trang nhóm</Link></p>
          ) : joined || group.joined ? (
            <div className="rn-actions">
              <p className="rn-ok" role="status">Bạn đã ở trong nhóm.</p>
              <Link href="/training" className="sp-btn rn-big">Xem bài hôm nay</Link>
            </div>
          ) : (
            <div className="rn-actions">
              <button type="button" className="sp-btn rn-big" disabled={busy} onClick={() => void join()}>Tham gia nhóm</button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
