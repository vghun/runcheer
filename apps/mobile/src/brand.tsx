import { Text } from 'react-native';
import { colors, s } from './theme';

/** Small wordmark at the top of each screen, matching the web nav ("RunCheer //"). */
export function Brand() {
  return (
    <Text style={s.eyebrow} accessibilityRole="header">
      RunCheer <Text style={{ color: colors.accent }}>//</Text>
    </Text>
  );
}
