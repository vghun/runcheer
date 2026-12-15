import { DEFAULT_RACE_START_CONFIG } from '@runcheer/geo-core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { ApiError, deleteRace, deleteSession, getRunResult, listRaces, listSessions, type RaceSummary, type SessionSummary } from '../api';
import { loadRaces } from '../races';
import { Route3DView } from '../route-3d-view';
import { AwardSection, ReplaceWithFileButton } from '../award';
import { matchesFilter, type KindFilter } from '../race-kind';
import { KindChip } from '../race-kind-fields';
import { RecordsCard, RunRecords } from '../records';
import { ShareImageModal, shareInputOf } from '../share-image-view';
import { analyzeRun, clock, day, fileTagText, hm, km, pace, PaceChart, PaceTable, type RunResultData, type RunView } from '../run-view';
import { clearAuth } from '../storage';
import { colors, fonts, s } from '../theme';
import { BackButton, Button, Card, Chevron, DashedButton, SourceTag } from '../ui';
import { ImportRunScreen } from './import-run-screen';

export interface Row {
  result: RunResultData;
  view: RunView;
}

export const titleOf = (r: RunResultData) => r.session.raceName ?? r.routeName ?? 'Buổi chạy';
export const Tag = ({ view, onDark }: { view: RunView; onDark?: boolean }) =>
  view.file ? <SourceTag label="FILE" text={fileTagText(view.sourceLabel)} {...(onDark ? { onDark } : {})} /> : <SourceTag label="ESTIMATED" {...(onDark ? { onDark } : {})} />;

/** Race history: finished runs, newest first; tap one for its result. */
export function HistoryScreen({ onBack, onSignedOut }: { onBack: () => void; onSignedOut: () => void }) {
  const [rows, setRows] = useState<Row[]>();
  const [error, setError] = useState<string>();
  const [open, setOpen] = useState<Row>();
  /** Races whose day passed without a run (same rule as the web's "Đã qua"). */
  const [missed, setMissed] = useState<RaceSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [filter, setFilter] = useState<KindFilter>('ALL');
  const shown = useMemo(() => rows?.filter((r) => matchesFilter(filter, r.result.race)), [rows, filter]);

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
      setRows(results.map((result) => ({ result, view: analyzeRun(result) })));
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await clearAuth();
        return onSignedOut();
      }
      setError(e instanceof Error ? e.message : 'Không tải được lịch sử.');
    }
  }, [onSignedOut]);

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
      />
    );

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 48, gap: 16 }}>
      <BackButton onPress={onBack} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text style={[s.h1, { marginBottom: 0, flex: 1 }]} accessibilityRole="header">Lịch sử</Text>
      </View>
      <DashedButton onPress={() => setImporting(true)} title="+ Thêm buổi đã chạy" sub="Từ file Garmin, Strava (.tcx, .fit, .gpx, .zip)" />
      {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
      {!rows && !error ? <ActivityIndicator color={colors.ink} /> : null}
      {rows && rows.length === 0 ? (
        <Text style={[s.p, { padding: 18, borderRadius: 20, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.line }]}>Chưa có buổi chạy nào kết thúc. Kết quả sẽ hiện ở đây sau mỗi race, hoặc thêm buổi đã chạy bằng đồng hồ từ file.</Text>
      ) : null}
      {rows && rows.length > 0 ? <RecordsCard rows={rows} onOpen={setOpen} /> : null}
      {rows && rows.length > 0 ? (
        <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel="Lọc">
          {(
            [
              ['ALL', 'Tất cả'],
              ['EVENT', 'Giải chạy'],
              ['TRAINING', 'Tập'],
            ] as const
          ).map(([key, label]) => {
            const on = filter === key;
            return (
              <Pressable key={key} onPress={() => setFilter(key)} accessibilityRole="radio" accessibilityState={{ selected: on }} style={{ height: 40, paddingHorizontal: 16, borderRadius: 20, justifyContent: 'center', backgroundColor: on ? colors.ink : 'transparent', borderWidth: on ? 0 : 1.5, borderColor: colors.line }}>
                <Text style={{ fontFamily: fonts.semi, fontSize: 14, color: on ? colors.bg : colors.ink }}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {rows && rows.length > 0 && shown?.length === 0 ? <Text style={[s.p, { fontSize: 14 }]}>{filter === 'EVENT' ? 'Chưa có giải chạy nào.' : 'Chưa có buổi tập nào.'}</Text> : null}
      {shown?.map((row) => <RunCard key={row.result.session.id} row={row} onPress={() => setOpen(row)} />)}
      <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18, color: colors.mut }}>
        ESTIMATED: cự ly đo dọc tuyến GPX từ vị trí GPS đã khớp tuyến, không phải quãng GPS thô; có thể khác số trên đồng hồ. FILE: số đọc từ file đồng hồ bạn đã thêm.
      </Text>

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

/** One finished run in a list: name, day, distance, time, pace and its source label. */
export function RunCard({ row, onPress }: { row: Row; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ transform: [{ scale: pressed ? 0.99 : 1 }] }]}>
      <Card style={{ padding: 16, gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.display, fontSize: 19, letterSpacing: -0.2, color: colors.ink }} numberOfLines={1}>{titleOf(row.result)}</Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.mut }}>{day(row.result.session.startedAt)} · {hm(row.result.session.startedAt)}</Text>
          </View>
          <Chevron />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
          <Num value={km(row.view.distanceMeters)} unit="km" />
          <Num value={row.view.durationSeconds !== undefined ? clock(row.view.durationSeconds) : '—'} />
          <Num value={row.view.averagePaceSecondsPerKm !== undefined ? pace(row.view.averagePaceSecondsPerKm) : '—'} unit="/km" />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <KindChip info={row.result.race} />
          <Tag view={row.view} />
        </View>
      </Card>
    </Pressable>
  );
}

