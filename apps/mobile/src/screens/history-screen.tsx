import { DEFAULT_RACE_START_CONFIG, localDate, skippedNotice } from '@runcheer/geo-core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { ApiError, avatarSource, deleteRace, getMe, deleteSession, getRunResult, listRaces, listSessions, type RaceSummary, type SessionSummary } from '../api';
import { loadRaces } from '../races';
import { Route3DView } from '../route-3d-view';
import { AwardSection, ReplaceWithFileButton } from '../award';
import { matchesFilter, type KindFilter } from '../race-kind';
import { KindChip } from '../race-kind-fields';
import { RecordsBanner, RecordsMoment, RecordsScreen, RecordsStrip, freshRecordsOf, useRecords } from '../records';
import { InitialAvatar, RunCard } from '../run-card';
import { ShareImageModal, shareInputOf } from '../share-image-view';
import { analyzeRun, clock, day, hm, km, pace, PaceChart, PaceTable, runSourceTag, vnDay, type RunResultData, type RunView } from '../run-view';
import { clearAuth } from '../storage';
import { colors, fonts, s } from '../theme';
import { BackButton, BlackBlock, Button, Card, Icon, RoundButton, Sheet, SourceTag } from '../ui';
import { ImportRunScreen } from './import-run-screen';

export interface Row {
  result: RunResultData;
  view: RunView;
}

export const titleOf = (r: RunResultData) => r.session.raceName ?? r.routeName ?? 'Buổi chạy';
export const Tag = ({ view, onDark }: { view: RunView; onDark?: boolean }) =>
  <SourceTag {...runSourceTag(view)} {...(onDark ? { onDark } : {})} />;

