import { shareRouteLayout } from '@runcheer/geo-core';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, Pressable, Text, View, type ImageSourcePropType } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { distanceLabel } from './race-kind';
import { fileSourceShort, prBadgeLive, runCardWhen } from './run-card-text';
import { thumbName, thumbPoints } from './route-map-key';
import { useMapThumb } from './route-map-thumbs';
import { runLineOf } from './route-thumb';
import { clock, km, pace, type RunResultData, type RunView } from './run-view';
import { colors, fonts } from './theme';
import { Card, SourceTag } from './ui';

export type CardRow = { result: RunResultData; view: RunView };

/** Who ran it, for the card's first line: the Runner in History, the friend in the feed. */
export interface CardWho {
  name: string;
  avatar: ReactNode;
  /** The friend's profile, from the feed. */
  onPress?: () => void;
}

/** Points drawn on the card's map at most (resampled along the line by geo-core). */
const MAP_POINTS = 240;
const MAP_H = 150;

/** A round avatar: the photo when there is one, the initial otherwise (and while it loads). */
export function InitialAvatar({ name, source, size = 36 }: { name: string; source?: ImageSourcePropType | undefined; size?: number }) {
  const [failed, setFailed] = useState(false);
  const initial = (name.trim()[0] ?? '?').toUpperCase();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      <Text style={{ fontFamily: fonts.semi, fontSize: size * 0.42, color: colors.bg }}>{initial}</Text>
      {source && !failed ? <Image source={source} style={{ position: 'absolute', width: size, height: size }} resizeMode="cover" accessibilityIgnoresInvertColors onError={() => setFailed(true)} /> : null}
    </View>
  );
}

/**
 * The PR badge: black disc, gold rim and "PR", a lime dot with the count when the run set more than one record.
 * For a record of the last 7 days a light sweeps across it (~3.4 s) and a faint ring spreads out (~2.6 s); older
 * ones stand still, and nothing moves when the phone asks for reduced motion.
 */
export function PrBadge({ count, live }: { count: number; live: boolean }) {
  const [still, setStill] = useState(true);
  const shine = useRef(new Animated.Value(0)).current;
  const ring = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let on = true;
    if (!live) return;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => on && setStill(reduce));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (reduce) => setStill(reduce));
    return () => {
      on = false;
      sub.remove();
    };
  }, [live]);

  useEffect(() => {
    if (!live || still) return;
    const sweep = Animated.loop(
      Animated.sequence([
        Animated.delay(1500),
        Animated.timing(shine, { toValue: 1, duration: 1900, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(shine, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    const spread = Animated.loop(
      Animated.sequence([
        Animated.timing(ring, { toValue: 1, duration: 1800, easing: Easing.out(Easing.ease), useNativeDriver: true }),
        Animated.delay(800),
        Animated.timing(ring, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    sweep.start();
    spread.start();
    return () => {
      sweep.stop();
      spread.stop();
      shine.setValue(0);
      ring.setValue(0);
    };
  }, [live, still, shine, ring]);

  const moving = live && !still;
  return (
    <View style={{ width: 46, height: 46 }} accessibilityLabel={count > 1 ? `${count} kỷ lục cá nhân mới` : 'Kỷ lục cá nhân mới'}>
      {moving ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 23,
            borderWidth: 2,
            borderColor: colors.gold,
            opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }),
            transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.5] }) }],
          }}
        />
      ) : null}
      <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: colors.blk, borderWidth: 2, borderColor: colors.gold, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        {moving ? (
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: -12,
              width: 16,
              height: 70,
              backgroundColor: 'rgba(255,255,255,0.5)',
              transform: [{ translateX: shine.interpolate({ inputRange: [0, 1], outputRange: [-40, 40] }) }, { skewX: '-22deg' }],
            }}
          />
        ) : null}
        <Text style={{ fontFamily: fonts.numBold, fontSize: 13, letterSpacing: 0.5, color: colors.gold }}>PR</Text>
      </View>
      {count > 1 ? (
        <View style={{ position: 'absolute', right: -5, top: -5, width: 19, height: 19, borderRadius: 10, backgroundColor: colors.ac, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: colors.acInk }}>{count}</Text>
        </View>
      ) : null}
    </View>
  );
}

