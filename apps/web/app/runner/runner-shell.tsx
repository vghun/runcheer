'use client';

import { BrandMark, SiteFooter, SiteNav, TAGLINE_VI } from '../chrome';
import { PHOTOS } from '../photos';
import './runner.css';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError, clearAuth, readStoredToken, type Profile } from './api';
import { Avatar } from './avatar';

interface RunnerContext {
  profile: Profile;
  token: string;
  setProfile: (p: Profile) => void;
  /** Calls the API as the signed-in Runner. A 401 sends the Runner back to the sign-in page. */
  call: <T>(path: string, options?: Parameters<typeof api>[1]) => Promise<T>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<RunnerContext | null>(null);

export function useRunner(): RunnerContext {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useRunner must be used inside RunnerShell');
  return ctx;
}

/** Page frame for signed-in screens. Without a valid sign-in it goes to /login. */
export function RunnerShell({ children, active }: { children: ReactNode; active: 'runs' | 'new' | 'history' | 'training' | 'coach' | 'people' | 'account' }) {
  const router = useRouter();
  const [token, setToken] = useState<string>();
  const [profile, setProfile] = useState<Profile>();
  const [failure, setFailure] = useState<string>();

  const leave = useCallback(() => {
    clearAuth();
    router.replace('/login?expired=1');
  }, [router]);

  useEffect(() => {
    const stored = readStoredToken();
    // Never signed in (or the stored sign-in expired): plain sign-in page, no "expired" notice.
    // Never signed in: sign-in page, then back here (an invite link /join/… keeps working).
    if (!stored) return router.replace(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
    setToken(stored);
    api<{ profile: Profile }>('/me', { token: stored })
      .then((r) => setProfile(r.profile))
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 401) leave();
        else setFailure(e instanceof Error ? e.message : 'Có lỗi xảy ra.');
      });
  }, [leave, router]);

  const value = useMemo<RunnerContext | null>(() => {
    if (!token || !profile) return null;
    return {
      profile,
      token,
      setProfile,
      call: async <T,>(path: string, options: Parameters<typeof api>[1] = {}) => {
        try {
          return await api<T>(path, { ...options, token });
        } catch (e) {
          // Only "not signed in" ends the session. A 401 for a wrong password (delete account) must not.
          if (e instanceof ApiError && e.status === 401 && (e.code === 'Unauthorized' || e.code === 'NOT_SIGNED_IN')) leave();
          throw e;
        }
      },
      signOut: async () => {
        try {
          await api('/auth/logout', { method: 'POST', token });
        } catch {
          /* the token is dropped here either way */
        }
        clearAuth();
        router.replace('/login');
      },
    };
  }, [token, profile, leave, router]);

  if (failure) {
    return (
      <div className="sp-root">
        <SiteNav />
        <div className="sp-msg">
          <h1>Chưa kết nối được</h1>
          <p>{failure}</p>
        </div>
      </div>
    );
  }
  if (!value) {
    return (
      <div className="sp-root">
        <SiteNav />
        <div className="sp-msg">
          <h1>Đang tải</h1>
          <p>Đang mở tài khoản của bạn…</p>
        </div>
      </div>
    );
  }

  return (
    <Ctx.Provider value={value}>
      <div className="sp-root">
        <SiteNav
          links={
            <>
              <Link href="/runs" className={active === 'runs' ? 'on' : ''}>Race của bạn</Link>
              <Link href="/runs/new" className={active === 'new' ? 'on' : ''}>Tạo race</Link>
              <Link href="/training" className={active === 'training' ? 'on' : ''}>Lịch tập</Link>
              <Link href="/coach" className={active === 'coach' ? 'on' : ''}>Nhóm</Link>
              <Link href="/history" className={active === 'history' ? 'on' : ''}>Lịch sử</Link>
              <PeopleLink on={active === 'people'} />
              <Link href="/account" className={active === 'account' ? 'on' : ''}>Tài khoản</Link>
              <Link href="/">Xem tuyến</Link>
            </>
          }
        >
          <span className="rn-user">
            <Link href="/account" className="rn-user-link" title={value.profile.displayName} aria-label={`Tài khoản: ${value.profile.displayName}`}>
              <Avatar size={34} />
            </Link>
            <button type="button" className="rn-signout" onClick={() => void value.signOut()}>Đăng xuất</button>
          </span>
        </SiteNav>
        <main className="sp-wrap rn-main">{children}</main>
        <SiteFooter map={active === 'new'} />
      </div>
    </Ctx.Provider>
  );
}

/** Frame for sign-in, sign-up and password screens (no account yet): photo panel on one side, the form on the other. */
export function AuthFrame({ title, lead, children }: { title: string; lead?: ReactNode; children: ReactNode }) {
  const photo = PHOTOS.trailSunset;
  return (
    <div className="au-root">
      <div className="au-photo">
        <img src={photo.src} width={photo.width} height={photo.height} alt={photo.alt} decoding="async" />
        <Link href="/" className="au-brand" aria-label="RunCheer, trang đầu">
          RunCheer<BrandMark />
        </Link>
        <a className="au-credit" href={photo.page} target="_blank" rel="noopener noreferrer">
          Ảnh: {photo.by} / Unsplash
        </a>
        <div className="au-claim">
          <p lang="en">
            Always
            <br />
            by your
            <br />
            <em>side.</em>
          </p>
          <span>{TAGLINE_VI}</span>
        </div>
      </div>
      <main className="au-side">
        <div className="au-panel">
          <div className="au-head">
            <h1>{title}</h1>
            {lead ? <p>{lead}</p> : null}
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}

/** "Bạn chạy" in the menu, with the number of follow requests waiting (asked once per page). */
function PeopleLink({ on }: { on: boolean }) {
  const ctx = useContext(Ctx);
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    if (!ctx) return;
    ctx
      .call<{ requests: unknown[] }>('/follows')
      .then((r) => setWaiting(r.requests.length))
      .catch(() => undefined);
    // Once per page: the menu is not live.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx?.token]);
  return (
    <Link href="/people" className={on ? 'on' : ''}>
      Bạn chạy{waiting > 0 ? <span className="pp-badge" aria-label={`${waiting} lời mời theo dõi`}>{waiting}</span> : null}
    </Link>
  );
}
