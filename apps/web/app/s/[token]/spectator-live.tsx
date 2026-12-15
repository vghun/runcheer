'use client';

import '../../spectator/spectator.css';
import { buildSpectatorView, type SpectatorSnapshot, type SpectatorView } from '@runcheer/geo-core';
import { useEffect, useState } from 'react';
import { SiteNav } from '../../chrome';
import { CheerBox } from '../../spectator/cheer-box';
import { SpectatorDashboard } from '../../spectator/dashboard';
import { SignatureBox } from '../../spectator/signature-box';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const POLL_MS = 5000;
/** A race not started yet changes rarely: ask less often until it goes live. */
const POLL_SCHEDULED_MS = 15000;

type State =
  | { kind: 'loading' }
  /** The link does not work: wrong, revoked or expired. The spectator is never told which. */
  | { kind: 'invalid' }
  | { kind: 'offline' }
  | { kind: 'ready'; view: SpectatorView };

function Message({ title, body }: { title: string; body: string }) {
  return (
    <div className="sp-root">
      <SiteNav />
      <div className="sp-msg">
        <h1>{title}</h1>
        <p>{body}</p>
      </div>
    </div>
  );
}

/**
 * The page a share link opens. No sign-in: the token in the address is the permission.
 * It asks the server for a snapshot every few seconds while the session is live, and builds the view with geo-core.
 * Server side: GET /spectator/:token in apps/api (any failure of the link answers 404, shown as "invalid").
 */
export function SpectatorLive({ token }: { token: string }) {
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function load() {
      try {
        const res = await fetch(`${API_URL}/spectator/${encodeURIComponent(token)}`, { cache: 'no-store' });
        if (stopped) return;
        if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 410) return setState({ kind: 'invalid' });
        if (!res.ok) throw new Error(String(res.status));
        const snapshot = (await res.json()) as SpectatorSnapshot;
        if (stopped) return;
        setState({ kind: 'ready', view: buildSpectatorView(snapshot) });
        if (snapshot.status === 'LIVE') timer = setTimeout(load, POLL_MS);
        else if (snapshot.status === 'SCHEDULED') timer = setTimeout(load, POLL_SCHEDULED_MS);
      } catch {
        if (stopped) return;
        setState((cur) => (cur.kind === 'ready' ? cur : { kind: 'offline' }));
        timer = setTimeout(load, POLL_MS * 2);
      }
    }
    void load();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [token]);

  if (state.kind === 'loading') return <Message title="Đang tải" body="Đang mở buổi chạy…" />;
  if (state.kind === 'invalid') return <Message title="Không xem được" body="Liên kết không còn hiệu lực hoặc không hợp lệ." />;
  if (state.kind === 'offline') return <Message title="Chưa kết nối được" body="Không kết nối được máy chủ. Trang sẽ tự thử lại." />;
  return (
    <SpectatorDashboard
      view={state.view}
      cheer={
        <>
          <CheerBox token={token} view={state.view} />
          <SignatureBox token={token} runnerName={state.view.runnerName} />
        </>
      }
    />
  );
}
