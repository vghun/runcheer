import {
  newRecordsOf,
  personalRecords,
  RECORD_KEYS,
  RECORD_LABEL,
  recordsByRun,
  recordTime,
  STANDARD_EFFORTS,
  type Effort,
  type NewRecord,
  type PersonalRecords,
  type RecordKey,
  type RecordRun,
} from '@runcheer/geo-core';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { RouteLines, runLineOf } from './route-thumb';
import { km, type RunResultData, type RunView } from './run-view';
import { colors, fonts, s } from './theme';
import { BackButton, BlackBlock, Button, Chip, Icon, RoundButton, Sheet } from './ui';

/**
 * Personal records on the phone, worked out by geo-core like the web (apps/web/app/runner/records.tsx).
 * Redesign 15/12/2026: a strip on the history, a page of its own, and a big lime card on a run that set one.
 */
export type RunRow = { result: RunResultData; view: RunView };

export function recordRunOf({ result, view }: RunRow): RecordRun {
  return {
    sessionId: result.session.id,
    startedAt: result.session.startedAt,
    source: view.gps ? 'GPS' : view.file ? 'FILE' : 'ESTIMATED',
    ...(view.sourceLabel ? { sourceLabel: view.sourceLabel } : {}),
    samples: result.samples,
    distanceMeters: view.distanceMeters,
    ...(view.durationSeconds !== undefined ? { durationSeconds: view.durationSeconds } : {}),
    ...(result.import?.timerSeconds !== undefined ? { timerSeconds: result.import.timerSeconds } : {}),
  };
}

export const effortValue = (e: Effort) => (e.key === 'LONGEST' ? `${km(e.meters)} km` : e.seconds !== undefined ? recordTime(e.seconds) : '—');

/** "5 KM", "21K", "XA NHẤT": short names for the strip. */
const SHORT: Record<RecordKey, string> = { '1K': '1 KM', '5K': '5 KM', '10K': '10 KM', HALF: '21K', FULL: '42K', LONGEST: 'XA NHẤT' };
/** Names on the records page tiles. */
const TILE: Record<RecordKey, string> = { '1K': '1 KM', '5K': '5 KM', '10K': '10 KM', HALF: 'BÁN MARATHON', FULL: 'MARATHON', LONGEST: 'XA NHẤT' };

