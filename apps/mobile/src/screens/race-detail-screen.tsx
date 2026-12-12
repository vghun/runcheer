import { CHECKPOINT_TYPE_LABELS, type ElevationProfilePoint } from '@runcheer/geo-core';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import type { RaceDetail } from '../api';
import { Brand } from '../brand';
import { analyzeRaceRoute, raceDetail } from '../races';
import { Route3DView } from '../route-3d-view';
import { colors, fonts, s } from '../theme';

const km = (m: number) => `${(m / 1000).toFixed(2).replace('.', ',')}`;
const when = (ms: number) => new Date(ms).toLocaleString('vi-VN', { weekday: 'long', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });

function Figure({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={{ color: colors.nightMuted, fontFamily: fonts.bold, fontSize: 10, letterSpacing: 1.4 }}>{label}</Text>
      <Text style={{ color: colors.onInk, fontFamily: fonts.display, fontSize: 32, lineHeight: 38 }}>
        {value}
        <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.nightMuted }}> {unit}</Text>
      </Text>
    </View>
  );
}

/** Elevation profile as bars (smoothed, same numbers D+/D- come from). */
function Profile({ profile, total }: { profile: readonly ElevationProfilePoint[]; total: number }) {
  const BARS = 48;
  const bars = useMemo(() => {
    const out: number[] = [];
    let j = 0;
    for (let b = 0; b < BARS; b++) {
      const at = ((b + 0.5) / BARS) * total;
      while (j < profile.length - 1 && profile[j + 1]!.distanceMeters <= at) j++;
      out.push(profile[j]!.smoothedMeters);
    }
    return out;
  }, [profile, total]);
  const lo = Math.min(...bars);
  const hi = Math.max(...bars);
  const span = Math.max(hi - lo, 1);
  return (
    <View style={[s.card, { paddingBottom: 10 }]}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={[s.label, { marginTop: 0 }]}>Độ cao dọc tuyến</Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 11, color: colors.muted }}>{Math.round(lo)}–{Math.round(hi)} m</Text>
      </View>
      <View style={{ height: 90, flexDirection: 'row', alignItems: 'flex-end', gap: 2, marginTop: 6 }} accessibilityLabel={`Độ cao từ ${Math.round(lo)} đến ${Math.round(hi)} mét`}>
        {bars.map((v, i) => (
          <View key={i} style={{ flex: 1, height: 8 + ((v - lo) / span) * 82, backgroundColor: colors.text, borderTopLeftRadius: 2, borderTopRightRadius: 2 }} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
        <Text style={{ fontFamily: fonts.body, fontSize: 11, color: colors.muted }}>0 km</Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 11, color: colors.muted }}>{km(total)} km</Text>
      </View>
    </View>
  );
}

/** A race before race day: 3D route, figures from the GPX (ROUTE), elevation profile and checkpoints. */
export function RaceDetailScreen({ raceId, onBack }: { raceId: string; onBack: () => void }) {
  const [race, setRace] = useState<RaceDetail | null>();

  useEffect(() => {
    void raceDetail(raceId).then((r) => setRace(r ?? null));
  }, [raceId]);

  const route = useMemo(() => (race ? analyzeRaceRoute(race) : undefined), [race]);

  return (
    <ScrollView style={s.screen}>
      <Pressable onPress={onBack} hitSlop={8}>
        <Text style={[s.link, { marginBottom: 16 }]}>← Quay lại</Text>
      </Pressable>
      <Brand />
      {race === undefined ? <ActivityIndicator color={colors.accent} style={{ marginTop: 40 }} /> : null}
      {race === null ? <Text style={s.err}>Chưa có bản race này trên máy. Cần mạng một lần để tải về.</Text> : null}
      {race && route ? (
        <>
          <Text style={s.h1}>{race.name}</Text>
          <Text style={s.p}>Xuất phát {when(race.scheduledStartAt)}</Text>

          <Route3DView points={route.analyzed.points} checkpoints={race.checkpoints} />

          <View style={[s.card, s.band, { flexDirection: 'row' }]}>
            <Figure label="CỰ LY" value={km(route.stats.totalDistanceMeters)} unit="km" />
            {route.stats.elevation.status === 'AVAILABLE' ? (
              <>
                <Figure label="D+" value={String(Math.round(route.stats.elevation.gainMeters))} unit="m" />
                <Figure label="D-" value={String(Math.round(route.stats.elevation.lossMeters))} unit="m" />
              </>
            ) : null}
          </View>
          <Text style={[s.p, { fontSize: 12, marginTop: 6 }]}>
            Số liệu tính từ file GPX (ROUTE).
            {route.stats.elevation.status === 'UNRELIABLE' ? ' Độ cao trong file không đáng tin, không hiển thị D+/D-.' : ''}
            {route.stats.elevation.status === 'UNAVAILABLE' ? ' Không có dữ liệu độ cao.' : ''}
            {' '}Địa hình 3D chỉ để minh hoạ.
          </Text>

          {route.stats.elevation.status === 'AVAILABLE' ? <Profile profile={route.stats.elevation.profile} total={route.stats.totalDistanceMeters} /> : null}

          <Text style={[s.label, { marginTop: 24 }]}>Checkpoint ({race.checkpoints.length})</Text>
          {race.checkpoints.length === 0 ? <Text style={s.p}>Tuyến này chưa có checkpoint.</Text> : null}
          {race.checkpoints.map((c) => (
            <View key={c.id} style={{ flexDirection: 'row', alignItems: 'baseline', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <Text style={{ width: 70, fontFamily: fonts.display, fontSize: 20, color: colors.text }}>{km(c.distanceMeters)}</Text>
              <Text style={{ flex: 1, fontFamily: fonts.semi, fontSize: 15, color: colors.text }}>
                {c.name}
                <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.muted }}>  {CHECKPOINT_TYPE_LABELS[c.type]}</Text>
              </Text>
            </View>
          ))}
          <View style={{ height: 48 }} />
        </>
      ) : null}
    </ScrollView>
  );
}
