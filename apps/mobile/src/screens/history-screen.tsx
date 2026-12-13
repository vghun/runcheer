import { DEFAULT_RACE_START_CONFIG, formatPace, runMap, runSummary, type KmSplit, type RunSummary } from '@runcheer/geo-core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { ApiError, deleteRace, deleteSession, getRunResult, listRaces, listSessions, type RaceSummary, type SessionSummary } from '../api';
import { loadRaces } from '../races';
import { Route3DView } from '../route-3d-view';
import { clearAuth } from '../storage';
import { colors, fonts, s } from '../theme';
import { BackButton, Button, Card, Chevron, SourceTag } from '../ui';

type Result = Awaited<ReturnType<typeof getRunResult>>;
interface Row {
  result: Result;
  summary: RunSummary;
}

const VN = 'Asia/Ho_Chi_Minh';
const km = (m: number, digits = 2) => (m / 1000).toLocaleString('vi-VN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const pace = (secondsPerKm: number) => formatPace({ secondsPerKm }).replace(' /km', '');
const day = (ms: number) => new Date(ms).toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: VN });
const hm = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: VN });
/** 3725 s -> "1:02:05", 312 s -> "5:12". */
function clock(seconds: number): string {
  const t = Math.round(seconds);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
const titleOf = (r: Result) => r.session.raceName ?? r.routeName ?? 'Buổi chạy';

/** Race history: finished runs, newest first; tap one for its result. */
export function HistoryScreen({ onBack, onSignedOut }: { onBack: () => void; onSignedOut: () => void }) {
  const [rows, setRows] = useState<Row[]>();
  const [error, setError] = useState<string>();
  const [open, setOpen] = useState<Row>();
  /** Races whose day passed without a run (same rule as the web's "Đã qua"). */
  const [missed, setMissed] = useState<RaceSummary[]>([]);
  const [busy, setBusy] = useState(false);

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
      setRows(results.map((result) => ({ result, summary: runSummary(result.samples, result.session.startedAt) })));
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

  if (open)
    return (
      <RunResult
        row={open}
        busy={busy}
        onBack={() => setOpen(undefined)}
        onDelete={() => remove({ kind: 'run', session: open.result.session, title: titleOf(open.result) }, () => setOpen(undefined))}
      />
    );

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 48, gap: 16 }}>
      <BackButton onPress={onBack} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text style={[s.h1, { marginBottom: 0, flex: 1 }]} accessibilityRole="header">Lịch sử race</Text>
        <SourceTag label="ESTIMATED" />
      </View>
      {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
      {!rows && !error ? <ActivityIndicator color={colors.ink} /> : null}
      {rows && rows.length === 0 ? (
        <Text style={[s.p, { padding: 18, borderRadius: 20, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.line }]}>Chưa có buổi chạy nào kết thúc. Kết quả sẽ hiện ở đây sau mỗi race.</Text>
      ) : null}
      {rows?.map((row) => (
        <Pressable key={row.result.session.id} onPress={() => setOpen(row)} accessibilityRole="button" style={({ pressed }) => [{ transform: [{ scale: pressed ? 0.99 : 1 }] }]}>
          <Card style={{ padding: 16, gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: fonts.display, fontSize: 19, letterSpacing: -0.4, color: colors.ink }} numberOfLines={1}>{titleOf(row.result)}</Text>
                <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.mut }}>{day(row.result.session.startedAt)} · {hm(row.result.session.startedAt)}</Text>
              </View>
              <Chevron />
            </View>
            <View style={{ flexDirection: 'row', gap: 18 }}>
              <Num value={km(row.summary.distanceMeters)} unit="km" />
              <Num value={row.summary.durationSeconds !== undefined ? clock(row.summary.durationSeconds) : '—'} />
              <Num value={row.summary.averagePace ? pace(row.summary.averagePace.secondsPerKm) : '—'} unit="/km" />
            </View>
          </Card>
        </Pressable>
      ))}
      <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18, color: colors.mut }}>
        Cự ly đo dọc tuyến GPX từ vị trí GPS đã khớp tuyến, không phải quãng GPS thô; có thể khác số trên đồng hồ.
      </Text>

      {missed.length > 0 ? (
        <View style={{ gap: 8, marginTop: 8 }}>
          <Text style={{ fontFamily: fonts.display, fontSize: 21, letterSpacing: -0.5, color: colors.ink }}>Race đã qua, không chạy</Text>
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

function Num({ value, unit }: { value: string; unit?: string }) {
  return (
    <Text style={{ fontFamily: fonts.displayBold, fontSize: 18, color: colors.ink }}>
      {value}
      {unit ? <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.mut }}> {unit}</Text> : null}
    </Text>
  );
}

