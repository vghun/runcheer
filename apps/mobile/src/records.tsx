import { newRecordsOf, personalRecords, RECORD_KEYS, RECORD_LABEL, recordTime, type Effort, type RecordRun } from '@runcheer/geo-core';
import { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { day, km, type RunResultData, type RunView } from './run-view';
import { colors, fonts } from './theme';
import { Card } from './ui';

/**
 * Personal records on the phone, worked out by geo-core like the web (apps/web/app/runner/records.tsx).
 */
export type RunRow = { result: RunResultData; view: RunView };

export function recordRunOf({ result, view }: RunRow): RecordRun {
  return {
    sessionId: result.session.id,
    startedAt: result.session.startedAt,
    source: view.file ? 'FILE' : 'ESTIMATED',
    ...(view.sourceLabel ? { sourceLabel: view.sourceLabel } : {}),
    samples: result.samples,
    distanceMeters: view.distanceMeters,
    ...(view.durationSeconds !== undefined ? { durationSeconds: view.durationSeconds } : {}),
    ...(result.import?.timerSeconds !== undefined ? { timerSeconds: result.import.timerSeconds } : {}),
  };
}

export const effortValue = (e: Effort) => (e.key === 'LONGEST' ? `${km(e.meters)} km` : e.seconds !== undefined ? recordTime(e.seconds) : '—');

/** "Kỷ lục" on the history screen: the best of each distance, tap to open the run. */
export function RecordsCard({ rows, onOpen }: { rows: RunRow[]; onOpen: (row: RunRow) => void }) {
  const records = useMemo(() => personalRecords(rows.map(recordRunOf)), [rows]);
  const byId = useMemo(() => new Map(rows.map((r) => [r.result.session.id, r])), [rows]);
  if (!rows.length) return null;
  return (
    <Card style={{ padding: 16, gap: 10 }}>
      <Text style={{ fontFamily: fonts.display, fontSize: 21, letterSpacing: -0.25, color: colors.ink }}>Kỷ lục</Text>
      {RECORD_KEYS.map((key) => {
        const e = records[key];
        const row = e && byId.get(e.sessionId);
        return (
          <Pressable key={key} disabled={!row} onPress={() => row && onOpen(row)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 }}>
            <Text style={{ width: 104, fontFamily: fonts.semi, fontSize: 14, color: e ? colors.ink : colors.mut }}>{RECORD_LABEL[key]}</Text>
            {e ? (
              <>
                <Text style={{ fontFamily: fonts.displayBold, fontSize: 18, color: colors.ink }}>{effortValue(e)}</Text>
                <Text style={{ flex: 1, textAlign: 'right', fontFamily: fonts.body, fontSize: 12, color: colors.mut }} numberOfLines={1}>
                  {day(e.startedAt)} · {e.source === 'FILE' ? 'FILE' : 'ESTIMATED'}
                </Text>
              </>
            ) : (
              <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 13, color: colors.mut }}>{key === 'LONGEST' ? 'Chưa có' : 'Chưa có buổi đủ cự ly'}</Text>
            )}
          </Pressable>
        );
      })}
      <Text style={{ fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.mut }}>
        Tính từ mọi buổi đã chạy (FILE và ESTIMATED); đoạn nhanh nhất trong buổi dài cũng được tính. Không tính đoạn mất dữ liệu, lúc tạm dừng và đoạn nhanh hơn 2:00 /km.
      </Text>
    </Card>
  );
}

/** The records a run set, compared with the runs before it. */
export function freshRecordsOf(row: RunRow, all: RunRow[]) {
  const runs = all.map(recordRunOf);
  const me = runs.find((r) => r.sessionId === row.result.session.id) ?? recordRunOf(row);
  return newRecordsOf(me, runs);
}

/**
 * On a run's result: the records it set. No certificate of their own (owner's decision 14/12/2026): new records
 * set in a race are printed on its award.
 */
export function RunRecords({ row, all }: { row: RunRow; all: RunRow[] }) {
  const fresh = useMemo(() => freshRecordsOf(row, all), [all, row]);
  if (fresh.length === 0) return null;
  return (
    <View style={{ backgroundColor: colors.ac, borderRadius: 20, padding: 16, gap: 4 }}>
      <Text style={{ fontFamily: fonts.displayBold, fontSize: 18, color: colors.ink }}>{fresh.length === 1 ? 'Kỷ lục mới!' : `${fresh.length} kỷ lục mới!`}</Text>
      {fresh.map((r) => (
        <Text key={r.effort.key} style={{ fontFamily: fonts.body, fontSize: 14, color: colors.ink }}>
          {RECORD_LABEL[r.effort.key]}: <Text style={{ fontFamily: fonts.semi }}>{effortValue(r.effort)}</Text>
          {r.previous ? ` (trước: ${effortValue(r.previous)})` : ' (lần đầu đạt cự ly này)'}
        </Text>
      ))}
    </View>
  );
}
