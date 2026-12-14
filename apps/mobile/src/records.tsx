import { newRecordsOf, personalRecords, publicRouteRange, RECORD_KEYS, RECORD_LABEL, recordTime, type Effort, type RecordKey, type RecordRun } from '@runcheer/geo-core';
import { useMemo, useState } from 'react';
import { Linking, Pressable, Share, Switch, Text, View } from 'react-native';
import { createCertificate, type CertificateKind } from './api';
import { day, km, type RunResultData, type RunView } from './run-view';
import { colors, fonts } from './theme';
import { Button, Card, Sheet } from './ui';

/**
 * Personal records and certificates on the phone, worked out by geo-core like the web (apps/web/app/runner/records.tsx).
 * The certificate image is drawn and saved on its web page; revoking or renewing a link is done on the web too.
 */
export type RunRow = { result: RunResultData; view: RunView };

/** Proposed: the public route leaves out this much at each end. */
const TRIM_METERS = 300;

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

function publicRangeOf({ result, view }: RunRow) {
  const points = result.route?.points ?? [];
  if (view.file) {
    const d = result.import?.routeDistances;
    return publicRouteRange(points, { meters: TRIM_METERS, ...(d && d.length === points.length ? { distances: d } : {}) });
  }
  return publicRouteRange(points, { meters: TRIM_METERS, coveredMeters: view.distanceMeters });
}

export const effortValue = (e: Effort) => (e.key === 'LONGEST' ? `${km(e.meters)} km` : e.seconds !== undefined ? recordTime(e.seconds) : '—');
const heading = (kind: CertificateKind, key?: RecordKey) => (kind === 'PR' ? `Kỷ lục cá nhân · ${key ? RECORD_LABEL[key] : ''}` : kind === 'RACE' ? 'Hoàn thành race' : 'Chứng nhận buổi chạy');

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

/** On a run's result: the records it set, and issuing a certificate (shared as a link to its web page). */
export function RunRecords({ row, all }: { row: RunRow; all: RunRow[] }) {
  const fresh = useMemo(() => {
    const runs = all.map(recordRunOf);
    const me = runs.find((r) => r.sessionId === row.result.session.id) ?? recordRunOf(row);
    return newRecordsOf(me, runs);
  }, [all, row]);
  const choices: Array<{ kind: CertificateKind; effortKey?: RecordKey }> = [
    ...fresh.map((r) => ({ kind: 'PR' as const, effortKey: r.effort.key })),
    ...(row.result.session.raceId ? [{ kind: 'RACE' as const }] : []),
    { kind: 'RUN' },
  ];
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState(0);
  const [signatures, setSignatures] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [url, setUrl] = useState<string>();
  const range = useMemo(() => publicRangeOf(row), [row]);

  const issue = async () => {
    const c = choices[choice]!;
    setBusy(true);
    setError(undefined);
    try {
      const r = await createCertificate(row.result.session.id, { kind: c.kind, ...(c.effortKey ? { effortKey: c.effortKey } : {}), withSignatures: signatures, ...(range ? { route: range } : {}) });
      setUrl(r.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tạo được chứng nhận. Cần mạng.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {fresh.length > 0 ? (
        <View style={{ backgroundColor: colors.ac, borderRadius: 20, padding: 16, gap: 4 }}>
          <Text style={{ fontFamily: fonts.displayBold, fontSize: 18, color: colors.ink }}>{fresh.length === 1 ? 'Kỷ lục mới!' : `${fresh.length} kỷ lục mới!`}</Text>
          {fresh.map((r) => (
            <Text key={r.effort.key} style={{ fontFamily: fonts.body, fontSize: 14, color: colors.ink }}>
              {RECORD_LABEL[r.effort.key]}: <Text style={{ fontFamily: fonts.semi }}>{effortValue(r.effort)}</Text>
              {r.previous ? ` (trước: ${effortValue(r.previous)})` : ' (lần đầu đạt cự ly này)'}
            </Text>
          ))}
        </View>
      ) : null}
      <Button title="Tạo chứng nhận" tone="soft" onPress={() => { setUrl(undefined); setError(undefined); setOpen(true); }} />
      <Sheet open={open} onClose={() => setOpen(false)} title="Chứng nhận">
        {!url ? (
          <>
            <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.mut }}>Chứng nhận cho</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {choices.map((c, i) => (
                <Pressable
                  key={`${c.kind}-${c.effortKey ?? ''}`}
                  onPress={() => setChoice(i)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: i === choice }}
                  style={{ minHeight: 42, paddingHorizontal: 14, borderRadius: 13, justifyContent: 'center', backgroundColor: i === choice ? colors.ink : colors.sf, borderWidth: i === choice ? 0 : 1.5, borderColor: colors.line }}
                >
                  <Text style={{ fontFamily: fonts.semi, fontSize: 14, color: i === choice ? colors.bg : colors.ink }}>{heading(c.kind, c.effortKey)}</Text>
                </Pressable>
              ))}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Switch value={signatures} onValueChange={setSignatures} />
              <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 14, color: colors.ink }}>In tên những người đã gửi lời cổ vũ (như chữ ký)</Text>
            </View>
            <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18, color: colors.mut }}>
              Ai có link đều xem được: tên hiển thị của bạn, số liệu buổi chạy, {range ? 'đường chạy đã cắt 300 m hai đầu' : 'không có đường chạy (quá ngắn sau khi cắt 300 m hai đầu)'}
              {signatures ? ' và tên người cổ vũ (không có nội dung lời nhắn)' : ''}. Không có email, nhịp tim. Thu hồi được trên web (Lịch sử › Kỷ lục).
            </Text>
            {error ? <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.bad }}>{error}</Text> : null}
            <Button title="Tạo chứng nhận" busy={busy} onPress={() => void issue()} />
          </>
        ) : (
          <>
            <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.ink }}>
              Đã tạo chứng nhận. Gửi link cho người thân, hoặc mở để xem và lưu ảnh. Link chỉ hiện lần này; cần link mới thì vào web, Lịch sử › Kỷ lục, "Tạo lại link".
            </Text>
            <Text selectable style={{ fontFamily: fonts.body, fontSize: 13, color: colors.mut }}>{url}</Text>
            <Button title="Gửi link" onPress={() => void Share.share({ message: url, url })} />
            <Button title="Mở chứng nhận" tone="soft" onPress={() => void Linking.openURL(url)} />
          </>
        )}
      </Sheet>
    </>
  );
}

