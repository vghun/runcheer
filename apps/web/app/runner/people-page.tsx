'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { SectionHead } from '../chrome';
import type { SessionSummary } from './api';
import { PersonAvatar } from './avatar';
import { Cover } from './cover';
import { analyzeRun, RunResultView, RunRows, type RunResult, type RunView } from './history-page';
import { RunnerShell, useRunner } from './runner-shell';

interface Card {
  id: string;
  displayName: string;
  hasAvatar: boolean;
}
interface Lists {
  requests: Array<Card & { at: number }>;
  followers: Array<Card & { since: number }>;
  following: Array<Card & { status: 'PENDING' | 'ACCEPTED'; at: number }>;
}
type Relation = 'SELF' | 'NONE' | 'PENDING' | 'ACCEPTED';
interface Person extends Card {
  hasCover: boolean;
  coverUpdatedAt?: number;
  followerCount: number;
  followingCount: number;
}

const avatarPath = (id: string) => `/people/${encodeURIComponent(id)}/avatar`;
const dayText = (ms: number) => new Date(ms).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' });
/** What people type from a message: letters and digits only. */
const cleanCode = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

function PersonLine({ person, sub, href, children }: { person: Card; sub?: string; href?: string; children?: React.ReactNode }) {
  const body = (
    <>
      <PersonAvatar path={avatarPath(person.id)} has={person.hasAvatar} name={person.displayName} size={44} />
      <span className="pp-name">
        <b>{person.displayName}</b>
        {sub ? <small>{sub}</small> : null}
      </span>
    </>
  );
  return (
    <li className="pp-line">
      {href ? <Link href={href} className="pp-who">{body}</Link> : <span className="pp-who">{body}</span>}
      {children ? <span className="pp-acts">{children}</span> : null}
    </li>
  );
}