const ddmm = (ms: number) => new Date(ms).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
/** "ESTIMATED", "FILE Garmin". */
const sourceOf = (e: Effort) => (e.source === 'GPS' ? 'GPS' : e.source === 'FILE' ? `FILE${e.sourceLabel ? ` ${e.sourceLabel.replace(/^Từ /, '').split(' · ')[0]}` : ''}` : 'ESTIMATED');
/** "42,2" for the marathon: the distance a record needs, for "Chưa có buổi đủ … km". */
const needKm = (key: RecordKey) => {
  const m = STANDARD_EFFORTS.find((e) => e.key === key)?.meters;
  return m === undefined ? undefined : (m / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
};

/** How much better than the old record: "Nhanh hơn 0:32" (time down is good), "Xa hơn 1,20 km". */
export function gainText(r: NewRecord): string | undefined {
  const p = r.previous;
  if (!p) return undefined;
  if (r.effort.key === 'LONGEST') return `Xa hơn ${km(r.effort.meters - p.meters)} km`;
  if (r.effort.seconds === undefined || p.seconds === undefined) return undefined;
  return `Nhanh hơn ${recordTime(p.seconds - r.effort.seconds)}`;
}

/** All records of a history, the records each run set (geo-core `recordsByRun`), and the newest record. */
export function useRecords(rows: RunRow[]) {
  return useMemo(() => {
    const runs = rows.map(recordRunOf);
    const records: PersonalRecords = personalRecords(runs);
    const byRun = recordsByRun(runs);
    // The newest record: the one set by the latest run (ties: the order of RECORD_KEYS).
    let latest: NewRecord | undefined;
    for (const key of RECORD_KEYS) {
      const e = records[key];
      if (!e || (latest && e.startedAt <= latest.effort.startedAt)) continue;
      const set = byRun.get(e.sessionId)?.find((x) => x.effort.key === key);
      latest = set ?? { effort: e };
    }
    return { records, byRun, latest };
  }, [rows]);
}

/** "Kỷ lục" on the history: a sideways strip of the records reached, the newest first and in lime. */
export function RecordsStrip({ rows, onAll }: { rows: RunRow[]; onAll: () => void }) {
  const { records, latest } = useRecords(rows);
  const keys = RECORD_KEYS.filter((k) => records[k]);
  if (keys.length === 0) return null;
  const order = latest ? [latest.effort.key, ...keys.filter((k) => k !== latest.effort.key)] : keys;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={{ flex: 1, fontFamily: fonts.display, fontSize: 21, letterSpacing: -0.4, color: colors.ink }}>Kỷ lục</Text>
        <Pressable onPress={onAll} hitSlop={8} accessibilityRole="button">
          <Text style={{ fontFamily: fonts.semi, fontSize: 13.5, color: colors.acTx }}>Xem tất cả</Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -18 }} contentContainerStyle={{ gap: 10, paddingHorizontal: 18 }}>
        {order.map((key) => {
          const e = records[key]!;
          const fresh = key === latest?.effort.key;
          return (
            <Pressable key={key} onPress={onAll} accessibilityRole="button" accessibilityLabel={`${RECORD_LABEL[key]}: ${effortValue(e)}${fresh ? ', mới nhất' : ''}`}>
              <View style={{ width: 112, height: 92, borderRadius: 20, padding: 12, justifyContent: 'space-between', backgroundColor: fresh ? colors.ac : colors.sf, borderWidth: 1, borderColor: fresh ? colors.ac : colors.line }}>
                <Text style={{ fontFamily: fonts.semi, fontSize: 11, letterSpacing: 1.5, color: fresh ? colors.acInk : colors.mut }}>{fresh ? `${SHORT[key]} · MỚI` : SHORT[key]}</Text>
                <Text style={{ fontFamily: fonts.num, fontSize: key === 'LONGEST' ? 19 : 22, letterSpacing: -0.4, color: colors.ink }} numberOfLines={1} adjustsFontSizeToFit>{effortValue(e)}</Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** What the records count, behind the ⓘ button. */
const RULES =
  'Tính từ mọi buổi đã chạy, cả buổi đo bằng app (ESTIMATED) lẫn buổi thêm từ file đồng hồ (FILE). Đoạn nhanh nhất trong một buổi dài hơn cũng được tính. Không tính đoạn mất dữ liệu, lúc đồng hồ tạm dừng và đoạn nhanh hơn 2:00 /km.';

/** The records page: the newest record big on black, then the six distances in two columns. */
export function RecordsScreen({ rows, onBack, onOpen }: { rows: RunRow[]; onBack: () => void; onOpen: (row: RunRow) => void }) {
  const { records, latest } = useRecords(rows);
  const byId = useMemo(() => new Map(rows.map((r) => [r.result.session.id, r])), [rows]);
  const [info, setInfo] = useState(false);
  return (
    <>
      <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 48, gap: 12 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <BackButton onPress={onBack} />
          <RoundButton label="Cách tính" tone="sf" onPress={() => setInfo(true)}>
            <Icon name="info" size={19} />
          </RoundButton>
        </View>
        <Text style={[s.h1, { fontSize: 34, lineHeight: 40, marginBottom: 0 }]} accessibilityRole="header">Kỷ lục</Text>

        {latest ? (
          <Pressable onPress={() => { const r = byId.get(latest.effort.sessionId); if (r) onOpen(r); }} accessibilityRole="button">
            <BlackBlock style={{ padding: 18, gap: 8 }}>
              <View style={{ position: 'absolute', right: 14, top: 14 }}>
                <Icon name="trophy" size={46} color={colors.gold} strokeWidth={1.6} />
              </View>
              <Chip text={`Mới nhất · ${ddmm(latest.effort.startedAt)}`} tone="ac" />
              <Text style={{ fontFamily: fonts.num, fontSize: 54, lineHeight: 60, letterSpacing: -1.4, color: colors.onblk, marginTop: 2 }}>{effortValue(latest.effort)}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <GainPill record={latest} />
                <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.blkmut }}>{RECORD_LABEL[latest.effort.key]}</Text>
              </View>
            </BlackBlock>
          </Pressable>
        ) : (
          <View style={{ padding: 18, borderRadius: 22, borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(18,19,20,0.28)' }}>
            <Text style={[s.p, { fontSize: 14, textAlign: 'center' }]}>Chưa có kỷ lục. Chạy xong buổi đầu tiên là có.</Text>
          </View>
        )}

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {RECORD_KEYS.map((key) => {
            const e = records[key];
            const fresh = !!e && key === latest?.effort.key;
            const row = e && byId.get(e.sessionId);
            if (!e) {
              const need = needKm(key);
              return (
                <View key={key} style={{ width: '48.4%', minHeight: 132, borderRadius: 24, padding: 14, justifyContent: 'space-between', borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(18,19,20,0.28)' }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1.6, color: colors.mut }}>{TILE[key]}</Text>
                  <Text style={{ fontFamily: fonts.medium, fontSize: 15, lineHeight: 20, color: colors.mut }}>{need ? `Chưa có buổi đủ ${need} km` : 'Chưa có buổi chạy'}</Text>
                </View>
              );
            }
            return (
              <Pressable key={key} disabled={!row} onPress={() => row && onOpen(row)} accessibilityRole="button" accessibilityLabel={`${RECORD_LABEL[key]}: ${effortValue(e)}`} style={{ width: '48.4%' }}>
                <View style={{ minHeight: 132, borderRadius: 24, padding: 14, justifyContent: 'space-between', backgroundColor: fresh ? colors.ac : colors.sf, borderWidth: 1, borderColor: fresh ? colors.ac : colors.line }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1.6, color: fresh ? colors.acInk : colors.mut }}>{TILE[key]}</Text>
                  <View>
                    <Text style={{ fontFamily: fonts.num, fontSize: 31, lineHeight: 36, letterSpacing: -0.8, color: colors.ink }} numberOfLines={1} adjustsFontSizeToFit>
                      {key === 'LONGEST' ? km(e.meters) : effortValue(e)}
                      {key === 'LONGEST' ? <Text style={{ fontFamily: fonts.medium, fontSize: 14 }}> km</Text> : null}
                    </Text>
                    {fresh && latest && gainText(latest) ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                        {latest.effort.key !== 'LONGEST' ? <Icon name="arrow-down" size={14} color={colors.acInk} strokeWidth={2.8} /> : null}
                        <Text style={{ fontFamily: fonts.semi, fontSize: 12, color: colors.acInk }}>
                          {gainText(latest)!.replace(/^Nhanh hơn /, '')} · {ddmm(e.startedAt)}
                        </Text>
                      </View>
                    ) : (
                      <Text style={{ fontFamily: fonts.body, fontSize: 12, color: fresh ? colors.acInk : colors.mut }} numberOfLines={1}>
                        {ddmm(e.startedAt)} · {sourceOf(e)}
                      </Text>
                    )}
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
      <Sheet open={info} onClose={() => setInfo(false)} title="Cách tính kỷ lục">
        <Text style={[s.p, { fontSize: 14, lineHeight: 21 }]}>{RULES}</Text>
        <Text style={[s.p, { fontSize: 14, lineHeight: 21 }]}>Buổi đầu tiên đạt một cự ly cũng là kỷ lục ("Lần đầu"). Hai buổi bằng thời gian thì giữ buổi sớm hơn.</Text>
      </Sheet>
    </>
  );
}

/** Lime pill "↓ Nhanh hơn 0:32", or "Lần đầu" for the first run that reached the distance. */
function GainPill({ record, big = false }: { record: NewRecord; big?: boolean }) {
  const gain = gainText(record);
  if (!gain) return <Chip text="Lần đầu" tone="ac" />;
  const fg = big ? colors.ac : colors.acInk;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: big ? 7 : 6, alignSelf: 'flex-start', backgroundColor: big ? colors.ink : colors.ac, borderRadius: 99, paddingVertical: big ? 9 : 7, paddingLeft: big ? 12 : 10, paddingRight: big ? 16 : 14 }}>
      {record.effort.key !== 'LONGEST' ? <Icon name="arrow-down" size={big ? 20 : 18} color={fg} strokeWidth={2.7} /> : null}
      <Text style={{ fontFamily: fonts.bold, fontSize: big ? 18 : 15, color: fg }}>{gain}</Text>
    </View>
  );
}

/** The records a run set, compared with the runs before it. */
export function freshRecordsOf(row: RunRow, all: RunRow[]) {
  const runs = all.map(recordRunOf);
  const me = runs.find((r) => r.sessionId === row.result.session.id) ?? recordRunOf(row);
  return newRecordsOf(me, runs);
}

/** The main record of a run first: one that beat an old record, then a first time; a distance before "xa nhất". */
const ordered = (fresh: NewRecord[]) => [...fresh].sort((a, b) => Number(!a.previous) - Number(!b.previous) || RECORD_KEYS.indexOf(a.effort.key) - RECORD_KEYS.indexOf(b.effort.key));

/** On a run's result: a lime strip "2 kỷ lục mới · 5 km 21:08 · 10 km 44:30", opens the moment. */
export function RecordsBanner({ fresh, onPress }: { fresh: NewRecord[]; onPress: () => void }) {
  if (fresh.length === 0) return null;
  const list = ordered(fresh);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.ac, borderRadius: 18, paddingVertical: 12, paddingHorizontal: 14, opacity: pressed ? 0.85 : 1 })}>
      <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="trophy" size={18} color={colors.gold} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: colors.acInk }}>{list.length === 1 ? 'Kỷ lục mới' : `${list.length} kỷ lục mới`}</Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.acInk }} numberOfLines={1}>
          {list.map((r) => `${RECORD_LABEL[r.effort.key]} ${effortValue(r.effort)}`).join(' · ')}
        </Text>
      </View>
      <Icon name="chevron-right" color={colors.acInk} />
    </Pressable>
  );
}

