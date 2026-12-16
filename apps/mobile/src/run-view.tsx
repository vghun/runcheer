import {
  activitySourceLabel,
  formatPace,
  runMap,
  runSummary,
  freeRunOverview,
  storedImportOverview,
  type KmMetrics,
  type KmSplit,
  type RunMap,
  type RunSummary,
} from '@runcheer/geo-core';
import type { ReactNode } from 'react';
import { ScrollView, Text, View } from 'react-native';
import type { getRunResult } from './api';
import { colors, fonts, s } from './theme';
import { Card } from './ui';

export type RunResultData = Awaited<ReturnType<typeof getRunResult>>;

const VN = 'Asia/Ho_Chi_Minh';
export const km = (m: number, digits = 2) => (m / 1000).toLocaleString('vi-VN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const pace = (secondsPerKm: number) => formatPace({ secondsPerKm }).replace(' /km', '');
export const day = (ms: number) => new Date(ms).toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: VN });
export const hm = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: VN });
/** YYYY-MM-DD on the Vietnamese calendar. */
export const vnDay = (ms: number) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: VN });
/** 3725 s -> "1:02:05", 312 s -> "5:12". */
export function clock(seconds: number): string {
  const t = Math.round(seconds);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** What the history shows for one run: from the app's estimated progress (ESTIMATED) or from a watch file (FILE). */
export interface RunView {
  file: boolean;
  /** "Từ Garmin · Forerunner 55" for an imported run. */
  sourceLabel?: string;
  /** A free run ("Chạy ngay"): measured by the phone's GPS, no route (label GPS). `file` is true too: drawn like a file. */
  gps?: boolean;
  /** Total time is the watch's running time (pauses left out). */
  timerFromDevice: boolean;
  distanceMeters: number;
  durationSeconds?: number;
  averagePaceSecondsPerKm?: number;
  summary: RunSummary;
  metrics?: KmMetrics[];
  map?: RunMap;
}

/** Same rules as the web's history page: geo-core works out every number. */
export function analyzeRun(result: RunResultData): RunView {
  const points = result.route?.points ?? [];
  if (result.import?.source === 'PHONE') {
    const o = freeRunOverview({
      startedAt: result.session.startedAt,
      samples: result.samples,
      distanceMeters: result.import.distanceMeters,
      ...(result.import.timerSeconds !== undefined ? { movingSeconds: result.import.timerSeconds } : {}),
    });
    return {
      file: true,
      gps: true,
      sourceLabel: activitySourceLabel('PHONE'),
      timerFromDevice: o.timerFromDevice,
      distanceMeters: o.distanceMeters,
      durationSeconds: o.durationSeconds,
      ...(o.averagePaceSecondsPerKm !== undefined ? { averagePaceSecondsPerKm: o.averagePaceSecondsPerKm } : {}),
      summary: o.summary,
      ...(points.length >= 2 ? { map: runMap(points, o.summary, result.import.routeDistances) } : {}),
    };
  }
  if (result.import) {
    const o = storedImportOverview({
      startedAt: result.session.startedAt,
      samples: result.samples,
      metrics: result.metrics ?? [],
      distanceMeters: result.import.distanceMeters,
      ...(result.import.timerSeconds !== undefined ? { timerSeconds: result.import.timerSeconds } : {}),
    });
    const hasMetrics = o.metrics.some((m) => m.avgHeartRate !== undefined || m.avgCadence !== undefined);
    return {
      file: true,
      sourceLabel: activitySourceLabel(result.import.source, result.import.device),
      timerFromDevice: o.timerFromDevice,
      distanceMeters: o.distanceMeters,
      durationSeconds: o.durationSeconds,
      ...(o.averagePaceSecondsPerKm !== undefined ? { averagePaceSecondsPerKm: o.averagePaceSecondsPerKm } : {}),
      summary: o.summary,
      ...(hasMetrics ? { metrics: o.metrics } : {}),
      ...(points.length >= 2 ? { map: runMap(points, o.summary, result.import.routeDistances) } : {}),
    };
  }
  const summary = runSummary(result.samples, result.session.startedAt);
  return {
    file: false,
    timerFromDevice: false,
    distanceMeters: summary.distanceMeters,
    ...(summary.durationSeconds !== undefined ? { durationSeconds: summary.durationSeconds } : {}),
    ...(summary.averagePace ? { averagePaceSecondsPerKm: summary.averagePace.secondsPerKm } : {}),
    summary,
    ...(points.length >= 2 ? { map: runMap(points, summary) } : {}),
  };
}

/** "FILE · Garmin · Forerunner 55" from "Từ Garmin · Forerunner 55". */
export const fileTagText = (label?: string) => `FILE${label ? ` · ${label.replace(/^Từ /, '')}` : ''}`;

/** The source tag of a run's figures: FILE (watch), GPS (free run on the phone) or ESTIMATED (along a route). */
export const runSourceTag = (view: Pick<RunView, 'file' | 'gps' | 'sourceLabel'>): { label: 'FILE' | 'GPS' | 'ESTIMATED'; text?: string } =>
  view.gps ? { label: 'GPS', text: 'GPS · điện thoại' } : view.file ? { label: 'FILE', text: fileTagText(view.sourceLabel) } : { label: 'ESTIMATED' };

const markOf = (sp: KmSplit, sum: RunSummary) => (sp.index === sum.fastestIndex ? 'fast' : sp.index === sum.slowestIndex ? 'slow' : undefined);
const th = { fontFamily: fonts.medium, fontSize: 12, color: colors.mut };

/** Columns, one per km: taller is faster (relative to this run). Gaps in the data are dashed. */
export function PaceChart({ summary, action }: { summary: RunSummary; action?: ReactNode }) {
  const known = summary.splits.filter((x) => x.pace).map((x) => x.pace!.secondsPerKm);
  const fastest = known.length ? Math.min(...known) : 0;
  const span = known.length ? Math.max(Math.max(...known) - fastest, 1) : 1;
  const H = 130;
  return (
    <Card style={{ padding: 16, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ fontFamily: fonts.semi, fontSize: 15, color: colors.ink }}>Pace từng km</Text>
        {action}
      </View>
      {summary.splits.length === 0 ? (
        <Text style={s.p}>Chưa đủ dữ liệu để vẽ biểu đồ.</Text>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: 'flex-end', gap: 10, paddingTop: 18 }}>
          {summary.splits.map((sp) => {
            const mark = markOf(sp, summary);
            const h = sp.pace ? (H - 10) * (1 - ((sp.pace.secondsPerKm - fastest) / span) * 0.7) : 22;
            return (
              <View key={sp.index} style={{ width: 38, alignItems: 'center', gap: 6 }}>
                <Text style={{ fontFamily: fonts.semi, fontSize: 10.5, color: colors.ink }}>{sp.pace ? pace(sp.pace.secondsPerKm) : sp.status === 'SKIPPED' ? 'bỏ qua' : '?'}</Text>
                <View
                  style={{
                    width: 30,
                    height: h,
                    borderRadius: 8,
                    backgroundColor: !sp.pace ? 'transparent' : mark === 'fast' ? colors.ac : mark === 'slow' ? colors.bad : colors.ink,
                    borderWidth: !sp.pace || mark === 'fast' ? 1.5 : 0,
                    borderStyle: !sp.pace ? 'dashed' : 'solid',
                    borderColor: !sp.pace ? (sp.status === 'SKIPPED' ? colors.bad : colors.mut) : colors.ink,
                    opacity: sp.partial ? 0.45 : 1,
                  }}
                />
                <Text style={{ fontFamily: fonts.medium, fontSize: 10.5, color: colors.mut }}>{sp.partial ? `${km(sp.toMeters - sp.fromMeters)}` : `KM ${sp.index}`}</Text>
              </View>
            );
          })}
        </ScrollView>
      )}
    </Card>
  );
}

