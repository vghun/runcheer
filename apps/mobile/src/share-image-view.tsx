import { File, Paths } from 'expo-file-system';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, Share, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { WEB_URL } from './route-3d-view';
import type { RunResultData, RunView } from './run-view';
import { colors, fonts, s } from './theme';
import { BackButton, Button, Icon } from './ui';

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

type ShareStyle = 'white' | 'black' | 'lime';

const STYLES: ReadonlyArray<{ key: ShareStyle; label: string; dot: string }> = [
  { key: 'white', label: 'Trắng', dot: '#ffffff' },
  { key: 'black', label: 'Đen', dot: colors.blk },
  { key: 'lime', label: 'Xanh chanh', dot: colors.ac },
];

/**
 * "Ảnh chia sẻ": the web page /embed/share-image?ui=app draws the transparent PNG in a WebView (same drawing as
 * the web) from the run's figures on the phone; the colour, trim and share buttons are the app's, sent to the page
 * as `{shareStyle}` and `{make: 'png'}`, and the page posts the PNG back. Nothing goes to a server; needs a network
 * to load the page.
 */
export function ShareImageModal({ input, open, onClose }: { input: ShareInput; open: boolean; onClose: () => void }) {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [style, setStyle] = useState<ShareStyle>('white');
  const [trim, setTrim] = useState(true);
  const [trimmed, setTrimmed] = useState(true);
  const [busy, setBusy] = useState(false);
  const web = useRef<ComponentRef<typeof WebView>>(null);
  // The first choice goes in with the page; later ones by postMessage.
  const inject = useMemo(
    () => `window.__RUNCHEER_SHARE__ = ${JSON.stringify(input)}; window.__RUNCHEER_SHARE_STYLE__ = ${JSON.stringify({ style: 'white', trim: true })}; true;`,
    [input],
  );
  const post = (msg: Record<string, unknown>) => web.current?.postMessage(JSON.stringify(msg));

  useEffect(() => {
    if (state === 'ready') post({ shareStyle: { style, trim } });
  }, [state, style, trim]);

  // An older web page does not answer `{make}`: stop waiting after a while.
  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(() => {
      setBusy(false);
      Alert.alert('Không tạo được ảnh', 'Trang tạo ảnh không trả lời. Thử lại sau.');
    }, 20_000);
    return () => clearTimeout(t);
  }, [busy]);

  const share = () => {
    setBusy(true);
    post({ make: 'png' });
  };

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
          <>
            <View style={{ flex: 1 }}>
              <WebView
                key={attempt}
                ref={web}
                source={{ uri: `${WEB_URL}/embed/share-image?ui=app` }}
                injectedJavaScriptBeforeContentLoaded={inject}
                style={{ flex: 1, backgroundColor: colors.bg }}
                scrollEnabled={false}
                onMessage={(e) => {
                  try {
                    const msg = JSON.parse(e.nativeEvent.data) as { type?: string; name?: string; base64?: string; trimmed?: boolean; message?: string };
                    if (msg.type === 'ready') setState('ready');
                    if (msg.type === 'trimmed' && typeof msg.trimmed === 'boolean') setTrimmed(msg.trimmed);
                    if (msg.type === 'png' && msg.base64) {
                      setBusy(false);
                      void sharePngFile(msg.name ?? 'runcheer.png', msg.base64);
                    }
                    if (msg.type === 'error') {
                      setBusy(false);
                      Alert.alert('Không tạo được ảnh', msg.message ?? 'Thử lại sau.');
                    }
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
            <View style={{ paddingHorizontal: 18, paddingTop: 10, paddingBottom: 34, gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {STYLES.map((o) => {
                  const on = o.key === style;
                  return (
                    <Pressable
                      key={o.key}
                      onPress={() => setStyle(o.key)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={`Màu ${o.label}`}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 7, height: 40, paddingHorizontal: 12, borderRadius: 20, backgroundColor: on ? colors.ink : colors.sf, borderWidth: 1, borderColor: on ? colors.ink : colors.line }}
                    >
                      <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: o.dot, borderWidth: 1, borderColor: 'rgba(0,0,0,0.2)' }} />
                      <Text style={{ fontFamily: fonts.semi, fontSize: 13, color: on ? colors.sf : colors.ink }}>{o.label}</Text>
                    </Pressable>
                  );
                })}
                <View style={{ flex: 1 }} />
                <Pressable
                  onPress={() => setTrim((v) => !v)}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: trim }}
                  accessibilityLabel="Cắt 300 m hai đầu đường chạy"
                  hitSlop={4}
                  style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: trim ? colors.ink : colors.sf, borderWidth: 1, borderColor: trim ? colors.ink : colors.line }}
                >
                  <Icon name="scissors" size={19} color={trim ? colors.ac : colors.ink} />
                </Pressable>
              </View>
              <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18, color: colors.mut }}>
                {trim
                  ? trimmed
                    ? 'Đã cắt 300 m hai đầu đường chạy để không lộ chỗ ở. Ảnh nền trong suốt, dán lên ảnh chụp của bạn.'
                    : 'Đường chạy ngắn hơn 600 m nên vẫn vẽ đủ. Ảnh nền trong suốt, dán lên ảnh chụp của bạn.'
                  : 'Vẽ đủ đường chạy, kể cả hai đầu. Ảnh nền trong suốt, dán lên ảnh chụp của bạn.'}
              </Text>
              <Button title="Chia sẻ" icon="share-2" onPress={share} busy={busy} disabled={state !== 'ready'} />
            </View>
          </>
        )}
      </View>
    </Modal>
  );
}
