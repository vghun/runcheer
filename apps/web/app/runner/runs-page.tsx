'use client';

import { daysBetween, DEFAULT_RACE_START_CONFIG, localDate, raceCountdown } from '@runcheer/geo-core';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { PhotoStrip } from '../photos';
import { type RaceSummary, type SessionSummary, type ShareLink } from './api';
import { Avatar } from './avatar';
import { Cover } from './cover';
import { TAGLINE, TAGLINE_VI } from '../chrome';
import { RunnerShell, useRunner } from './runner-shell';

const time = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
const day = (ms: number) => new Date(ms).toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
const when = (ms: number) => `${time(ms)} · ${day(ms)}`;

/** A race that never started is "past" once auto start would have given up waiting (3 h after the start time). */
const isPastUnstarted = (r: RaceSummary, now: number) => r.status !== 'LIVE' && r.status !== 'FINISHED' && now > r.scheduledStartAt + DEFAULT_RACE_START_CONFIG.autoStartGiveUpMs;

/** "Còn 2 ngày" (calendar days in Vietnam time, same as the countdown line), or "Còn 5 giờ" / "Còn 20 phút" on race day. */
function countdown(ms: number, now: number): string {
  const left = ms - now;
  if (left <= 0) return 'Đã tới giờ';
  const days = daysBetween(localDate(now), localDate(ms));
  if (days >= 1) return `Còn ${days} ngày`;
  const min = Math.round(left / 60_000);
  if (min < 60) return `Còn ${min} phút`;
  return `Còn ${Math.round(min / 60)} giờ`;
}

/** Big date block on the left of a race: day number over the month. */
function DateBlock({ ms, small = false }: { ms: number; small?: boolean }) {
  const d = new Date(ms);
  return (
    <div className={`rl-date${small ? ' small' : ''}`} aria-hidden>
      <b>{String(d.getDate()).padStart(2, '0')}</b>
      <span>TH{d.getMonth() + 1}</span>
    </div>
  );
}

type PastItem = { kind: 'race'; race: RaceSummary; at: number } | { kind: 'run'; run: SessionSummary; at: number };