/** Time and pace of each km; heart rate and cadence (owner only) when the file had them. */
export function PaceTable({ summary, file, metrics }: { summary: RunSummary; file: boolean; metrics?: KmMetrics[] | undefined }) {
  const byKm = new Map((metrics ?? []).map((m) => [m.index, m]));
  const hasHr = (metrics ?? []).some((m) => m.avgHeartRate !== undefined);
  const hasCad = (metrics ?? []).some((m) => m.avgCadence !== undefined);
  return (
    <Card style={{ paddingHorizontal: 16, paddingVertical: 6 }}>
      <View style={{ flexDirection: 'row', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line }}>
        <Text style={[th, { width: 56 }]}>Km</Text>
        <Text style={[th, { flex: 1 }]}>Thời gian</Text>
        <Text style={[th, { width: 76, textAlign: 'right' }]}>Pace</Text>
        {hasHr ? <Text style={[th, { width: 48, textAlign: 'right' }]}>Tim</Text> : null}
        {hasCad ? <Text style={[th, { width: 48, textAlign: 'right' }]}>Bước</Text> : null}
      </View>
      {summary.splits.map((sp) => {
        const mark = markOf(sp, summary);
        const m = byKm.get(sp.index);
        return (
          <View key={sp.index} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.line, borderLeftWidth: mark ? 4 : 0, borderLeftColor: mark === 'fast' ? colors.ac : colors.bad, paddingLeft: mark ? 8 : 0 }}>
            <View style={{ width: mark ? 48 : 56 }}>
              <Text style={{ fontFamily: fonts.displayBold, fontSize: 16, color: colors.ink }}>{sp.index}</Text>
              {sp.partial ? <Text style={{ fontFamily: fonts.body, fontSize: 11, color: colors.mut }}>{km(sp.toMeters - sp.fromMeters)} km</Text> : null}
            </View>
            {sp.status === 'OK' && sp.pace && sp.seconds !== undefined ? (
              <>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: fonts.body, fontSize: 14, color: colors.ink }}>{clock(sp.seconds)}</Text>
                  {mark ? <Text style={{ fontFamily: fonts.semi, fontSize: 11, color: mark === 'fast' ? colors.acTx : colors.bad }}>{mark === 'fast' ? 'Nhanh nhất' : 'Chậm nhất'}</Text> : null}
                </View>
                <Text style={{ width: 76, textAlign: 'right', fontFamily: fonts.displayBold, fontSize: 16, color: colors.ink }}>
                  {pace(sp.pace.secondsPerKm)}
                  <Text style={{ fontFamily: fonts.body, fontSize: 11, color: colors.mut }}> /km</Text>
                </Text>
              </>
            ) : (
              <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 13, color: sp.status === 'SKIPPED' ? colors.bad : colors.mut }}>{sp.status === 'SKIPPED' ? 'Có đoạn bỏ qua (không chạy qua)' : `Không đủ dữ liệu (${file ? 'file thiếu điểm' : 'mất GPS'})`}</Text>
            )}
            {hasHr ? <Text style={{ width: 48, textAlign: 'right', fontFamily: fonts.body, fontSize: 14, color: colors.ink }}>{m?.avgHeartRate ?? '—'}</Text> : null}
            {hasCad ? <Text style={{ width: 48, textAlign: 'right', fontFamily: fonts.body, fontSize: 14, color: colors.ink }}>{m?.avgCadence ?? '—'}</Text> : null}
          </View>
        );
      })}
    </Card>
  );
}
