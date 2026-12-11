'use client';

import { RunnerHero } from '../runner-art';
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

export function Brand() {
  return <span className="sp-brand">RunCheer</span>;
}

/** Page frame for signed-in screens. Without a valid sign-in it goes to /login. */
export function RunnerShell({ children, active }: { children: ReactNode; active: 'runs' | 'account' }) {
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
    if (!stored) return router.replace('/login');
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
        <div className="sp-msg">
          <h1>RunCheer</h1>
          <p>Đang tải…</p>
        </div>
      </div>
    );
  }

  return (
    <Ctx.Provider value={value}>
      <div className="sp-root">
        <div className="sp-wrap">
          <nav className="sp-nav rn-nav">
            <Brand />
            <span className="rn-links">
              <Link href="/runs" className={active === 'runs' ? 'on' : ''}>Buổi chạy</Link>
              <Link href="/account" className={active === 'account' ? 'on' : ''}>Tài khoản</Link>
              <Link href="/">Xem tuyến</Link>
            </span>
            <span className="rn-user">
              <Avatar />
              <span>{value.profile.displayName}</span>
              <button type="button" className="rn-link" onClick={() => void value.signOut()}>Đăng xuất</button>
            </span>
          </nav>
          {children}
        </div>
      </div>
    </Ctx.Provider>
  );
}

/** Frame for sign-in, sign-up and password screens (no account yet). */
export function AuthFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="sp-root">
      <div className="sp-wrap">
        <nav className="sp-nav"><Brand /></nav>
        <div className="rn-auth-split">
          <div>
            <h1 className="rn-title">{title}</h1>
            <div className="sp-rule" />
            <div className="rn-card">{children}</div>
          </div>
          <RunnerHero pose="sprint" word={'RUN YOUR\nOWN PACE'} caption="Chạy cùng người thân" />
        </div>
      </div>
    </div>
  );
}
