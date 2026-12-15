import type { ReactNode } from 'react';
import { Image, Linking, Pressable, Text, View, type ImageSourcePropType, type StyleProp, type ViewStyle } from 'react-native';
import { colors, fonts } from './theme';

/**
 * Real photos from Unsplash (Unsplash License: free to use, no attribution required; credited anyway).
 * Bundled with the app (works offline). Same photos as apps/web/public/photos; licenses checked 12/12/2026.
 */
export const PHOTOS = {
  cityRunner: { source: require('../assets/photos/city-runner.jpg') as ImageSourcePropType, by: 'Mathias Reding', page: 'https://unsplash.com/photos/MiRyAuFhepg' },
  mountainRunner: { source: require('../assets/photos/mountain-runner.jpg') as ImageSourcePropType, by: 'Alessio Soggetti', page: 'https://unsplash.com/photos/GYr9A2CPMhY' },
  trailSunset: { source: require('../assets/photos/trail-sunset.jpg') as ImageSourcePropType, by: 'Venti Views', page: 'https://unsplash.com/photos/I1EWTM5mFEM' },
  roadSilhouettes: { source: require('../assets/photos/road-silhouettes.jpg') as ImageSourcePropType, by: 'Fitsum Admasu', page: 'https://unsplash.com/photos/oGv9xIl7DkY' },
  shoesShadow: { source: require('../assets/photos/shoes-shadow.jpg') as ImageSourcePropType, by: 'Mathias Reding', page: 'https://unsplash.com/photos/G96xGokbTUM' },
};

export type Photo = (typeof PHOTOS)[keyof typeof PHOTOS];

/**
 * Darkens the top of a photo (for the buttons and the clock) and fades its bottom into the page, drawn as thin
 * bands: no gradient library is needed. `fadeFrom` is where the fade to the page starts (0–1); `ease` < 1 makes it
 * thicken sooner (a power curve); more `bands` hide the steps on a tall fade.
 */
export function PhotoShade({ height, top = 0.45, fadeFrom = 0.55, to = colors.bg, maxFade = 1, bands = 24, ease = 1 }: { height: number; top?: number; fadeFrom?: number; to?: string; maxFade?: number; bands?: number; ease?: number }) {
  return (
    <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} pointerEvents="none">
      {Array.from({ length: bands }, (_, i) => {
        const t = (i + 0.5) / bands;
        const dark = t < 0.3 ? top * (1 - t / 0.3) : 0;
        const fade = t > fadeFrom ? Math.pow((t - fadeFrom) / (1 - fadeFrom), ease) : 0;
        return (
          <View key={i} style={{ height: height / bands }}>
            {dark > 0 ? <View style={{ flex: 1, backgroundColor: `rgba(0,0,0,${dark.toFixed(3)})` }} /> : null}
            {fade > 0 ? <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: to, opacity: Math.min(1, fade) * maxFade }} /> : null}
          </View>
        );
      })}
    </View>
  );
}

/** "Ảnh: … / Unsplash", opens the photo's page. */
export function PhotoCredit({ photo, style }: { photo: Photo; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable onPress={() => void Linking.openURL(photo.page)} hitSlop={8} style={[{ position: 'absolute', backgroundColor: 'rgba(0,0,0,0.35)', borderRadius: 20, paddingHorizontal: 8, paddingVertical: 3 }, style]}>
      <Text style={{ color: 'rgba(255,255,255,0.85)', fontFamily: fonts.body, fontSize: 10 }}>Ảnh: {photo.by} / Unsplash</Text>
    </Pressable>
  );
}

/** Full-bleed photo at the top of a screen, fading into the page. */
export function PhotoHeader({ photo, height, children }: { photo: Photo; height: number; children?: ReactNode }) {
  return (
    <View style={{ height, overflow: 'hidden', backgroundColor: '#111' }}>
      <Image source={photo.source} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityIgnoresInvertColors />
      <PhotoShade height={height} />
      {children}
    </View>
  );
}
