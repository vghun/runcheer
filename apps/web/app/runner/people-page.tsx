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
type Friend = Card & { since: number };
type Relation = 'SELF' | 'NONE' | 'FRIEND';
interface Person extends Card {
  hasCover: boolean;
  coverUpdatedAt?: number;
  friendCount: number;
}
interface Invite {
  code: string;
  url: string;
  expiresAt: number;
}
interface FeedPage {
  items: Array<{ person: Card; session: SessionSummary }>;
  next?: number;
}
type FeedRow = { person: Card; result: RunResult; view: RunView };

const avatarPath = (id: string) => `/people/${encodeURIComponent(id)}/avatar`;
const personHref = (id: string) => `/people/${encodeURIComponent(id)}`;
const dayText = (ms: number) => new Date(ms).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' });
/** What people type from a message: letters and digits only. */
const cleanCode = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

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

/** Sends the invite link: the system share sheet where there is one (phones), else the clipboard. */
async function shareInvite(invite: Invite): Promise<'shared' | 'copied' | 'failed'> {
  const text = 'Kết bạn với mình trên RunCheer để xem buổi chạy của nhau:';
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: 'Kết bạn trên RunCheer', text, url: invite.url });
      return 'shared';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'failed';
    }
  }
  try {
    await navigator.clipboard.writeText(invite.url);
    return 'copied';
  } catch {
    return 'failed';
  }
}

/** The Runner's invite link: send it, see until when it works, replace it. */
function InviteBox({ invite, onRenew, busy }: { invite?: Invite; onRenew: () => void; busy: boolean }) {
  const [note, setNote] = useState<string>();
  return (
    <section className="rn-box pp-invite">
      <div className="rn-box-head">
        <b>Link kết bạn của bạn</b>
        <span>Gửi cho bạn chạy qua Zalo, Messenger… Họ mở link, bấm “Kết bạn” là hai người xem được buổi chạy đã xong của nhau.</span>
      </div>
      {invite ? (
        <>
          <p className="pp-url">{invite.url}</p>
          <p className="rn-hint">Dùng được tới {dayText(invite.expiresAt)}. Hết hạn thì mở lại trang này để lấy link mới.</p>
          <div className="rn-actions">
            <button type="button" className="sp-btn primary" onClick={() => void shareInvite(invite).then((r) => setNote(r === 'copied' ? 'Đã sao chép link.' : r === 'shared' ? undefined : 'Không gửi được, hãy chép link ở trên.'))}>
              Gửi link
            </button>
            <button
              type="button"
              className="rn-quiet"
              disabled={busy}
              onClick={() => {
                if (confirm('Đổi link mới? Link cũ ngừng hoạt động; bạn bè hiện có vẫn giữ nguyên.')) {
                  setNote(undefined);
                  onRenew();
                }
              }}
            >
              Đổi link
            </button>
          </div>
          {note ? <p className="rn-ok" role="status">{note}</p> : null}
        </>
      ) : (
        <p className="rn-hint">Đang tải…</p>
      )}
    </section>
  );
}

/** Finished runs of friends, newest first, with "Xem thêm". Numbers are worked out by geo-core (`analyzeRun`). */
function Feed({ friends }: { friends: Friend[] }) {
  const { call } = useRunner();
  const [rows, setRows] = useState<FeedRow[]>();
  const [next, setNext] = useState<number>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const loadPage = useCallback(
    async (before?: number) => {
      setBusy(true);
      setError(undefined);
      try {
        const page = await call<FeedPage>(`/feed${before !== undefined ? `?before=${before}` : ''}`);
        const got = await Promise.all(
          page.items.map(async ({ person, session }) => {
            const result = await call<RunResult>(`${personHref(person.id)}/sessions/${encodeURIComponent(session.id)}/result`);
            return { person, result, view: analyzeRun(result) };
          }),
        );
        setRows((old) => (before !== undefined ? [...(old ?? []), ...got] : got));
        setNext(page.next);
      } catch (e) {
        setError(message(e, 'Không tải được bảng tin.'));
      } finally {
        setBusy(false);
      }
    },
    [call],
  );

  useEffect(() => {
    void loadPage();
  }, [loadPage]);

  if (error && !rows) return <p className="rn-err" role="alert">{error}</p>;
  if (!rows) return <p className="rn-empty">Đang tải…</p>;
  if (rows.length === 0)
    return <p className="rn-empty">{friends.length === 0 ? 'Chưa có bạn nào. Bấm “Mời bạn” để gửi link kết bạn cho bạn chạy.' : 'Bạn bè chưa có buổi chạy nào kết thúc.'}</p>;
  return (
    <>
      <ul className="pp-feed">
        {rows.map((r) => (
          <li key={r.result.session.id} className="pp-feed-item">
            <Link href={personHref(r.person.id)} className="pp-feed-who">
              <PersonAvatar path={avatarPath(r.person.id)} has={r.person.hasAvatar} name={r.person.displayName} size={32} />
              <b>{r.person.displayName}</b>
            </Link>
            <RunRows rows={[r]} hrefOf={(sid) => `${personHref(r.person.id)}/runs/${encodeURIComponent(sid)}`} />
          </li>
        ))}
      </ul>
      {error ? <p className="rn-err" role="alert">{error}</p> : null}
      {next !== undefined ? (
        <div className="rn-actions">
          <button type="button" className="sp-btn" disabled={busy} onClick={() => void loadPage(next)}>{busy ? 'Đang tải…' : 'Xem thêm'}</button>
        </div>
      ) : null}
    </>
  );
}

