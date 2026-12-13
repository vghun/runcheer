import { Text, View } from 'react-native';
import { colors, fonts } from './theme';

/** The small progress bar after the wordmark: a track, the part already run in the accent, the runner's dot. */
export function BrandMark({ onDark = false }: { onDark?: boolean }) {
  return (
    <View style={{ width: 24, height: 3, borderRadius: 3, backgroundColor: onDark ? 'rgba(255,255,255,0.3)' : colors.line }}>
      <View style={{ position: 'absolute', left: 0, top: 0, width: 14, height: 3, borderRadius: 3, backgroundColor: colors.ac }} />
      <View style={{ position: 'absolute', left: 11, top: -3, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.ac }} />
    </View>
  );
}

/** Wordmark at the top of a screen, same as the web nav. */
export function Brand({ onDark = false }: { onDark?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 }} accessibilityRole="header" accessibilityLabel="RunCheer">
      <Text style={{ color: onDark ? '#ffffff' : colors.ink, fontFamily: fonts.displayBold, fontSize: 20, letterSpacing: -0.8 }}>RunCheer</Text>
      <BrandMark onDark={onDark} />
    </View>
  );
}