export function Num({ value, unit }: { value: string; unit?: string }) {
  return (
    <Text style={{ fontFamily: fonts.displayBold, fontSize: 18, color: colors.ink }}>
      {value}
      {unit ? <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.mut }}> {unit}</Text> : null}
    </Text>
  );
}

/**
 * One run: totals, the map, a column chart (taller = faster), and the table of each km.
 * Without `onDelete` it is someone else's run seen by a follower: read only.
 */
export function RunResult({ row, onBack, onDelete, busy = false, owner, all, onReload, onSignedOut }: { row: Row; onBack: () => void; onDelete?: () => void; busy?: boolean; owner?: string; all?: Row[]; onReload?: () => void; onSignedOut?: () => void }) {
  const { result, view } = row;
  const summary = view.summary;
  const planned = result.raceRoute && result.raceRoute.points.length >= 2 ? result.raceRoute.points : undefined;
  // Only the Runner's own finished runs: a friend's run is theirs to share.
  const shareInput = useMemo(() => (!owner && result.session.status === 'ENDED' ? shareInputOf(result, view, titleOf(result)) : undefined), [owner, result, view]);
  const [sharing, setSharing] = useState(false);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 48, gap: 16 }}>
      <BackButton onPress={onBack} />
      <View>
        <Text style={[s.h1, { marginBottom: 4 }]} accessibilityRole="header">{titleOf(result)}</Text>
        {!owner ? <View style={{ marginBottom: 6 }}><KindChip info={result.race} /></View> : null}
        <Text style={s.p}>{owner ? `${owner} · ` : ''}{day(result.session.startedAt)} · bắt đầu {hm(result.session.startedAt)}{view.file ? ` · ${view.sourceLabel}` : ''}</Text>
      </View>

      <View style={{ backgroundColor: colors.blk, borderRadius: 24, padding: 18, gap: 4 }}>
        <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.blkmut }}>Cự ly</Text>
        <Text style={{ fontFamily: fonts.displayBold, fontSize: 44, letterSpacing: -0.75, color: colors.onblk }}>
          {km(view.distanceMeters)}
          <Text style={{ fontFamily: fonts.body, fontSize: 15, color: colors.blkmut }}> km</Text>
        </Text>
        <View style={{ flexDirection: 'row', gap: 24, marginTop: 6 }}>
          <View>
            <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.blkmut }}>{view.timerFromDevice ? 'Thời gian (đồng hồ)' : 'Tổng thời gian'}</Text>
            <Text style={{ fontFamily: fonts.displayBold, fontSize: 24, color: colors.onblk }}>{view.durationSeconds !== undefined ? clock(view.durationSeconds) : '—'}</Text>
          </View>
          <View>
            <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.blkmut }}>Pace trung bình</Text>
            <Text style={{ fontFamily: fonts.displayBold, fontSize: 24, color: colors.onblk }}>
              {view.averagePaceSecondsPerKm !== undefined ? pace(view.averagePaceSecondsPerKm) : '—'}
              <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.blkmut }}> /km</Text>
            </Text>
          </View>
        </View>
        <View style={{ marginTop: 8, flexDirection: 'row' }}>
          <Tag view={view} onDark />
        </View>
      </View>
      {!owner && all && result.session.status === 'ENDED' ? <RunRecords row={row} all={all} /> : null}
      {!owner && all && onReload ? <AwardSection row={row} all={all} onChanged={onReload} {...(onSignedOut ? { onSignedOut } : {})} /> : null}
      {!owner && onReload && !view.file && result.session.status === 'ENDED' ? <ReplaceWithFileButton row={row} onDone={onReload} {...(onSignedOut ? { onSignedOut } : {})} /> : null}
      {shareInput ? (
        <>
          <Button title="Ảnh chia sẻ" tone="ink" onPress={() => setSharing(true)} />
          <ShareImageModal input={shareInput} open={sharing} onClose={() => setSharing(false)} />
        </>
      ) : null}

      {result.route && view.map ? (
        <View style={{ gap: 8 }}>
          <Route3DView points={result.route.points} checkpoints={result.checkpoints ?? []} run={view.map} height={380} {...(planned ? { plannedRoute: planned } : {})} />
          <Text style={{ fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.mut }}>
            {view.file
              ? `Đường xanh là đường đồng hồ ghi; mỗi mốc là cuối một km theo đồng hồ, kèm pace (xanh: nhanh nhất, đỏ: chậm nhất).${planned ? ' Xám: tuyến race đã đặt.' : ''} Cần mạng để tải bản đồ.`
              : 'Đoạn xanh là phần tuyến đã chạy; mỗi mốc là cuối một km kèm pace (xanh: nhanh nhất, đỏ: chậm nhất). Vẽ trên tuyến GPX từ tiến độ ước tính, đường GPS thô không được lưu. Cần mạng để tải bản đồ.'}
          </Text>
        </View>
      ) : null}

      <PaceChart summary={summary} />
      <PaceTable summary={summary} file={view.file} metrics={view.metrics} />
      <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18, color: colors.mut }}>
        {view.file
          ? `Số đọc từ file ${onDelete ? 'bạn đã thêm' : 'đồng hồ'}. ${view.timerFromDevice ? 'Thời gian là lúc đồng hồ chạy (không tính lúc tạm dừng); pace từng km cũng bỏ các lúc tạm dừng.' : 'File không có thời gian đồng hồ: tính từ điểm đầu tới điểm cuối.'}${view.metrics ? ' Tim: nhịp tim trung bình; Bước: nhịp chân (bước/phút). Chỉ bạn xem được, cổ động viên và HLV không thấy.' : ''}`
          : 'Tính dọc tuyến GPX từ tiến độ ước tính. Tổng thời gian tính tới lúc tới điểm xa nhất, không gồm lúc đứng chờ trước khi bấm Kết thúc. Đoạn cuối ngắn hơn 1 km tính pace theo đúng quãng thực.'}
      </Text>
      {onDelete ? <Button title={result.session.raceId ? 'Xoá race và buổi chạy' : 'Xoá buổi chạy'} tone="soft" busy={busy} onPress={onDelete} /> : null}
    </ScrollView>
  );
}