function Runs() {
  const { call, profile } = useRunner();
  const [sessions, setSessions] = useState<SessionSummary[]>();
  const [races, setRaces] = useState<RaceSummary[]>();
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  /** The full link exists only in the reply that created it (the server keeps a hash), so it is shown once. */
  const [fresh, setFresh] = useState<{ url: string; label: string }>();
  const [copied, setCopied] = useState(false);
  const now = Date.now();

  const load = useCallback(async () => {
    try {
      const [s, l, r] = await Promise.all([
        call<{ sessions: SessionSummary[] }>('/sessions'),
        call<{ links: ShareLink[] }>('/share-links'),
        call<{ races: RaceSummary[] }>('/races'),
      ]);
      setRaces(r.races);
      setSessions(s.sessions);
      setLinks([...l.links].sort((a, b) => b.createdAt - a.createdAt));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Có lỗi xảy ra.');
    }
  }, [call]);

  useEffect(() => {
    void load();
    // `call` is stable per sign-in; load once on entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Có lỗi xảy ra.');
    } finally {
      setBusy(false);
    }
  }

  const createLink = (scope: ShareLink['scope'], label: string) =>
    act(async () => {
      const r = await call<{ url: string }>('/share-links', { method: 'POST', json: { scope } });
      setCopied(false);
      setFresh({ url: r.url, label });
    });

  const deleteRace = (r: RaceSummary) => {
    const extra = r.status === 'FINISHED' ? ' Buổi chạy đã ghi (vị trí, pace) cũng bị xoá.' : '';
    if (confirm(`Xoá race "${r.name}"? Liên kết của race ngừng hoạt động ngay.${extra} Không khôi phục được.`)) {
      void act(async () => void (await call(`/races/${r.id}`, { method: 'DELETE' })));
    }
  };
  const deleteRun = (s: SessionSummary) => {
    if (confirm('Xoá buổi chạy này cùng vị trí và pace đã ghi? Không khôi phục được.')) void act(async () => void (await call(`/sessions/${s.id}`, { method: 'DELETE' })));
  };
  const endRun = (s: SessionSummary) => {
    if (confirm('Kết thúc buổi chạy này? Không thể tiếp tục sau khi kết thúc.')) void act(async () => void (await call(`/sessions/${s.id}/end`, { method: 'POST' })));
  };

  const raceName = (id: string) => races?.find((r) => r.id === id)?.name;
  const runName = (s: SessionSummary) => s.raceName ?? `Buổi chạy ${when(s.startedAt)}`;
  const linkLabel = (scope: ShareLink['scope']): string | undefined => {
    if (scope.kind === 'ALL_SESSIONS') return 'Mọi buổi chạy (liên kết chung)';
    if (scope.kind === 'RACE') {
      const name = raceName(scope.raceId);
      return name && `Race: ${name}`;
    }
    const s = sessions?.find((x) => x.id === scope.sessionId);
    return s && runName(s);
  };

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setError('Không sao chép được. Hãy chọn và sao chép thủ công.');
    }
  }

  if (races === undefined || sessions === undefined) {
    return <div className="rn-page">{error ? <p className="rn-err" role="alert">{error}</p> : <p className="rn-empty">Đang tải…</p>}</div>;
  }

  // Free runs: recorded without a race. Runs of a race are shown on the race.
  const freeRuns = sessions.filter((s) => !s.raceId);
  // "Còn X ngày nữa tới …": nearest race ahead, calendar days in Vietnam time (geo-core). Hidden when none.
  const nextRace = raceCountdown(races.map((r) => ({ name: r.name, scheduledStartAt: r.scheduledStartAt, finished: r.status === 'FINISHED' })), now);
  const liveRaces = races.filter((r) => r.status === 'LIVE');
  const liveRuns = freeRuns.filter((s) => s.status === 'LIVE');
  const upcoming = races.filter((r) => (r.status === 'DRAFT' || r.status === 'SHARED') && !isPastUnstarted(r, now)).sort((a, b) => a.scheduledStartAt - b.scheduledStartAt);
  const past: PastItem[] = [
    ...races.filter((r) => r.status === 'FINISHED' || isPastUnstarted(r, now)).map((race) => ({ kind: 'race' as const, race, at: race.startedAt ?? race.scheduledStartAt })),
    ...freeRuns.filter((s) => s.status === 'ENDED').map((run) => ({ kind: 'run' as const, run, at: run.startedAt })),
  ].sort((a, b) => b.at - a.at);
  // Only links that still work are listed (revoked ones and links of deleted runs are not shown).
  const activeLinks = links.filter((l) => l.status === 'ACTIVE' && linkLabel(l.scope) !== undefined);
  const runOf = (r: RaceSummary) => sessions.find((s) => s.id === r.sessionId);

  const regenerate = (l: ShareLink) => {
    if (confirm('Tạo liên kết mới? Liên kết cũ ngừng hoạt động ngay.')) {
      void act(async () => {
        const r = await call<{ url: string }>(`/share-links/${l.id}/regenerate`, { method: 'POST' });
        // The old one is revoked now: delete it so the list keeps only working links.
        await call(`/share-links/${l.id}`, { method: 'DELETE' });
        setCopied(false);
        setFresh({ url: r.url, label: linkLabel(l.scope) ?? '' });
      });
    }
  };
  const deleteLink = (l: ShareLink) => {
    if (confirm('Xoá liên kết này? Người đang xem sẽ không xem được nữa.')) void act(async () => void (await call(`/share-links/${l.id}`, { method: 'DELETE' })));
  };

  return (
    <div className="rn-page rl-page">
      <Cover className="rl-cover">
        <div className="cv-over">
          <Avatar size={56} />
          <div className="cv-text">
            <span className="cv-hello">Chào {profile.displayName}</span>
            <span className="cv-tag"><span lang="en">{TAGLINE}.</span> {TAGLINE_VI}</span>
          </div>
          <Link href="/account#cover" className="cv-edit">Đổi ảnh bìa</Link>
        </div>
      </Cover>
      {nextRace && (
        <p className={`rl-countdown${nextRace.kind === 'TODAY' ? ' today' : ''}`} role="status">
          {nextRace.kind === 'DAYS' && (
            <span className="rl-countdown-n">
              <b>{nextRace.days}</b>
              <small>ngày</small>
            </span>
          )}
          <span className="rl-countdown-text">{nextRace.text}</span>
        </p>
      )}
      <div className="rn-top">
        <div>
          <span className="eyebrow">Quản lý</span>
          <h1 className="rn-h1">Race của bạn</h1>
        </div>
        <Link href="/runs/new" className="sp-btn primary rn-big"><span aria-hidden>+</span> Tạo race</Link>
      </div>
      {error && <p className="rn-err" role="alert">{error}</p>}

      {fresh && (
        <div className="rn-fresh" role="status">
          <div className="rn-fresh-text">
            <span className="rn-fresh-for">Liên kết cho: {fresh.label}</span>
            <code>{fresh.url}</code>
            <span className="rn-fresh-hint">Liên kết chỉ hiện một lần này, vì máy chủ không lưu bản đầy đủ. Mất thì bấm "Tạo lại". Ai có liên kết đều xem được.</span>
          </div>
          <div className="rn-fresh-actions">
            <button type="button" className="rn-fresh-copy" onClick={() => void copy(fresh.url)}>{copied ? 'Đã sao chép' : 'Sao chép'}</button>
            <button type="button" className="rn-fresh-close" onClick={() => setFresh(undefined)}>Đóng</button>
          </div>
        </div>
      )}

      {(liveRaces.length > 0 || liveRuns.length > 0) && (
        <section className="rl-live" aria-label="Đang chạy">
          <span className="rl-live-label">Đang chạy</span>
          {liveRaces.map((r) => {
            const run = runOf(r);
            return (
              <div className="rl-live-row" key={r.id}>
                <div>
                  <Link href={`/runs/${r.id}`} className="rl-name">{r.name}</Link>
                  <small>Bắt đầu {r.startedAt !== undefined ? time(r.startedAt) : '—'} {r.startedBy === 'AUTO_GPS' ? '· tự động theo GPS' : '· bấm tay'}</small>
                </div>
                <div className="rn-actions">
                  <button type="button" className="rl-dark-btn" disabled={busy} onClick={() => void createLink({ kind: 'RACE', raceId: r.id }, `Race: ${r.name}`)}>Tạo liên kết</button>
                  {run && <button type="button" className="rl-dark-btn end" disabled={busy} onClick={() => endRun(run)}>Kết thúc</button>}
                </div>
              </div>
            );
          })}
          {liveRuns.map((s) => (
            <div className="rl-live-row" key={s.id}>
              <div>
                <span className="rl-name">{runName(s)}</span>
                <small>Chạy tự do · bắt đầu {time(s.startedAt)}</small>
              </div>
              <div className="rn-actions">
                <button type="button" className="rl-dark-btn" disabled={busy} onClick={() => void createLink({ kind: 'SESSION', sessionId: s.id }, runName(s))}>Tạo liên kết</button>
                <button type="button" className="rl-dark-btn end" disabled={busy} onClick={() => endRun(s)}>Kết thúc</button>
              </div>
            </div>
          ))}
        </section>
      )}

      <div className="rl-grid">
        <div className="rl-main">
          <section>
            <h2 className="rl-group">Sắp tới <span>{upcoming.length}</span></h2>
            {upcoming.length === 0 ? (
              <p className="rn-empty">Chưa có race nào sắp tới. Bấm "+ Tạo race", chọn file GPX và giờ xuất phát.</p>
            ) : (
              <ul className="rl-list">
                {upcoming.map((r) => (
                  <li className="rl-item" key={r.id}>
                    <DateBlock ms={r.scheduledStartAt} />
                    <div className="rl-body">
                      <Link href={`/runs/${r.id}`} className="rl-name">{r.name}</Link>
                      <small>
                        Xuất phát {when(r.scheduledStartAt)} · <b>{countdown(r.scheduledStartAt, now)}</b>
                      </small>
                      <span className={`rl-state${r.status === 'SHARED' ? ' ok' : ''}`}>{r.status === 'SHARED' ? 'ĐÃ CÓ LIÊN KẾT' : 'CHƯA CHIA SẺ'}</span>
                    </div>
                    <div className="rl-actions">
                      <Link href={`/runs/${r.id}`} className="sp-btn rl-sm">Chi tiết · 3D</Link>
                      <button type="button" className="sp-btn ghost rl-sm" disabled={busy} onClick={() => void createLink({ kind: 'RACE', raceId: r.id }, `Race: ${r.name}`)}>Tạo liên kết</button>
                      <button type="button" className="rl-icon-del" disabled={busy} onClick={() => deleteRace(r)} title="Xoá race" aria-label={`Xoá race ${r.name}`}>
                        <svg width="14" height="15" viewBox="0 0 14 15" fill="none" aria-hidden><path d="M1 3.5h12M5 3.5V2h4v1.5M2.5 3.5l.8 10h7.4l.8-10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h2 className="rl-group">Đã qua <span>{past.length}</span></h2>
            {past.length === 0 ? (
              <>
                <p className="rn-empty">Chưa có buổi chạy nào. Buổi chạy được ghi bằng app điện thoại.</p>
                <PhotoStrip />
              </>
            ) : (
              <ul className="rl-past">
                {past.map((item) =>
                  item.kind === 'race' ? (
                    <li key={item.race.id}>
                      <DateBlock ms={item.at} small />
                      <div className="rl-body">
                        <Link href={`/runs/${item.race.id}`} className="rl-past-name">{item.race.name}</Link>
                        <small>
                          {item.race.status === 'FINISHED'
                            ? `Đã chạy · bắt đầu ${when(item.race.startedAt ?? item.race.scheduledStartAt)}`
                            : `Không bắt đầu · dự kiến ${when(item.race.scheduledStartAt)}`}
                        </small>
                      </div>
                      <div className="rl-actions">
                        <Link href={`/runs/${item.race.id}`} className="sp-btn ghost rl-xs">Xem</Link>
                        <button type="button" className="rl-text-del" disabled={busy} onClick={() => deleteRace(item.race)}>Xoá</button>
                      </div>
                    </li>
                  ) : (
                    <li key={item.run.id}>
                      <DateBlock ms={item.at} small />
                      <div className="rl-body">
                        <span className="rl-past-name">{item.run.raceName ?? 'Chạy tự do'}</span>
                        <small>
                          {time(item.run.startedAt)}
                          {item.run.endedAt !== undefined && `–${time(item.run.endedAt)}`} · {day(item.run.startedAt)}
                        </small>
                      </div>
                      <div className="rl-actions">
                        <button type="button" className="sp-btn ghost rl-xs" disabled={busy} onClick={() => void createLink({ kind: 'SESSION', sessionId: item.run.id }, runName(item.run))}>Tạo liên kết</button>
                        <button type="button" className="rl-text-del" disabled={busy} onClick={() => deleteRun(item.run)}>Xoá</button>
                      </div>
                    </li>
                  ),
                )}
              </ul>
            )}
          </section>
        </div>

        <aside className="rl-aside" aria-label="Liên kết đang hoạt động">
          <h2 className="rl-group">Liên kết đang hoạt động <span>{activeLinks.length}</span></h2>
          <p className="rn-hint">
            Cổ động viên mở liên kết là xem được, không cần đăng nhập. Liên kết của một race hay một buổi chạy hết hiệu lực 24 giờ sau khi chạy xong; liên kết chung luôn mở buổi đang chạy (hoặc buổi vừa xong).
          </p>
          {activeLinks.length > 0 && (
            <ul className="rl-links">
              {activeLinks.map((l) => (
                <li key={l.id}>
                  <i aria-hidden />
                  <div>
                    <b>{linkLabel(l.scope)}</b>
                    <small>Tạo {when(l.createdAt)}</small>
                  </div>
                  <button type="button" className="rl-link-btn" disabled={busy} onClick={() => regenerate(l)}>Tạo lại</button>
                  <button type="button" className="rl-text-del" disabled={busy} onClick={() => deleteLink(l)}>Xoá</button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="rl-dashed" disabled={busy} onClick={() => void createLink({ kind: 'ALL_SESSIONS' }, 'Mọi buổi chạy của bạn')}>
            + Liên kết chung (mọi buổi chạy)
          </button>
        </aside>
      </div>
    </div>
  );
}

export function RunsPage() {
  return (
    <RunnerShell active="runs">
      <Runs />
    </RunnerShell>
  );
}