/** /people: my profile link, requests to answer, my followers, whom I follow, and a box for a code. */
function People() {
  const { call } = useRunner();
  const router = useRouter();
  const [lists, setLists] = useState<Lists>();
  const [mine, setMine] = useState<{ code: string; url: string }>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState('');

  const load = useCallback(async () => {
    try {
      const [l, c] = await Promise.all([call<Lists>('/follows'), call<{ code: string; url: string }>('/me/profile-code')]);
      setLists(l);
      setMine(c);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được danh sách.');
    }
  }, [call]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Có lỗi xảy ra.');
    } finally {
      setBusy(false);
    }
  };
  const id = (x: string) => encodeURIComponent(x);
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="rn-page pp-page">
      <div className="rn-intro">
        <span className="eyebrow">Theo dõi nhau</span>
        <h1 className="rn-h1">Bạn chạy</h1>
        <p>Gửi link hồ sơ cho bạn chạy. Họ gửi lời mời theo dõi, bạn chấp nhận thì họ mới thấy tên, ảnh, ảnh bìa và các buổi chạy đã xong của bạn (kể cả bản đồ). Nhịp tim, email và buổi đang chạy không bao giờ hiện cho người khác.</p>
      </div>
      {error && <p className="rn-err" role="alert">{error}</p>}

      <div className="pp-grid">
        <section className="rn-box">
          <div className="rn-box-head">
            <b>Link hồ sơ của bạn</b>
            <span>Ai có link chỉ thấy tên và ảnh đại diện của bạn, rồi gửi lời mời để bạn duyệt.</span>
          </div>
          {mine ? (
            <>
              <code className="pp-code">{mine.code}</code>
              <p className="pp-url">{mine.url}</p>
              <div className="rn-actions">
                <button type="button" className="sp-btn primary" onClick={() => void copy(mine.url)}>{copied ? 'Đã sao chép' : 'Sao chép link'}</button>
                <button
                  type="button"
                  className="rn-quiet"
                  disabled={busy}
                  onClick={() => {
                    if (confirm('Đổi mã mới? Link cũ ngừng hoạt động; người đang theo dõi bạn vẫn giữ nguyên.')) {
                      setCopied(false);
                      void act(async () => setMine(await call<{ code: string; url: string }>('/me/profile-code', { method: 'POST' })));
                    }
                  }}
                >
                  Đổi mã
                </button>
              </div>
            </>
          ) : (
            <p className="rn-hint">Đang tải…</p>
          )}
        </section>

        <form
          className="rn-box rn-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.length === 8) router.push(`/u/${code}`);
          }}
        >
          <div className="rn-box-head">
            <b>Có mã của bạn chạy?</b>
            <span>Nhập 8 ký tự trong link họ gửi (phần sau /u/).</span>
          </div>
          <div>
            <label htmlFor="pp-code">Mã hồ sơ</label>
            <input id="pp-code" type="text" autoComplete="off" autoCapitalize="characters" value={code} onChange={(e) => setCode(cleanCode(e.target.value))} placeholder="VD: K7M2QX9P" />
          </div>
          <div className="rn-actions">
            <button type="submit" className="sp-btn" disabled={code.length !== 8}>Xem hồ sơ</button>
          </div>
        </form>
      </div>

      {!lists && !error ? <p className="rn-empty">Đang tải…</p> : null}
      {lists ? (
        <>
          <section className="sp-section">
            <SectionHead eyebrow="Chờ bạn duyệt" title={`Lời mời theo dõi ${lists.requests.length}`} />
            {lists.requests.length === 0 ? (
              <p className="rn-empty">Chưa có lời mời nào.</p>
            ) : (
              <ul className="pp-list">
                {lists.requests.map((p) => (
                  <PersonLine key={p.id} person={p} sub={`gửi ngày ${dayText(p.at)}`}>
                    <button type="button" className="sp-btn primary" disabled={busy} onClick={() => void act(() => call(`/follows/requests/${id(p.id)}/accept`, { method: 'POST' }))}>Chấp nhận</button>
                    <button type="button" className="rn-quiet" disabled={busy} onClick={() => void act(() => call(`/follows/followers/${id(p.id)}`, { method: 'DELETE' }))}>Từ chối</button>
                  </PersonLine>
                ))}
              </ul>
            )}
          </section>

          <div className="pp-grid">
            <section className="sp-section">
              <SectionHead eyebrow="Xem được hồ sơ của bạn" title={`Người theo dõi bạn ${lists.followers.length}`} />
              {lists.followers.length === 0 ? (
                <p className="rn-empty">Chưa có ai. Gửi link hồ sơ cho bạn chạy để họ theo dõi bạn.</p>
              ) : (
                <ul className="pp-list">
                  {lists.followers.map((p) => (
                    <PersonLine key={p.id} person={p} sub={`từ ${dayText(p.since)}`}>
                      <button
                        type="button"
                        className="rn-quiet bad"
                        disabled={busy}
                        onClick={() => {
                          if (confirm(`Xoá ${p.displayName} khỏi người theo dõi? Họ không xem được hồ sơ của bạn nữa.`)) void act(() => call(`/follows/followers/${id(p.id)}`, { method: 'DELETE' }));
                        }}
                      >
                        Xoá
                      </button>
                    </PersonLine>
                  ))}
                </ul>
              )}
            </section>

            <section className="sp-section">
              <SectionHead eyebrow="Bạn xem được" title={`Đang theo dõi ${lists.following.filter((p) => p.status === 'ACCEPTED').length}`} />
              {lists.following.length === 0 ? (
                <p className="rn-empty">Bạn chưa theo dõi ai. Mở link hồ sơ bạn chạy gửi, hoặc nhập mã ở trên.</p>
              ) : (
                <ul className="pp-list">
                  {lists.following.map((p) => (
                    <PersonLine key={p.id} person={p} sub={p.status === 'PENDING' ? 'đang chờ duyệt' : `từ ${dayText(p.at)}`} {...(p.status === 'ACCEPTED' ? { href: `/people/${id(p.id)}` } : {})}>
                      <button
                        type="button"
                        className="rn-quiet"
                        disabled={busy}
                        onClick={() => {
                          if (confirm(p.status === 'PENDING' ? `Huỷ lời mời gửi ${p.displayName}?` : `Bỏ theo dõi ${p.displayName}?`)) void act(() => call(`/follows/${id(p.id)}`, { method: 'DELETE' }));
                        }}
                      >
                        {p.status === 'PENDING' ? 'Huỷ lời mời' : 'Bỏ theo dõi'}
                      </button>
                    </PersonLine>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}

export function PeoplePage() {
  return (
    <RunnerShell active="people">
      <People />
    </RunnerShell>
  );
}

/** /u/[code]: who the link belongs to (name and avatar only), then the request. */
function ProfileCode({ code }: { code: string }) {
  const { call } = useRunner();
  const [found, setFound] = useState<{ person: Card; relation: Relation }>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    call<{ person: Card; relation: Relation }>(`/people/code/${encodeURIComponent(code)}`).then(setFound, (e: unknown) => setError(e instanceof Error ? e.message : 'Không mở được link.'));
  }, [call, code]);

  const request = async () => {
    setBusy(true);
    setError(undefined);
    try {
      setFound(await call<{ person: Card; relation: Relation }>('/follows', { method: 'POST', json: { code } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không gửi được lời mời.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rn-page pp-page">
      <div className="rn-intro">
        <span className="eyebrow">Link hồ sơ</span>
        <h1 className="rn-h1">Theo dõi bạn chạy</h1>
      </div>
      {error && <p className="rn-err" role="alert">{error}</p>}
      {!found && !error ? <p className="rn-hint">Đang mở link…</p> : null}
      {found ? (
        <section className="rn-box pp-card">
          <PersonAvatar path={`/people/code/${encodeURIComponent(code)}`} has={false} name={found.person.displayName} size={88} />
          <b className="pp-big">{found.person.displayName}</b>
          {found.relation === 'SELF' ? (
            <p className="rn-warn">Đây là link hồ sơ của chính bạn. <Link href="/people">Gửi nó cho bạn chạy</Link></p>
          ) : found.relation === 'ACCEPTED' ? (
            <Link href={`/people/${encodeURIComponent(found.person.id)}`} className="sp-btn primary rn-big">Xem hồ sơ</Link>
          ) : found.relation === 'PENDING' ? (
            <p className="rn-ok" role="status">Đã gửi lời mời, đang chờ {found.person.displayName} duyệt.</p>
          ) : (
            <>
              <p className="rn-hint">Gửi lời mời theo dõi. Khi {found.person.displayName} chấp nhận, bạn sẽ thấy ảnh bìa và các buổi chạy đã xong của họ. Họ không thấy gì của bạn trừ tên và ảnh đại diện.</p>
              <button type="button" className="sp-btn primary rn-big" disabled={busy} onClick={() => void request()}>Gửi lời mời theo dõi</button>
            </>
          )}
        </section>
      ) : null}
      <Link href="/people" className="rn-back">← Bạn chạy</Link>
    </div>
  );
}

export function ProfileCodePage({ code }: { code: string }) {
  return (
    <RunnerShell active="people">
      <ProfileCode code={code} />
    </RunnerShell>
  );
}

/** /people/[id]: the cover, name and finished runs of someone the Runner follows. */
function PersonView({ personId }: { personId: string }) {
  const { call } = useRunner();
  const [person, setPerson] = useState<Person>();
  const [rows, setRows] = useState<Array<{ result: RunResult; view: RunView }>>();
  const [error, setError] = useState<string>();
  const base = `/people/${encodeURIComponent(personId)}`;

  useEffect(() => {
    void (async () => {
      try {
        const r = await call<{ person: Person; sessions: SessionSummary[] }>(base);
        setPerson(r.person);
        const results = await Promise.all(r.sessions.slice(0, 50).map((s) => call<RunResult>(`${base}/sessions/${encodeURIComponent(s.id)}/result`)));
        setRows(results.map((result) => ({ result, view: analyzeRun(result) })));
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Không tải được hồ sơ.');
      }
    })();
  }, [call, base]);

  if (error) return <div className="rn-page"><p className="rn-err" role="alert">{error}</p><Link href="/people" className="rn-back">← Bạn chạy</Link></div>;
  if (!person) return <div className="rn-page"><p className="rn-empty">Đang tải…</p></div>;
  return (
    <div className="rn-page rl-page">
      <Cover className="rl-cover" person={person}>
        <div className="cv-over">
          <PersonAvatar path={avatarPath(person.id)} has={person.hasAvatar} name={person.displayName} size={64} />
          <div className="cv-text">
            <span className="cv-hello">{person.displayName}</span>
            <span className="cv-tag">{person.followerCount} người theo dõi · đang theo dõi {person.followingCount}</span>
          </div>
        </div>
      </Cover>
      <section className="sp-section">
        <SectionHead eyebrow="Đã chạy" title="Lịch sử race" aside={<Link href="/people" className="rn-quiet">← Bạn chạy</Link>} />
        {!rows ? <p className="rn-empty">Đang tải…</p> : null}
        {rows && rows.length === 0 ? <p className="rn-empty">{person.displayName} chưa có buổi chạy nào kết thúc.</p> : null}
        {rows && rows.length > 0 ? <RunRows rows={rows} hrefOf={(sid) => `${base}/runs/${encodeURIComponent(sid)}`} /> : null}
      </section>
    </div>
  );
}

export function PersonPage({ personId }: { personId: string }) {
  return (
    <RunnerShell active="people">
      <PersonView personId={personId} />
    </RunnerShell>
  );
}

export function PersonRunPage({ personId, sessionId }: { personId: string; sessionId: string }) {
  const base = `/people/${encodeURIComponent(personId)}`;
  return (
    <RunnerShell active="people">
      <RunResultView path={`${base}/sessions/${encodeURIComponent(sessionId)}/result`} back={{ href: base, label: 'Hồ sơ' }} />
    </RunnerShell>
  );
}
