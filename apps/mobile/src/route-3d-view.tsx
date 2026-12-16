import type { KmMark } from '@runcheer/geo-core';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { colors, s } from './theme';

/** The web app that serves the 3D map page (apps/web/app/embed/route-3d). Dot access so Expo inlines it. */
export const WEB_URL = process.env.EXPO_PUBLIC_WEB_URL ?? 'https://runcheer.vercel.app';

/** More points than this only slow the WebView down; the line looks the same. */
const MAX_POINTS = 2500;

type LatLon = { lat: number; lon: number };

function thin<T>(points: readonly T[], max: number): T[] {
  if (points.length <= max) return [...points];
  const step = (points.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => points[Math.round(i * step)]!);
}

/**
 * 3D route map (MapLibre GL JS with terrain) inside a WebView. The route is handed to the page on the phone
 * before it loads; nothing about it is sent to a server. Needs a network for the map and terrain tiles.
 */
export function Route3DView({
  points,
  checkpoints,
  height = 440,
  overlay,
  bottomInset = 0,
  topInset = 0,
  flush = false,
  run,
  plannedRoute,
}: {
  points: readonly LatLon[];
  checkpoints: ReadonlyArray<LatLon & { name: string; type?: string }>;
  height?: number;
  /** Laid over the bottom of the map (the elevation profile), clear of the map's attribution. */
  overlay?: ReactNode;
  /** Pixels covered by the overlay, so the page frames the route above it. */
  bottomInset?: number;
  /** Pixels at the top covered by the screen's own buttons and the status bar: the map's buttons go below them. */
  topInset?: number;
  /** Edge to edge at the top of a screen: no rounded frame. */
  flush?: boolean;
  /** A finished run (history): covered part of the route and km marks (geo-core `runMap`, ESTIMATED). */
  run?: { done: readonly LatLon[]; marks: readonly KmMark[]; skipped?: ReadonlyArray<{ line: readonly LatLon[]; label: string }> };
  /** A race's planned route, drawn grey under the path run (a run imported from a watch file). */
  plannedRoute?: readonly LatLon[];
}) {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const inject = useMemo(() => {
    const route = { bottomInset, topInset, points: thin(points, MAX_POINTS).map((p) => ({ lat: p.lat, lon: p.lon })), checkpoints: checkpoints.map((c) => ({ name: c.name, lat: c.lat, lon: c.lon, ...(c.type ? { type: c.type } : {}) })),
      ...(run
        ? {
            run: {
              done: thin(run.done, MAX_POINTS).map((p) => ({ lat: p.lat, lon: p.lon })),
              marks: run.marks,
              skipped: (run.skipped ?? []).map((x) => ({ line: thin(x.line, 300).map((p) => ({ lat: p.lat, lon: p.lon })), label: x.label })),
            },
          }
        : {}),
      ...(plannedRoute && plannedRoute.length >= 2 ? { plannedRoute: thin(plannedRoute, MAX_POINTS).map((p) => ({ lat: p.lat, lon: p.lon })) } : {}),
    };
    return `window.__RUNCHEER_ROUTE__ = ${JSON.stringify(route)}; true;`;
  }, [points, checkpoints, bottomInset, topInset, run, plannedRoute]);

  // A new route (GPX changed) needs the page loaded again: the route is injected before the page loads.
  const routeKey = points.length < 2 ? '' : `${points.length}:${points[0]!.lat},${points[0]!.lon}:${points[points.length - 1]!.lat}`;
  useEffect(() => setState('loading'), [routeKey]);

  return (
    <View style={flush ? { height, overflow: 'hidden', backgroundColor: colors.sf2 } : { height, borderRadius: 28, overflow: 'hidden', backgroundColor: colors.sf2, borderWidth: 1, borderColor: colors.line, marginTop: 14 }}>
      <WebView
        key={`${attempt}:${routeKey}`}
        source={{ uri: `${WEB_URL}/embed/route-3d` }}
        injectedJavaScriptBeforeContentLoaded={inject}
        onMessage={(e) => {
          try {
            const msg = JSON.parse(e.nativeEvent.data) as { type?: string };
            if (msg.type === 'ready') setState('ready');
            if (msg.type === 'error') setState((cur) => (cur === 'ready' ? cur : 'error'));
          } catch {
            /* ignore */
          }
        }}
        onError={() => setState('error')}
        onHttpError={() => setState('error')}
        originWhitelist={['https://*', 'http://*']}
        setSupportMultipleWindows={false}
        bounces={false}
        scrollEnabled={false}
        style={{ backgroundColor: colors.bg }}
      />
      {state === 'ready' && overlay ? <View style={{ position: 'absolute', left: 12, right: 12, bottom: 34 }}>{overlay}</View> : null}
      {state !== 'ready' ? (
        <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.sf2, padding: 24 }}>
          {state === 'loading' ? (
            <>
              <ActivityIndicator color={colors.ink} />
              <Text style={[s.p, { marginTop: 10, textAlign: 'center' }]}>Đang dựng bản đồ 3D…</Text>
            </>
          ) : (
            <>
              <Text style={[s.p, { textAlign: 'center' }]}>Không tải được bản đồ 3D. Bản đồ cần mạng; số liệu tuyến bên dưới vẫn xem được.</Text>
              <Pressable
                onPress={() => {
                  setState('loading');
                  setAttempt((n) => n + 1);
                }}
                style={{ marginTop: 12 }}
                hitSlop={8}
              >
                <Text style={s.link}>Thử lại</Text>
              </Pressable>
            </>
          )}
        </View>
      ) : null}
    </View>
  );
}