/**
 * The moment a run broke a record: a big lime card with the new figure, a black pill "Nhanh hơn 0:32" and the old
 * record in a small line (never struck through: owner's call 15/12/2026). Other records of the run below.
 * No image of its own (owner's decision 14/12/2026): records set in a race are printed on its award.
 */
export function RecordsMoment({ row, fresh, title, onBack, onAll }: { row: RunRow; fresh: NewRecord[]; title: string; onBack: () => void; onAll?: () => void }) {
  const [main, ...others] = ordered(fresh);
  const line = useMemo(() => runLineOf(row.result, row.view), [row]);
  if (!main) return null;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 48, gap: 10 }}>
      <BackButton onPress={onBack} />
      <Text style={[s.h1, { fontSize: 28, lineHeight: 34, marginTop: 2, marginBottom: 2 }]} accessibilityRole="header" numberOfLines={2}>{title}</Text>
      <View style={{ backgroundColor: colors.ac, borderRadius: 28, padding: 20, paddingBottom: 18, overflow: 'hidden' }}>
        {line.points.length >= 2 ? (
          <View pointerEvents="none" style={{ position: 'absolute', right: -30, bottom: -24, opacity: 0.22 }}>
            <RouteLines points={line.points} distances={line.distances} width={300} height={150} pad={14} stroke={10} gap={9} color={colors.ink} sideColor={colors.ink} />
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="trophy" size={17} color={colors.gold} />
          </View>
          <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1.9, color: colors.acInk }}>KỶ LỤC MỚI · {RECORD_LABEL[main.effort.key].toUpperCase()}</Text>
        </View>
        <Text style={{ fontFamily: fonts.num, fontSize: 66, lineHeight: 74, letterSpacing: -2, color: colors.acInk, marginTop: 8 }} numberOfLines={1} adjustsFontSizeToFit>{effortValue(main.effort)}</Text>
        <View style={{ marginTop: 6 }}>
          <GainPill record={main} big />
        </View>
        {main.previous ? (
          <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.acInk, opacity: 0.7, marginTop: 10 }}>
            Kỷ lục cũ {effortValue(main.previous)} · {ddmm(main.previous.startedAt)}
          </Text>
        ) : (
          <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.acInk, opacity: 0.7, marginTop: 10 }}>Lần đầu bạn chạy đủ cự ly này.</Text>
        )}
      </View>
      {others.map((r) => (
        <View key={r.effort.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 22, backgroundColor: colors.sf, borderWidth: 1, borderColor: colors.line }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.mut }}>{RECORD_LABEL[r.effort.key]}</Text>
            <Text style={{ fontFamily: fonts.num, fontSize: 22, letterSpacing: -0.4, color: colors.ink }}>{effortValue(r.effort)}</Text>
          </View>
          <Chip text={gainText(r) ?? 'Lần đầu'} tone="ac" />
        </View>
      ))}
      {onAll ? <Button title="Xem tất cả kỷ lục" tone="ink" onPress={onAll} style={{ marginTop: 4 }} /> : null}
    </ScrollView>
  );
}