/** /people: the feed of friends' runs, and the friends tab (invite link, a box for a code, the list). */
function People() {
  const { call } = useRunner();
  const router = useRouter();
  const [tab, setTab] = useState<'feed' | 'friends'>('feed');
  const [friends, setFriends] = useState<Friend[]>();
  const [invite, setInvite] = useState<Invite>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [sent, setSent] = useState<string>();

  const load = useCallback(async () => {
    try {
      const [f, c] = await Promise.all([call<{ friends: Friend[] }>('/friends'), call<Invite>('/me/profile-code')]);
      setFriends(f.friends);
      setInvite(c);
    } catch (e) {
      setError(message(e, 'Không tải được danh sách bạn.'));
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
      setError(message(e, 'Có lỗi xảy ra.'));
    } finally {
      setBusy(false);
    }
  };
  const renew = () => void act(async () => setInvite(await call<Invite>('/me/profile-code', { method: 'POST' })));

  return (
    <div className="rn-page pp-page">
      <div className="rn-top">
        <div>
          <span className="eyebrow">Bạn bè</span>
          <h1 className="rn-h1">Bạn chạy</h1>
        </div>
        <button
          type="button"
          className="sp-btn primary rn-big"
          disabled={!invite}
          onClick={() => invite && void shareInvite(invite).then((r) => setSent(r === 'copied' ? 'Đã sao chép link kết bạn, dán vào tin nhắn gửi bạn chạy.' : r === 'failed' ? 'Không gửi được. Chép link ở tab Bạn bè.' : undefined))}
        >
          <span aria-hidden>+</span> Mời bạn
        </button>
      </div>
      {sent ? <p className="rn-ok" role="status">{sent}</p> : null}
      {error && <p className="rn-err" role="alert">{error}</p>}

      <nav className="tt-tabs" aria-label="Bạn chạy">
        <button type="button" className={tab === 'feed' ? 'on' : ''} aria-pressed={tab === 'feed'} onClick={() => setTab('feed')}>Bảng tin</button>
        <button type="button" className={tab === 'friends' ? 'on' : ''} aria-pressed={tab === 'friends'} onClick={() => setTab('friends')}>
          Bạn bè{friends ? ` ${friends.length}` : ''}
        </button>
      </nav>

      {tab === 'feed' ? (
        friends ? <Feed friends={friends} /> : !error ? <p className="rn-empty">Đang tải…</p> : null
      ) : (
        <>
          <div className="pp-grid">
            <InviteBox invite={invite} onRenew={renew} busy={busy} />
            <form
              className="rn-box rn-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (code.length === 8) router.push(`/u/${code}`);
              }}
            >
              <div className="rn-box-head">
                <b>Bạn chạy gửi mã?</b>
                <span>Nhập 8 ký tự sau /u/ trong link họ gửi.</span>
              </div>
              <div>
                <label htmlFor="pp-code">Mã kết bạn</label>
                <input id="pp-code" type="text" autoComplete="off" autoCapitalize="characters" value={code} onChange={(e) => setCode(cleanCode(e.target.value))} placeholder="VD: K7M2QX9P" />
              </div>
              <div className="rn-actions">
                <button type="submit" className="sp-btn" disabled={code.length !== 8}>Mở</button>
              </div>
            </form>
          </div>

          <section className="sp-section">
            <SectionHead eyebrow="Xem được buổi chạy của nhau" title={`Bạn bè ${friends?.length ?? ''}`} />
            {!friends ? <p className="rn-empty">Đang tải…</p> : null}
            {friends && friends.length === 0 ? <p className="rn-empty">Chưa có bạn nào. Gửi link kết bạn ở trên.</p> : null}
            {friends && friends.length > 0 ? (
              <ul className="pp-list">
                {friends.map((p) => (
                  <PersonLine key={p.id} person={p} sub={`bạn từ ${dayText(p.since)}`} href={personHref(p.id)}>
                    <button
                      type="button"
                      className="rn-quiet bad"
                      disabled={busy}
                      onClick={() => {
                        if (confirm(`Xoá ${p.displayName} khỏi bạn bè? Hai người không xem được buổi chạy của nhau nữa.`)) void act(() => call(`/friends/${encodeURIComponent(p.id)}`, { method: 'DELETE' }));
                      }}
                    >
                      Xoá bạn
                    </button>
                  </PersonLine>
                ))}
              </ul>
            ) : null}
          </section>
        </>
      )}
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

/** /u/[code]: who the link belongs to (name and avatar only), then "Kết bạn". */
function ProfileCode({ code }: { code: string }) {
  const { call } = useRunner();
  const router = useRouter();
  const [found, setFound] = useState<{ person: Card; relation: Relation }>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    call<{ person: Card; relation: Relation }>(`/people/code/${encodeURIComponent(code)}`).then(setFound, (e: unknown) => setError(message(e, 'Không mở được link.')));
  }, [call, code]);

  const join = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const r = await call<{ person: Card; relation: Relation }>('/friends', { method: 'POST', json: { code } });
      router.push(personHref(r.person.id));
    } catch (e) {
      setError(message(e, 'Không kết bạn được.'));
      setBusy(false);
    }
  };

  return (
    <div className="rn-page pp-page">
      <div className="rn-intro">
        <span className="eyebrow">Link kết bạn</span>
        <h1 className="rn-h1">Kết bạn chạy</h1>
      </div>
      {error && <p className="rn-err" role="alert">{error}</p>}
      {!found && !error ? <p className="rn-hint">Đang mở link…</p> : null}
      {found ? (
        <section className="rn-box pp-card">
          <PersonAvatar path={`/people/code/${encodeURIComponent(code)}`} has={false} name={found.person.displayName} size={88} />
          <b className="pp-big">{found.person.displayName}</b>
          {found.relation === 'SELF' ? (
            <p className="rn-warn">Đây là link kết bạn của chính bạn. <Link href="/people">Gửi nó cho bạn chạy</Link></p>
          ) : found.relation === 'FRIEND' ? (
            <>
              <p className="rn-ok" role="status">Hai bạn đã là bạn bè.</p>
              <Link href={personHref(found.person.id)} className="sp-btn primary rn-big">Xem hồ sơ</Link>
            </>
          ) : (
            <>
              <p className="rn-hint">Kết bạn thì hai người xem được ảnh bìa và các buổi chạy đã xong của nhau (kể cả bản đồ). Không ai thấy email, nhịp tim hay buổi đang chạy. Xoá bạn lúc nào cũng được.</p>
              <button type="button" className="sp-btn primary rn-big" disabled={busy} onClick={() => void join()}>{busy ? 'Đang kết bạn…' : 'Kết bạn'}</button>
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

/** /people/[id]: the cover, name and finished runs of a friend. */
function PersonView({ personId }: { personId: string }) {
  const { call, profile } = useRunner();
  const router = useRouter();
  const [removing, setRemoving] = useState(false);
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
            <span className="cv-tag">{person.friendCount} bạn bè</span>
          </div>
        </div>
      </Cover>
      <section className="sp-section">
        <SectionHead eyebrow="Đã chạy" title="Lịch sử" aside={<Link href="/people" className="rn-quiet">← Bạn chạy</Link>} />
        {!rows ? <p className="rn-empty">Đang tải…</p> : null}
        {rows && rows.length === 0 ? <p className="rn-empty">{person.displayName} chưa có buổi chạy nào kết thúc.</p> : null}
        {rows && rows.length > 0 ? <RunRows rows={rows} hrefOf={(sid) => `${base}/runs/${encodeURIComponent(sid)}`} /> : null}
      </section>
      {person.id !== profile.id ? (
        <div className="rn-actions pp-remove">
          <button
            type="button"
            className="rn-quiet bad"
            disabled={removing}
            onClick={() => {
              if (!confirm(`Xoá ${person.displayName} khỏi bạn bè? Hai người không xem được buổi chạy của nhau nữa.`)) return;
              setRemoving(true);
              call(`/friends/${encodeURIComponent(person.id)}`, { method: 'DELETE' }).then(
                () => router.push('/people'),
                (e: unknown) => {
                  setError(message(e, 'Không xoá được.'));
                  setRemoving(false);
                },
              );
            }}
          >
            Xoá bạn
          </button>
        </div>
      ) : null}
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