const pathOf = (pts: ReadonlyArray<readonly [number, number]>) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('');

/**
 * The run's line on the card: one black line with a white edge, a white ring where it started and a lime dot where it
 * ended, on a light OpenFreeMap map saved as a picture once per run (`route-map-thumbs.tsx`). Until the picture
 * exists, or offline the first time, the same line on plain paper (`sf2`).
 */
function RunMap({ row }: { row: CardRow }) {
  const { result, view } = row;
  const [width, setWidth] = useState(0);
  const line = useMemo(() => runLineOf(result, view), [result, view]);
  const layout = useMemo(
    () =>
      width > 0 && line.points.length >= 2
        ? shareRouteLayout(line.points, { trim: false, ...(line.distances ? { distances: line.distances } : {}) }, {
            width,
            height: MAP_H,
            routeBox: { x: 22, y: 18, w: width - 44, h: MAP_H - 36 },
            sideOffsetPx: 0,
            tickPx: 0,
            maxPoints: MAP_POINTS,
          })
        : undefined,
    [width, line],
  );
  const d = layout && layout.path.length >= 2 ? pathOf(layout.path) : undefined;
  const job = useMemo(() => {
    if (width <= 0 || line.points.length < 2) return undefined;
    const points = thumbPoints(line.points);
    return { name: thumbName(result.session.id, points, width, MAP_H), points, width, height: MAP_H };
  }, [width, line, result.session.id]);
  const picture = useMapThumb(job);
  return (
    <View onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))} style={{ height: MAP_H, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.sf2 }}>
      {picture ? (
        <>
          <Image source={{ uri: picture }} style={{ width: '100%', height: MAP_H }} resizeMode="cover" accessibilityLabel="Bản đồ đường chạy" accessibilityIgnoresInvertColors />
          <Text style={{ position: 'absolute', left: 8, bottom: 5, fontFamily: fonts.body, fontSize: 8.5, color: '#6a6964' }}>© OpenMapTiles © OpenStreetMap · OpenFreeMap</Text>
        </>
      ) : d && layout ? (
        <Svg width={width} height={MAP_H} accessibilityLabel="Đường chạy">
          <Path d={d} stroke="#ffffff" strokeWidth={7.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <Path d={d} stroke={colors.ink} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <Circle cx={layout.start[0]} cy={layout.start[1]} r={5.5} fill="#ffffff" stroke={colors.ink} strokeWidth={2.5} />
          <Circle cx={layout.finish[0]} cy={layout.finish[1]} r={6.5} fill={colors.ac} stroke={colors.ink} strokeWidth={2.5} />
        </Svg>
      ) : width > 0 && line.points.length < 2 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.mut }}>Không có đường chạy để vẽ</Text>
        </View>
      ) : null}
      <View style={{ position: 'absolute', top: 8, right: 8, backgroundColor: 'rgba(255,255,255,0.9)', borderRadius: 7 }}>
        {view.gps ? <SourceTag label="GPS" /> : view.file ? <SourceTag label="FILE" text={fileSourceShort(view.sourceLabel)} /> : <SourceTag label="ESTIMATED" />}
      </View>
    </View>
  );
}

function Pill({ text, dark }: { text: string; dark?: boolean }) {
  return (
    <View style={{ height: 24, paddingHorizontal: 10, borderRadius: 12, justifyContent: 'center', backgroundColor: dark ? colors.ink : colors.sf2 }}>
      <Text style={{ fontFamily: fonts.semi, fontSize: 12, color: dark ? colors.bg : colors.ink }}>{text}</Text>
    </View>
  );
}