/** Race history: finished runs, newest first; tap one for its result. */
/** `openId`: open this run once the list is loaded (a free run that just ended). */
export function HistoryScreen({ onBack, onSignedOut, openId }: { onBack: () => void; onSignedOut: () => void; openId?: string }) {
  const [rows, setRows] = useState<Row[]>();
  const [error, setError] = useState<string>();
  const [open, setOpen] = useState<Row>();
  const openedRef = useRef(false);
  /** Races whose day passed without a run (same rule as the web's "Đã qua"). */
  const [missed, setMissed] = useState<RaceSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [filter, setFilter] = useState<KindFilter>('ALL');
  /** The records page, opened from the strip or a run's records. */
  const [records, setRecords] = useState(false);
  const { byRun } = useRecords(rows ?? []);
  const shown = useMemo(() => rows?.filter((r) => matchesFilter(filter, r.result.race)), [rows, filter]);
  /** The Runner's own name and avatar, for the first line of each card. */
  const [me, setMe] = useState<{ name: string; avatar?: Awaited<ReturnType<typeof avatarSource>> }>({ name: '' });
  useEffect(() => {
    let live = true;
    getMe()
      .then(async ({ profile }) => {
        const avatar = profile.hasAvatar ? await avatarSource(Date.now()) : undefined;
        if (live) setMe({ name: profile.displayName, ...(avatar ? { avatar } : {}) });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  const who = useMemo(() => ({ name: me.name || 'Bạn', avatar: <InitialAvatar name={me.name || 'Bạn'} source={me.avatar} /> }), [me]);

  const load = useCallback(async () => {
    setError(undefined);
    try {
      const [{ sessions }, { races }] = await Promise.all([listSessions(), listRaces()]);
      const at = Date.now();
      setMissed(
        races
          .filter((r) => (r.status === 'DRAFT' || r.status === 'SHARED') && at > r.scheduledStartAt + DEFAULT_RACE_START_CONFIG.autoStartGiveUpMs)
          .sort((a, b) => b.scheduledStartAt - a.scheduledStartAt),
      );
      const ended = sessions.filter((x: SessionSummary) => x.status === 'ENDED').sort((a, b) => b.startedAt - a.startedAt).slice(0, 50);
      const results = await Promise.all(ended.map((x) => getRunResult(x.id)));
      const loaded = results.map((result) => ({ result, view: analyzeRun(result) }));
      setRows(loaded);
      if (openId && !openedRef.current) {
        openedRef.current = true;
        const row = loaded.find((r) => r.result.session.id === openId);
        if (row) setOpen(row);
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await clearAuth();
        return onSignedOut();
      }
      setError(e instanceof Error ? e.message : 'Không tải được lịch sử.');
    }
  }, [onSignedOut, openId]);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * Same as the web: a race's run goes with its race (links, messages too); a free run is deleted on its own.
   */
  const remove = (what: { kind: 'run'; session: SessionSummary; title: string } | { kind: 'race'; race: RaceSummary }, after?: () => void) => {
    const raceId = what.kind === 'race' ? what.race.id : what.session.raceId;
    const title = what.kind === 'race' ? what.race.name : what.title;
    const body = raceId
      ? 'Race cùng buổi chạy (vị trí, pace), liên kết và lời nhắn của race sẽ bị xoá. Không khôi phục được.'
      : 'Vị trí và pace đã ghi của buổi chạy này sẽ bị xoá, cùng liên kết riêng của nó. Không khôi phục được.';
    Alert.alert(raceId ? `Xoá race "${title}"?` : `Xoá buổi chạy "${title}"?`, body, [
      { text: 'Giữ lại', style: 'cancel' },
      {
        text: 'Xoá',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            if (raceId) {
              await deleteRace(raceId);
              await loadRaces().catch(() => undefined);
            } else if (what.kind === 'run') await deleteSession(what.session.id);
            after?.();
            await load();
          } catch (e) {
            if (e instanceof ApiError && e.status === 401) {
              await clearAuth();
              return onSignedOut();
            }
            Alert.alert('Không xoá được', e instanceof Error ? e.message : 'Cần mạng để xoá.');
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  if (importing)
    return (
      <ImportRunScreen
        onBack={() => setImporting(false)}
        onSignedOut={onSignedOut}
        onSaved={async (sessionId) => {
          setImporting(false);
          await loadRaces().catch(() => undefined);
          await load();
          try {
            const result = await getRunResult(sessionId);
            setOpen({ result, view: analyzeRun(result) });
          } catch {
            /* the list shows it */
          }
        }}
      />
    );

  if (open)
    return (
      <RunResult
        row={open}
        all={rows ?? []}
        busy={busy}
        onBack={() => setOpen(undefined)}
        onSignedOut={onSignedOut}
        onReload={async () => {
          try {
            const result = await getRunResult(open.result.session.id);
            setOpen({ result, view: analyzeRun(result) });
          } catch {
            /* keep what is shown */
          }
          void load();
        }}
        onDelete={() => remove({ kind: 'run', session: open.result.session, title: titleOf(open.result) }, () => setOpen(undefined))}
        onRecords={() => {
          setOpen(undefined);
          setRecords(true);
        }}
      />
    );

  if (records) return <RecordsScreen rows={rows ?? []} onBack={() => setRecords(false)} onOpen={setOpen} />;

  const months = groupByMonth(shown ?? []);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 48, gap: 14 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <BackButton onPress={onBack} />
        <RoundButton label="Thêm buổi đã chạy từ file đồng hồ" tone="sf" onPress={() => setImporting(true)}>
          <Icon name="plus" size={22} />
        </RoundButton>
      </View>
      <Text style={[s.h1, { fontSize: 34, lineHeight: 40, marginBottom: 0 }]} accessibilityRole="header">Lịch sử</Text>
      {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
      {!rows && !error ? <ActivityIndicator color={colors.ink} /> : null}
      {rows && rows.length === 0 ? (
        <Pressable onPress={() => setImporting(true)} accessibilityRole="button" style={{ padding: 18, borderRadius: 22, borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(18,19,20,0.28)', gap: 6 }}>
          <Text style={[s.p, { fontSize: 14, lineHeight: 21 }]}>Chưa có buổi chạy nào kết thúc. Kết quả sẽ hiện ở đây sau mỗi race.</Text>
          <Text style={{ fontFamily: fonts.semi, fontSize: 14, color: colors.acTx }}>+ Thêm buổi đã chạy từ file đồng hồ</Text>
        </Pressable>
      ) : null}
      {rows && rows.length > 0 ? <MonthBlock rows={rows} /> : null}
      {rows && rows.length > 0 ? <RecordsStrip rows={rows} onAll={() => setRecords(true)} /> : null}
      {rows && rows.length > 0 ? (
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }} accessibilityRole="radiogroup" accessibilityLabel="Lọc">
          {(
            [
              ['ALL', 'Tất cả'],
              ['EVENT', 'Giải chạy'],
              ['TRAINING', 'Tập'],
            ] as const
          ).map(([key, label]) => {
            const on = filter === key;
            return (
              <Pressable key={key} onPress={() => setFilter(key)} hitSlop={4} accessibilityRole="radio" accessibilityState={{ selected: on }} style={{ height: 30, paddingHorizontal: 12, borderRadius: 15, justifyContent: 'center', backgroundColor: on ? colors.ink : 'transparent', borderWidth: on ? 0 : 1.5, borderColor: colors.line }}>
                <Text style={{ fontFamily: fonts.semi, fontSize: 11.5, letterSpacing: 0.9, textTransform: 'uppercase', color: on ? colors.bg : colors.ink }}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {rows && rows.length > 0 && shown?.length === 0 ? <Text style={[s.p, { fontSize: 14 }]}>{filter === 'EVENT' ? 'Chưa có giải chạy nào.' : 'Chưa có buổi tập nào.'}</Text> : null}
      {months.map((m) => (
        <View key={m.key} style={{ gap: 8 }}>
          <Text style={{ fontFamily: fonts.semi, fontSize: 12, letterSpacing: 1.2, color: colors.mut }}>{m.label}</Text>
          {m.rows.map((row) => (
            <RunCard key={row.result.session.id} row={row} who={who} prCount={byRun.get(row.result.session.id)?.length ?? 0} onPress={() => setOpen(row)} />
          ))}
        </View>
      ))}

      {missed.length > 0 ? (
        <View style={{ gap: 8, marginTop: 8 }}>
          <Text style={{ fontFamily: fonts.display, fontSize: 21, letterSpacing: -0.25, color: colors.ink }}>Race đã qua, không chạy</Text>
          {missed.map((r) => (
            <Card key={r.id} style={{ paddingVertical: 12, paddingLeft: 16, paddingRight: 8, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: fonts.semi, fontSize: 15, color: colors.ink }} numberOfLines={1}>{r.name}</Text>
                <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.mut }}>Dự kiến {day(r.scheduledStartAt)} · {hm(r.scheduledStartAt)}</Text>
              </View>
              <Pressable disabled={busy} onPress={() => remove({ kind: 'race', race: r })} accessibilityRole="button" accessibilityLabel={`Xoá race ${r.name}`} style={({ pressed }) => ({ height: 36, paddingHorizontal: 12, borderRadius: 18, justifyContent: 'center', backgroundColor: pressed ? colors.badbg : 'transparent' })}>
                <Text style={{ fontFamily: fonts.semi, fontSize: 13, color: colors.bad }}>Xoá</Text>
              </Pressable>
            </Card>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}

const VN = 'Asia/Ho_Chi_Minh';
/** "T7 12/12". */
const dayShort = (ms: number) => new Date(ms).toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: VN });

/** Runs grouped by calendar month (Vietnam time), newest first: "THÁNG 12", "THÁNG 11 · 2025" for another year. */
function groupByMonth(rows: Row[]): Array<{ key: string; label: string; rows: Row[] }> {
  const thisYear = vnDay(Date.now()).slice(0, 4);
  const out: Array<{ key: string; label: string; rows: Row[] }> = [];
  for (const row of rows) {
    const key = vnDay(row.result.session.startedAt).slice(0, 7);
    let g = out.find((x) => x.key === key);
    if (!g) {
      const [y, m] = key.split('-');
      g = { key, label: `THÁNG ${Number(m)}${y === thisYear ? '' : ` · ${y}`}`, rows: [] };
      out.push(g);
    }
    g.rows.push(row);
  }
  return out;
}

const DAY_MS = 86_400_000;
/** Monday of the week of a YYYY-MM-DD day, as a UTC midnight. */
const mondayOf = (iso: string) => {
  const t = Date.parse(`${iso}T00:00:00Z`);
  return t - ((new Date(t).getUTCDay() + 6) % 7) * DAY_MS;
};

/**
 * This month on black: total km and runs (sums of the figures geo-core worked out for each run) and one small column
 * per week of the month so far, this week in lime. Only the runs loaded (the latest 50).
 */
function MonthBlock({ rows }: { rows: Row[] }) {
  const today = localDate(Date.now());
  const month = today.slice(0, 7);
  const these = rows.filter((r) => vnDay(r.result.session.startedAt).startsWith(month));
  const meters = these.reduce((sum, r) => sum + r.view.distanceMeters, 0);
  const first = mondayOf(`${month}-01`);
  const weeks = Math.min(6, Math.floor((mondayOf(today) - first) / (7 * DAY_MS)) + 1);
  const perWeek = Array.from({ length: weeks }, () => 0);
  for (const r of these) {
    const w = Math.floor((mondayOf(vnDay(r.result.session.startedAt)) - first) / (7 * DAY_MS));
    if (w >= 0 && w < weeks) perWeek[w]! += r.view.distanceMeters;
  }
  const top = Math.max(...perWeek, 1);
  const file = these.some((r) => r.view.file && !r.view.gps);
  const gps = these.some((r) => r.view.gps);
  const app = these.some((r) => !r.view.file);
  const tags = [app ? 'ESTIMATED' : '', gps ? 'GPS' : '', file ? 'FILE' : ''].filter(Boolean);
  return (
    <BlackBlock style={{ paddingVertical: 16, paddingHorizontal: 18 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ fontFamily: fonts.medium, fontSize: 12.5, color: colors.blkmut }}>Tháng {Number(month.slice(5))}</Text>
        {tags.length ? <SourceTag label={app ? 'ESTIMATED' : gps ? 'GPS' : 'FILE'} text={tags.length > 1 ? tags.join(' + ') : undefined} onDark /> : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 20, marginTop: 6 }}>
        <Text style={{ fontFamily: fonts.num, fontSize: 40, lineHeight: 46, letterSpacing: -0.8, color: colors.onblk }}>
          {km(meters, 1)}
          <Text style={{ fontFamily: fonts.body, fontSize: 14, color: colors.blkmut }}> km</Text>
        </Text>
        <Text style={{ fontFamily: fonts.numBold, fontSize: 18, color: colors.onblk, paddingBottom: 6 }}>
          {these.length}
          <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.blkmut }}> buổi</Text>
        </Text>
        <View style={{ flex: 1 }} />
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 5, height: 44 }} accessibilityLabel="Km mỗi tuần trong tháng">
          {perWeek.map((m, i) => (
            <View key={i} style={{ width: 9, height: Math.max(4, (44 * m) / top), borderRadius: 3, backgroundColor: i === weeks - 1 ? colors.ac : '#3a3b3f' }} />
          ))}
        </View>
      </View>
    </BlackBlock>
  );
}

/** One finished run in a list: its two lines, name, day, kind, distance, time · pace, PR and its source label. */
/** How the figures of a run were worked out: behind the ⓘ button, so the screen keeps only the source labels. */
function howText(view: RunView, ownFile: boolean, planned: boolean): string[] {
  if (view.gps) {
    return [
      'GPS: buổi chạy tự do (không có tuyến). Cự ly cộng từ các điểm GPS của điện thoại sau khi bỏ nhiễu: điểm sai số trên 30 m, bước dưới 8 m (đứng yên) và cú nhảy nhanh hơn 12 m/giây. Có thể khác số trên đồng hồ.',
      'Thời gian di chuyển không tính lúc tạm dừng (bấm Tạm dừng hoặc đứng yên từ 10 giây); pace từng km cũng bỏ các lúc đó.',
      'Bản đồ: đường xanh là đường điện thoại ghi; mỗi mốc là cuối một km kèm pace (xanh: nhanh nhất, đỏ: chậm nhất). Cần mạng để tải bản đồ.',
      'Biểu đồ: cột cao hơn là km nhanh hơn. Viền đứt: không đủ dữ liệu (mất GPS).',
    ];
  }
  return view.file
    ? [
        `FILE: số đọc từ file ${ownFile ? 'bạn đã thêm' : 'đồng hồ'}. ${view.timerFromDevice ? 'Thời gian là lúc đồng hồ chạy (không tính lúc tạm dừng); pace từng km cũng bỏ các lúc tạm dừng.' : 'File không có thời gian đồng hồ: tính từ điểm đầu tới điểm cuối.'}`,
        `Bản đồ: đường xanh là đường đồng hồ ghi; mỗi mốc là cuối một km theo đồng hồ, kèm pace (xanh: nhanh nhất, đỏ: chậm nhất).${planned ? ' Xám: tuyến race đã đặt.' : ''} Cần mạng để tải bản đồ.`,
        ...(view.metrics ? ['Tim: nhịp tim trung bình; Bước: nhịp chân (bước/phút). Chỉ bạn xem được, cổ động viên và HLV không thấy.'] : []),
        'Biểu đồ: cột cao hơn là km nhanh hơn. Xanh: nhanh nhất, đỏ: chậm nhất, viền đứt: không đủ dữ liệu.',
      ]
    : [
        'ESTIMATED: cự ly đo dọc tuyến GPX từ vị trí GPS đã khớp tuyến, không phải quãng GPS thô; có thể khác số trên đồng hồ.',
        'Tổng thời gian tính tới lúc tới điểm xa nhất, không gồm lúc đứng chờ trước khi bấm Kết thúc. Đoạn cuối ngắn hơn 1 km tính pace theo đúng quãng thực.',
        'Bản đồ: đoạn xanh là phần tuyến đã chạy; mỗi mốc là cuối một km kèm pace (xanh: nhanh nhất, đỏ: chậm nhất). Vẽ trên tuyến GPX từ tiến độ ước tính, đường GPS thô không được lưu. Cần mạng để tải bản đồ.',
        'Biểu đồ: cột cao hơn là km nhanh hơn. Xanh: nhanh nhất, đỏ: chậm nhất, viền đứt: không đủ dữ liệu.',
      ];
}

/**
 * One run: the figures on black, "Ảnh chia sẻ" and "Bằng khen" right under them, new records, the map, the pace
 * chart (the table of each km one tap away). Without `onDelete` it is someone else's run seen by a friend: read only.
 */
export function RunResult({ row, onBack, onDelete, busy = false, owner, all, onReload, onSignedOut, onRecords }: { row: Row; onBack: () => void; onDelete?: () => void; busy?: boolean; owner?: string; all?: Row[]; onReload?: () => void; onSignedOut?: () => void; onRecords?: () => void }) {
  const { result, view } = row;
  const summary = view.summary;
  const planned = result.raceRoute && result.raceRoute.points.length >= 2 ? result.raceRoute.points : undefined;
  // Only the Runner's own finished runs: a friend's run is theirs to share.
  const shareInput = useMemo(() => (!owner && result.session.status === 'ENDED' ? shareInputOf(result, view, titleOf(result)) : undefined), [owner, result, view]);
  const fresh = useMemo(() => (!owner && all && result.session.status === 'ENDED' ? freshRecordsOf(row, all) : []), [owner, all, row, result.session.status]);
  const [sharing, setSharing] = useState(false);
  const [info, setInfo] = useState(false);
  const [table, setTable] = useState(false);
  const [moment, setMoment] = useState(false);
  const eligible = !owner && !!all && !!onReload && !!result.award?.eligible && !!result.race?.kind;
  // The "Chưa có chứng nhận" card has its own "Thay bằng file đồng hồ" button.
  const awardIncomplete = !owner && !!all && !!onReload && result.award?.eligible === false && result.award.reason === 'INCOMPLETE' && !!result.race?.kind;

  if (moment)
    return <RecordsMoment row={row} fresh={fresh} title={titleOf(result)} onBack={() => setMoment(false)} {...(onRecords ? { onAll: onRecords } : {})} />;

  return (
    <>
      <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 48, gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <BackButton onPress={onBack} />
          <Text style={{ fontFamily: fonts.semi, fontSize: 13, color: colors.mut }}>
            {dayShort(result.session.startedAt)} · {hm(result.session.startedAt)}
          </Text>
          <RoundButton label="Cách tính" tone="sf" onPress={() => setInfo(true)}>
            <Icon name="info" size={19} />
          </RoundButton>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 2, marginBottom: 2 }}>
          <Text style={[s.h1, { flex: 1, fontSize: 28, lineHeight: 34, marginBottom: 0 }]} accessibilityRole="header">{titleOf(result)}</Text>
          {!owner ? <KindChip info={result.race} /> : null}
        </View>
        {owner || view.file ? <Text style={[s.p, { fontSize: 13.5, marginTop: -4 }]}>{[owner, view.file ? view.sourceLabel : undefined, `ngày ${day(result.session.startedAt)}`].filter(Boolean).join(' · ')}</Text> : null}

        <BlackBlock style={{ paddingVertical: 16, paddingHorizontal: 18 }}>
          <Text style={{ fontFamily: fonts.num, fontSize: 52, lineHeight: 58, letterSpacing: -1, color: colors.onblk }} accessibilityLabel={`Cự ly ${km(view.distanceMeters)} km`}>
            {km(view.distanceMeters)}
            <Text style={{ fontFamily: fonts.body, fontSize: 15, color: colors.blkmut }}> km</Text>
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 28, marginTop: 6 }}>
            <View>
              <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.blkmut }}>{view.gps ? 'Thời gian di chuyển' : view.timerFromDevice ? 'Thời gian (đồng hồ)' : 'Thời gian'}</Text>
              <Text style={{ fontFamily: fonts.num, fontSize: 24, color: colors.onblk }}>{view.durationSeconds !== undefined ? clock(view.durationSeconds) : '—'}</Text>
            </View>
            <View>
              <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.blkmut }}>Pace TB</Text>
              <Text style={{ fontFamily: fonts.num, fontSize: 24, color: colors.onblk }}>
                {view.averagePaceSecondsPerKm !== undefined ? pace(view.averagePaceSecondsPerKm) : '—'}
                <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.blkmut }}> /km</Text>
              </Text>
            </View>
            <View style={{ flex: 1, alignItems: 'flex-end', paddingBottom: 4 }}>
              <Tag view={view} onDark />
            </View>
          </View>
        </BlackBlock>

        {shareInput || eligible ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {shareInput ? <Button title="Ảnh chia sẻ" icon="image" height={48} onPress={() => setSharing(true)} style={{ flex: 1 }} /> : null}
            {eligible && all && onReload ? <AwardSection row={row} all={all} onChanged={onReload} part="button" {...(onSignedOut ? { onSignedOut } : {})} /> : null}
          </View>
        ) : null}
        {shareInput ? <ShareImageModal input={shareInput} open={sharing} onClose={() => setSharing(false)} /> : null}
        <RecordsBanner fresh={fresh} onPress={() => setMoment(true)} />
        {!owner && all && onReload ? <AwardSection row={row} all={all} onChanged={onReload} part="status" {...(onSignedOut ? { onSignedOut } : {})} /> : null}

        {result.route && view.map ? (
          <Route3DView points={result.route.points} checkpoints={result.checkpoints ?? []} run={view.map} height={340} {...(planned ? { plannedRoute: planned } : {})} />
        ) : null}
        {!view.file && skippedNotice(summary.skipped) ? (
          <View accessibilityRole="text" style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', padding: 12, borderRadius: 16, backgroundColor: colors.sf, borderWidth: 1, borderColor: colors.line }}>
            <View style={{ width: 18, height: 0, marginTop: 9, borderTopWidth: 3, borderStyle: 'dashed', borderColor: colors.bad }} />
            <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.ink }}>
              <Text style={{ fontFamily: fonts.semi }}>Nét đứt đỏ trên bản đồ · </Text>
              {skippedNotice(summary.skipped)} <Text style={{ color: colors.mut }}>ESTIMATED</Text>
            </Text>
          </View>
        ) : null}

        <PaceChart
          summary={summary}
          action={
            summary.splits.length > 0 ? (
              <Pressable onPress={() => setTable((v) => !v)} hitSlop={8} accessibilityRole="button" accessibilityState={{ expanded: table }}>
                <Text style={{ fontFamily: fonts.semi, fontSize: 12.5, color: colors.acTx }}>{table ? 'Ẩn bảng' : 'Xem bảng'}</Text>
              </Pressable>
            ) : null
          }
        />
        {table ? <PaceTable summary={summary} file={view.file && !view.gps} metrics={view.metrics} /> : null}
        {!owner && onReload && !view.file && result.session.status === 'ENDED' && !awardIncomplete ? <ReplaceWithFileButton row={row} onDone={onReload} {...(onSignedOut ? { onSignedOut } : {})} /> : null}
        {onDelete ? <Button title={result.session.raceId ? 'Xoá race và buổi chạy' : 'Xoá buổi chạy'} tone="soft" busy={busy} onPress={onDelete} style={{ marginTop: 6 }} /> : null}
      </ScrollView>
      <Sheet open={info} onClose={() => setInfo(false)} title="Cách tính">
        <View style={{ flexDirection: 'row' }}>
          <Tag view={view} />
        </View>
        {howText(view, !!onDelete, !!planned).map((line) => (
          <Text key={line} style={[s.p, { fontSize: 14, lineHeight: 21 }]}>{line}</Text>
        ))}
      </Sheet>
    </>
  );
}
