'use client';

import type { KmMark, LatLon } from '@runcheer/geo-core';
import { useEffect, useState } from 'react';
import { RouteMap3D, type Checkpoint3D } from '../../route-map-3d';

/** What the app sends. Elevation figures are not drawn here: D+/D- stay in the app, from the GPX (ROUTE). */
export interface Route3DInput {
  points: LatLon[];
  checkpoints?: Checkpoint3D[];
  /** Pixels at the bottom covered by the app's own elevation panel: the route is framed above them. */
  bottomInset?: number;
  /** Pixels at the top covered by the app's back button and the status bar: the map's buttons sit below. */
  topInset?: number;
  /** A race's planned route, grey under the path run (a run imported from a watch file). */
  plannedRoute?: LatLon[];
  /** A finished run (history): covered part and km marks, worked out in the app by geo-core `runMap`. */
  run?: { done: LatLon[]; marks: KmMark[]; skipped?: Array<{ line: LatLon[]; label: string }> };
}

declare global {
  interface Window {
    __RUNCHEER_ROUTE__?: Route3DInput;
    ReactNativeWebView?: { postMessage: (data: string) => void };
  }
}

const tell = (msg: Record<string, unknown>) => window.ReactNativeWebView?.postMessage(JSON.stringify(msg));

/** Full-screen 3D map for the app's WebView. The route arrives on the phone (injected or posted), never from a server. */
export function Route3D() {
  const [input, setInput] = useState<Route3DInput | undefined>();

  useEffect(() => {
    if (window.__RUNCHEER_ROUTE__) setInput(window.__RUNCHEER_ROUTE__);
    const onMessage = (e: MessageEvent) => {
      try {
        const data = typeof e.data === 'string' ? (JSON.parse(e.data) as { route?: Route3DInput }) : (e.data as { route?: Route3DInput });
        if (data?.route?.points?.length) setInput(data.route);
      } catch {
        /* not ours */
      }
    };
    window.addEventListener('message', onMessage);
    document.addEventListener('message', onMessage as EventListener); // Android WebView
    return () => {
      window.removeEventListener('message', onMessage);
      document.removeEventListener('message', onMessage as EventListener);
    };
  }, []);

  if (!input) return <div className="r3-root full"><div className="r3-status">Đang chờ tuyến…</div></div>;
  const run = input.run && Array.isArray(input.run.done) && Array.isArray(input.run.marks) ? input.run : undefined;
  const planned = Array.isArray(input.plannedRoute) && input.plannedRoute.length >= 2 ? input.plannedRoute : undefined;
  return <RouteMap3D points={input.points} checkpoints={input.checkpoints ?? []} {...(run ? { run } : {})} {...(planned ? { plannedRoute: planned } : {})} fullScreen bottomInset={typeof input.bottomInset === 'number' ? Math.max(0, Math.min(400, input.bottomInset)) : 0} topInset={typeof input.topInset === 'number' ? Math.max(0, Math.min(300, input.topInset)) : 0} onReady={() => tell({ type: 'ready' })} onError={(message) => tell({ type: 'error', message })} />;
}
