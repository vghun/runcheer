import type { ElevationProfilePoint } from '@runcheer/geo-core';
import { useMemo, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { colors, fonts } from './theme';

const km = (m: number) => (m / 1000).toFixed(1).replace('.', ',');

/** Bars of the smoothed profile (the same numbers D+/D- come from), drawn as a lime area with an ink edge. */
export function ProfileBars({ profile, total, height, bars: count = 48 }: { profile: readonly ElevationProfilePoint[]; total: number; height: number; bars?: number }) {
  const bars = useMemo(() => {
    const out: number[] = [];
    let j = 0;
    for (let b = 0; b < count; b++) {
      const at = ((b + 0.5) / count) * total;
      while (j < profile.length - 1 && profile[j + 1]!.distanceMeters <= at) j++;
      out.push(profile[j]!.smoothedMeters);
    }
    return out;
  }, [profile, total, count]);
  const lo = Math.min(...bars);
  const hi = Math.max(...bars);
  const span = Math.max(hi - lo, 1);
  return (
    <View style={{ height, flexDirection: 'row', alignItems: 'flex-end' }} accessibilityLabel={`Độ cao từ ${Math.round(lo)} đến ${Math.round(hi)} mét`}>
      {bars.map((v, i) => (
        <View key={i} style={{ flex: 1, height: 3 + ((v - lo) / span) * (height - 3), backgroundColor: 'rgba(205,242,63,0.6)', borderTopWidth: 1.5, borderTopColor: colors.ink }} />
      ))}
    </View>
  );
}

/**
 * Elevation along the route. `compact` is the glass panel laid over the map (with a hide button passed as `right`);
 * otherwise a white card.
 */
export function ElevationBars({ profile, total, compact, right }: { profile: readonly ElevationProfilePoint[]; total: number; compact?: boolean; right?: ReactNode }) {
  const values = profile.map((p) => p.smoothedMeters);
  const lo = Math.round(Math.min(...values));
  const hi = Math.round(Math.max(...values));
  const small = { fontFamily: fonts.body, fontSize: 10.5, color: colors.mut };
  return (
    <View
      style={
        compact
          ? { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8, borderRadius: 20, backgroundColor: 'rgba(242,241,236,0.9)', shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 8 } }
          : { marginTop: 14, padding: 14, paddingBottom: 10, borderRadius: 22, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.sf }
      }
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 11.5, color: colors.mut }}>Độ cao · {lo}–{hi} m · ROUTE</Text>
        {right}
      </View>
      <ProfileBars profile={profile} total={total} height={compact ? 52 : 80} bars={compact ? 40 : 48} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 3 }}>
        <Text style={small}>0 km</Text>
        <Text style={small}>{km(total)} km</Text>
      </View>
    </View>
  );
}
