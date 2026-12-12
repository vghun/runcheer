import type { ElevationProfilePoint } from '@runcheer/geo-core';
import { useMemo, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { colors, fonts } from './theme';

const km = (m: number) => (m / 1000).toFixed(1).replace('.', ',');

/**
 * Elevation along the route as bars (the smoothed profile, the same numbers D+/D- come from). `compact` is the
 * version laid over the map.
 */
export function ElevationBars({ profile, total, compact, right }: { profile: readonly ElevationProfilePoint[]; total: number; compact?: boolean; right?: ReactNode }) {
  const BARS = compact ? 40 : 48;
  const height = compact ? 54 : 90;
  const bars = useMemo(() => {
    const out: number[] = [];
    let j = 0;
    for (let b = 0; b < BARS; b++) {
      const at = ((b + 0.5) / BARS) * total;
      while (j < profile.length - 1 && profile[j + 1]!.distanceMeters <= at) j++;
      out.push(profile[j]!.smoothedMeters);
    }
    return out;
  }, [profile, total, BARS]);
  const lo = Math.min(...bars);
  const hi = Math.max(...bars);
  const span = Math.max(hi - lo, 1);
  const small = { fontFamily: fonts.body, fontSize: 11, color: colors.muted };
  return (
    <View
      style={
        compact
          ? { padding: 8, paddingBottom: 6, borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: 'rgba(255,255,255,0.92)' }
          : { marginTop: 14, padding: 14, paddingBottom: 10, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }
      }
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 10, letterSpacing: 1.4, color: colors.text }}>ĐỘ CAO</Text>
        <Text style={[small, { flex: 1 }]}>{Math.round(lo)}–{Math.round(hi)} m · ROUTE</Text>
        {right}
      </View>
      <View style={{ height, flexDirection: 'row', alignItems: 'flex-end', gap: compact ? 1.5 : 2, marginTop: 6 }} accessibilityLabel={`Độ cao từ ${Math.round(lo)} đến ${Math.round(hi)} mét`}>
        {bars.map((v, i) => (
          <View key={i} style={{ flex: 1, height: 4 + ((v - lo) / span) * (height - 4), backgroundColor: colors.text, borderTopLeftRadius: 2, borderTopRightRadius: 2 }} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
        <Text style={small}>0 km</Text>
        <Text style={small}>{km(total)} km</Text>
      </View>
    </View>
  );
}