const markOf = (sp: KmSplit, sum: RunSummary) => (sp.index === sum.fastestIndex ? 'fast' : sp.index === sum.slowestIndex ? 'slow' : undefined);

/** One run: totals, a column chart (taller = faster), and the table of each km. */
function RunResult({ row, onBack, onDelete, busy }: { row: Row; onBack: () => void; onDelete: () => void; busy: boolean }) {
  const { result, summary } = row;
  const known = summary.splits.filter((x) => x.pace).map((x) => x.pace!.secondsPerKm);
  const fastest = known.length ? Math.min(...known) : 0;
  const span = known.length ? Math.max(Math.max(...known) - fastest, 1) : 1;
  const H = 130;
  const map = useMemo(() => (result.route && result.route.points.length >= 2 ? runMap(result.route.points, summary) : undefined), [result, summary]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 48, gap: 16 }}>
      <BackButton onPress={onBack} />
      <View>
        <Text style={[s.h1, { marginBottom: 4 }]} accessibilityRole="header">{titleOf(result)}</Text>
        <Text style={s.p}>{day(result.session.startedAt)} · bắt đầu {hm(result.session.startedAt)}</Text>
      </View>

      <View style={{ backgroundColor: colors.blk, borderRadius: 24, padding: 18, gap: 4 }}>
        <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.blkmut }}>Cự ly</Text>
        <Text style={{ fontFamily: fonts.displayBold, fontSize: 44, letterSpacing: -1.5, color: colors.onblk }}>
          {km(summary.distanceMeters)}
          <Text style={{ fontFamily: fonts.body, fontSize: 15, color: colors.blkmut }}> km</Text>
        </Text>
        <View style={{ flexDirection: 'row', gap: 24, marginTop: 6 }}>
          <View>
            <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.blkmut }}>Tổng thời gian</Text>
            <Text style={{ fontFamily: fonts.displayBold, fontSize: 24, color: colors.onblk }}>{summary.durationSeconds !== undefined ? clock(summary.durationSeconds) : '—'}</Text>
          </View>
          <View>
            <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.blkmut }}>Pace trung bình</Text>
            <Text style={{ fontFamily: fonts.displayBold, fontSize: 24, color: colors.onblk }}>
              {summary.averagePace ? pace(summary.averagePace.secondsPerKm) : '—'}
              <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.blkmut }}> /km</Text>
            </Text>
          </View>
        </View>
        <View style={{ marginTop: 8, flexDirection: 'row' }}>
          <SourceTag label="ESTIMATED" onDark />
        </View>
      </View>

      {result.route && map ? (
        <View style={{ gap: 8 }}>
          <Route3DView points={result.route.points} checkpoints={result.checkpoints ?? []} run={map} height={380} />
          <Text style={{ fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.mut }}>
            Đoạn xanh là phần tuyến đã chạy; mỗi mốc là cuối một km kèm pace (xanh: nhanh nhất, đỏ: chậm nhất). Vẽ trên tuyến GPX từ tiến độ ước tính, đường GPS thô không được lưu. Cần mạng để tải bản đồ.
          </Text>
        </View>
      ) : null}

      <Card style={{ padding: 16, gap: 10 }}>
        <Text style={{ fontFamily: fonts.semi, fontSize: 15, color: colors.ink }}>Biểu đồ pace</Text>
        {summary.splits.length === 0 ? (
          <Text style={s.p}>Chưa đủ dữ liệu để vẽ biểu đồ.</Text>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: 'flex-end', gap: 10, paddingTop: 18 }}>
            {summary.splits.map((sp) => {
              const mark = markOf(sp, summary);
              const h = sp.pace ? (H - 10) * (1 - ((sp.pace.secondsPerKm - fastest) / span) * 0.7) : 22;
              return (
                <View key={sp.index} style={{ width: 38, alignItems: 'center', gap: 6 }}>
                  <Text style={{ fontFamily: fonts.semi, fontSize: 10.5, color: colors.ink }}>{sp.pace ? pace(sp.pace.secondsPerKm) : '?'}</Text>
                  <View
                    style={{
                      width: 30,
                      height: h,
                      borderRadius: 8,
                      backgroundColor: !sp.pace ? 'transparent' : mark === 'fast' ? colors.ac : mark === 'slow' ? colors.bad : colors.ink,
                      borderWidth: !sp.pace || mark === 'fast' ? 1.5 : 0,
                      borderStyle: !sp.pace ? 'dashed' : 'solid',
                      borderColor: !sp.pace ? colors.mut : colors.ink,
                      opacity: sp.partial ? 0.45 : 1,
                    }}
                  />
                  <Text style={{ fontFamily: fonts.medium, fontSize: 10.5, color: colors.mut }}>{sp.partial ? `${km(sp.toMeters - sp.fromMeters)}` : `KM ${sp.index}`}</Text>
                </View>
              );
            })}
          </ScrollView>
        )}
        <Text style={{ fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.mut }}>Cột cao hơn là km nhanh hơn. Xanh: nhanh nhất, đỏ: chậm nhất, viền đứt: không đủ dữ liệu.</Text>
      </Card>

      <Card style={{ paddingHorizontal: 16, paddingVertical: 6 }}>
        <View style={{ flexDirection: 'row', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line }}>
          <Text style={[th, { width: 64 }]}>Km</Text>
          <Text style={[th, { flex: 1 }]}>Thời gian</Text>
          <Text style={[th, { width: 90, textAlign: 'right' }]}>Pace</Text>
        </View>
        {summary.splits.map((sp) => {
          const mark = markOf(sp, summary);
          return (
            <View key={sp.index} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.line, borderLeftWidth: mark ? 4 : 0, borderLeftColor: mark === 'fast' ? colors.ac : colors.bad, paddingLeft: mark ? 8 : 0 }}>
              <View style={{ width: mark ? 56 : 64 }}>
                <Text style={{ fontFamily: fonts.displayBold, fontSize: 16, color: colors.ink }}>{sp.index}</Text>
                {sp.partial ? <Text style={{ fontFamily: fonts.body, fontSize: 11, color: colors.mut }}>{km(sp.toMeters - sp.fromMeters)} km</Text> : null}
              </View>
              {sp.status === 'OK' && sp.pace && sp.seconds !== undefined ? (
                <>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: fonts.body, fontSize: 14, color: colors.ink }}>{clock(sp.seconds)}</Text>
                    {mark ? <Text style={{ fontFamily: fonts.semi, fontSize: 11, color: mark === 'fast' ? colors.acTx : colors.bad }}>{mark === 'fast' ? 'Nhanh nhất' : 'Chậm nhất'}</Text> : null}
                  </View>
                  <Text style={{ width: 90, textAlign: 'right', fontFamily: fonts.displayBold, fontSize: 16, color: colors.ink }}>
                    {pace(sp.pace.secondsPerKm)}
                    <Text style={{ fontFamily: fonts.body, fontSize: 11, color: colors.mut }}> /km</Text>
                  </Text>
                </>
              ) : (
                <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 13, color: colors.mut }}>Không đủ dữ liệu (mất GPS)</Text>
              )}
            </View>
          );
        })}
      </Card>
      <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18, color: colors.mut }}>
        Tính dọc tuyến GPX từ tiến độ ước tính. Tổng thời gian tính tới lúc tới điểm xa nhất, không gồm lúc đứng chờ trước khi bấm Kết thúc. Đoạn cuối ngắn hơn 1 km tính pace theo đúng quãng thực.
      </Text>
      <Button title={result.session.raceId ? 'Xoá race và buổi chạy' : 'Xoá buổi chạy'} tone="soft" busy={busy} onPress={onDelete} />
    </ScrollView>
  );
}

const th = { fontFamily: fonts.medium, fontSize: 12, color: colors.mut };
