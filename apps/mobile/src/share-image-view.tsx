import { File, Paths } from 'expo-file-system';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Share, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { WEB_URL } from './route-3d-view';
import type { RunResultData, RunView } from './run-view';
import { colors, fonts, s } from './theme';
import { BackButton, Button } from './ui';

/** Points sent to the page: the image is 1080 px wide, more only slows the WebView. */
const MAX_POINTS = 2000;

type LatLon = { lat: number; lon: number };

function thin<T>(points: readonly T[], max: number): T[] {
  if (points.length <= max) return [...points];
  const step = (points.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => points[Math.round(i * step)]!);
}

/** Same input as the web's result page (apps/web/app/runner/share-image.tsx `shareInputOf`): the figures geo-core worked out. */
export function shareInputOf(result: RunResultData, view: RunView, title: string) {
  const fileRoute = view.file && result.route && result.route.points.length >= 2 ? result.route.points : undefined;
  const all: readonly LatLon[] = fileRoute ?? view.map?.done ?? [];
  if (all.length < 2 && view.distanceMeters <= 0) return undefined;
  const distances = fileRoute && result.import?.routeDistances.length === fileRoute.length ? result.import.routeDistances : undefined;
  // Thin points and their distances together, so km ticks stay on the watch's distance.
  const idx = thin(all.map((_, i) => i), MAX_POINTS);
  return {
    title,
    startedAt: result.session.startedAt,
    distanceMeters: view.distanceMeters,
    ...(view.durationSeconds !== undefined ? { durationSeconds: view.durationSeconds } : {}),
    ...(view.averagePaceSecondsPerKm !== undefined ? { averagePaceSecondsPerKm: view.averagePaceSecondsPerKm } : {}),
    source: view.file ? (view.sourceLabel ?? 'Từ file') : 'ESTIMATED · đo dọc tuyến từ app',
    route: idx.map((i) => ({ lat: all[i]!.lat, lon: all[i]!.lon })),
    ...(distances ? { routeDistances: idx.map((i) => distances[i]!) } : {}),
  };
}

export type ShareInput = NonNullable<ReturnType<typeof shareInputOf>>;

/** A PNG the web page drew (base64): written to the phone's cache, then the share sheet (save to Photos, send). */
export async function sharePngFile(name: string, base64: string): Promise<void> {
  try {
    const file = new File(Paths.cache, name.replace(/[^A-Za-z0-9._-]/g, '') || 'runcheer.png');
    if (file.exists) file.delete();
    file.create();
    file.write(base64, { encoding: 'base64' });
    await Share.share({ url: file.uri });
  } catch (e) {
    Alert.alert('Không chia sẻ được ảnh', e instanceof Error ? e.message : 'Thử lại sau.');
  }
}

/**
 * "Ảnh chia sẻ": the web page /embed/share-image draws the transparent PNG in a WebView (same drawing as the
 * web), gets the run's figures on the phone, and posts the PNG back. Nothing goes to a server; needs a network
 * to load the page.
 */
export function ShareImageModal({ input, open, onClose }: { input: ShareInput; open: boolean; onClose: () => void }) {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const inject = useMemo(() => `window.__RUNCHEER_SHARE__ = ${JSON.stringify(input)}; true;`, [input]);

  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={{ paddingTop: 56, paddingHorizontal: 18, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <BackButton onPress={onClose} />
          <Text style={{ flex: 1, fontFamily: fonts.displayBold, fontSize: 24, lineHeight: 30, color: colors.ink }} accessibilityRole="header">Ảnh chia sẻ</Text>
        </View>
        {state === 'error' ? (
          <View style={{ padding: 18, gap: 12 }}>
            <Text style={s.p}>Không mở được trang tạo ảnh. Ảnh được vẽ trên trang web RunCheer nên cần mạng; kiểm tra kết nối rồi thử lại.</Text>
            <Button title="Thử lại" onPress={() => { setState('loading'); setAttempt((n) => n + 1); }} />
          </View>
        ) : (
          <View style={{ flex: 1 }}>
            <WebView
              key={attempt}
              source={{ uri: `${WEB_URL}/embed/share-image` }}
              injectedJavaScriptBeforeContentLoaded={inject}
              style={{ flex: 1, backgroundColor: colors.bg }}
              onMessage={(e) => {
                try {
                  const msg = JSON.parse(e.nativeEvent.data) as { type?: string; name?: string; base64?: string };
                  if (msg.type === 'ready') setState('ready');
                  if (msg.type === 'png' && msg.base64) void sharePngFile(msg.name ?? 'runcheer.png', msg.base64);
                } catch {
                  /* not ours */
                }
              }}
              onError={() => setState('error')}
              onHttpError={() => setState('error')}
            />
            {state === 'loading' ? (
              <View pointerEvents="none" style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                <ActivityIndicator color={colors.ink} />
                <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.mut }}>Đang mở trang tạo ảnh…</Text>
              </View>
            ) : null}
          </View>
        )}
      </View>
    </Modal>
  );
}
