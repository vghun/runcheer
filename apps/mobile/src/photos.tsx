import { Image, Linking, Pressable, Text, View, type ImageSourcePropType } from 'react-native';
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

type Photo = (typeof PHOTOS)[keyof typeof PHOTOS];

/** Full-width photo with an optional pill caption and the credit in the corner. */
export function PhotoBanner({ photo, caption, height = 200 }: { photo: Photo; caption?: string; height?: number }) {
  return (
    <View style={{ height, borderRadius: 8, overflow: 'hidden', backgroundColor: colors.night, marginBottom: 18 }}>
      <Image source={photo.source} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityIgnoresInvertColors />
      {caption ? (
        <Text style={{ position: 'absolute', left: 12, top: 12, backgroundColor: colors.text, color: colors.onInk, fontFamily: fonts.bold, fontSize: 10, letterSpacing: 1.6, textTransform: 'uppercase', paddingHorizontal: 11, paddingVertical: 5, borderRadius: 999, overflow: 'hidden' }}>
          {caption}
        </Text>
      ) : null}
      <Pressable onPress={() => void Linking.openURL(photo.page)} hitSlop={8} style={{ position: 'absolute', right: 8, bottom: 8, backgroundColor: 'rgba(13,13,13,0.55)', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
        <Text style={{ color: '#f4f4f2', fontFamily: fonts.body, fontSize: 10 }}>Ảnh: {photo.by} / Unsplash</Text>
      </Pressable>
    </View>
  );
}