function Stat({ value, unit, label, first }: { value: string; unit?: string; label: string; first?: boolean }) {
  return (
    <View style={{ flex: 1, paddingTop: 10, paddingBottom: 9, ...(first ? {} : { paddingLeft: 14, borderLeftWidth: 1, borderLeftColor: colors.line }) }}>
      <Text style={{ fontFamily: fonts.num, fontSize: 24, lineHeight: 27, letterSpacing: -0.6, color: colors.ink }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {value}
        {unit && value !== '—' ? <Text style={{ fontFamily: fonts.medium, fontSize: 12, letterSpacing: 0, color: colors.mut }}> {unit}</Text> : null}
      </Text>
      <Text style={{ fontFamily: fonts.semi, fontSize: 9.5, letterSpacing: 1.3, color: colors.mut, marginTop: 3 }}>{label}</Text>
    </View>
  );
}

/**
 * One run as a card (option B "kiểu Strava", owner's decision 16/12/2026), the same in History and the friends' feed:
 * who and when (with the PR badge in History only), the race name, kind · registered distance · BIB, distance · pace ·
 * time from geo-core (`analyzeRun`), and the line on a light map with its source label.
 */
export function RunCard({ row, who, onPress, prCount = 0 }: { row: CardRow; who: CardWho; onPress: () => void; prCount?: number }) {
  const { result, view } = row;
  const race = result.race;
  const title = result.session.raceName ?? result.routeName ?? 'Buổi chạy';
  const chips: Array<{ text: string; dark?: boolean }> = [];
  if (race?.kind === 'EVENT') {
    chips.push({ text: 'Giải chạy', dark: true });
    const reg = distanceLabel(race);
    if (reg) chips.push({ text: reg });
    if (race.bib) chips.push({ text: `BIB ${race.bib}` });
  } else if (race?.kind === 'TRAINING') chips.push({ text: 'Tập' });

  const whoLine = (
    <>
      {who.avatar}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: colors.ink }} numberOfLines={1}>{who.name}</Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.mut }} numberOfLines={1}>{runCardWhen(result.session.startedAt)}</Text>
      </View>
    </>
  );

  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}, ${runCardWhen(result.session.startedAt)}`} style={({ pressed }) => [{ transform: [{ scale: pressed ? 0.99 : 1 }] }]}>
      <Card style={{ padding: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {who.onPress ? (
            <Pressable onPress={who.onPress} accessibilityRole="button" accessibilityLabel={`Xem hồ sơ ${who.name}`} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              {whoLine}
            </Pressable>
          ) : (
            whoLine
          )}
          {prCount > 0 ? <PrBadge count={prCount} live={prBadgeLive(result.session.startedAt, Date.now())} /> : null}
        </View>

        <Text style={{ fontFamily: fonts.semi, fontSize: 19, lineHeight: 24, letterSpacing: -0.2, color: colors.ink, marginTop: 12, marginBottom: 8 }} numberOfLines={2} ellipsizeMode="clip">
          {title}
        </Text>
        {chips.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {chips.map((c) => (
              <Pill key={c.text} text={c.text} {...(c.dark ? { dark: true } : {})} />
            ))}
          </View>
        ) : null}

        <View style={{ flexDirection: 'row', marginTop: 14, marginBottom: 12, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.line }}>
          <Stat first value={view.distanceMeters > 0 ? km(view.distanceMeters) : '—'} unit="km" label="CỰ LY" />
          <Stat value={view.averagePaceSecondsPerKm !== undefined ? pace(view.averagePaceSecondsPerKm) : '—'} unit="/km" label="PACE" />
          <Stat value={view.durationSeconds !== undefined ? clock(view.durationSeconds) : '—'} label="THỜI GIAN" />
        </View>

        <RunMap row={row} />
      </Card>
    </Pressable>
  );
}
