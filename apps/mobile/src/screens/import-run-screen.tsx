import { activityOverview, activitySourceLabel, readActivityFile, runMap, thinActivity, type ActivityOverview, type ImportPayload } from '@runcheer/geo-core';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { ApiError, importSession, listRaces, type RaceSummary } from '../api';
import { Route3DView } from '../route-3d-view';
import { clock, day, fileTagText, hm, km, pace, PaceChart, PaceTable, vnDay } from '../run-view';
import { clearAuth } from '../storage';
import { colors, fonts, s } from '../theme';
import { BackButton, Button, Card, DashedButton, Field, SourceTag } from '../ui';

type Picked =
  | { kind: 'idle' }
  | { kind: 'reading' }
  | { kind: 'course'; fileName: string }
  | { kind: 'unreadable'; fileName: string; reason: string }
  | { kind: 'ready'; fileName: string; payload: ImportPayload; overview: ActivityOverview };

interface Duplicate {
  id: string;
  startedAt: number;
  raceName?: string;
}

/**
 * "Thêm buổi đã chạy": a run recorded by a watch (Garmin, Strava file) read on the phone by geo-core, previewed,
 * then sent thinned (never the file itself). Same flow and same numbers as the web's /history/import.
 */
export function ImportRunScreen({ onBack, onSaved, onSignedOut }: { onBack: () => void; onSaved: (sessionId: string) => void | Promise<void>; onSignedOut: () => void }) {
  const [picked, setPicked] = useState<Picked>({ kind: 'idle' });
  const [races, setRaces] = useState<RaceSummary[]>([]);
  const [raceId, setRaceId] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [duplicate, setDuplicate] = useState<Duplicate>();

  useEffect(() => {
    listRaces()
      .then((r) => setRaces(r.races))
      .catch(() => setRaces([]));
  }, []);

  // Races of the same day with no run yet whose start time has passed: the run probably belongs to one of them.
  const candidates = useMemo(() => {
    if (picked.kind !== 'ready') return [];
    const d = vnDay(picked.payload.startedAt);
    const at = picked.payload.startedAt;
    return races
      .filter((r) => !r.sessionId && r.status !== 'LIVE' && r.status !== 'FINISHED' && r.scheduledStartAt <= Date.now() && vnDay(r.scheduledStartAt) === d)
      .sort((a, b) => Math.abs(a.scheduledStartAt - at) - Math.abs(b.scheduledStartAt - at));
  }, [picked, races]);

  useEffect(() => {
    setRaceId(candidates.length === 1 ? candidates[0]!.id : '');
  }, [candidates]);

  async function pick() {
    setError(undefined);
    setDuplicate(undefined);
    const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: '*/*' });
    const asset = res.assets?.[0];
    if (res.canceled || !asset) return;
    setPicked({ kind: 'reading' });
    // Let the spinner show before the (synchronous) reading starts.
    await new Promise((r) => setTimeout(r, 30));
    try {
      const bytes = new Uint8Array(await new File(asset.uri).arrayBuffer());
      const result = readActivityFile(asset.name, bytes);
      if (result.kind === 'COURSE') return setPicked({ kind: 'course', fileName: asset.name });
      if (result.kind === 'UNREADABLE') return setPicked({ kind: 'unreadable', fileName: asset.name, reason: result.reason });
      const payload = thinActivity(result.activity);
      setName(payload.name ?? `Buổi chạy ${new Date(payload.startedAt).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })}`);
      setPicked({ kind: 'ready', fileName: asset.name, payload, overview: activityOverview(payload) });
    } catch {
      setPicked({ kind: 'unreadable', fileName: asset.name, reason: 'Không đọc được file này.' });
    }
  }

  async function save(replaceSessionId?: string) {
    if (picked.kind !== 'ready') return;
    setBusy(true);
    setError(undefined);
    try {
      const { session } = await importSession({
        activity: picked.payload,
        ...(raceId ? { raceId } : name.trim() ? { name: name.trim() } : {}),
        ...(replaceSessionId ? { replaceSessionId } : {}),
      });
      await onSaved(session.id);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await clearAuth();
        return onSignedOut();
      }
      if (e instanceof ApiError && e.code === 'DUPLICATE' && e.data?.['duplicate']) setDuplicate(e.data['duplicate'] as Duplicate);
      else setError(e instanceof Error ? e.message : 'Cần mạng để thêm buổi chạy.');
    } finally {
      setBusy(false);
    }
  }

  const replace = (dup: Duplicate) =>
    Alert.alert('Thay buổi đã có?', 'Buổi đã có (cùng liên kết riêng của nó) sẽ bị xoá và thay bằng số đọc từ file này.', [
      { text: 'Giữ lại', style: 'cancel' },
      { text: 'Thay', style: 'destructive', onPress: () => void save(dup.id) },
    ]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 48, gap: 16 }} keyboardShouldPersistTaps="handled">
      <BackButton onPress={onBack} />
      <View>
        <Text style={[s.h1, { marginBottom: 4 }]} accessibilityRole="header">Thêm buổi đã chạy</Text>
        <Text style={s.p}>Chọn file buổi chạy tải từ Garmin Connect hoặc Strava. File được đọc ngay trên máy; chỉ đường chạy, thời gian, nhịp tim và nhịp chân được gửi lên.</Text>
      </View>

      {picked.kind === 'idle' || picked.kind === 'reading' ? (
        <>
          {picked.kind === 'reading' ? (
            <View style={{ alignItems: 'center', gap: 10, paddingVertical: 30 }}>
              <ActivityIndicator color={colors.ink} />
              <Text style={s.p}>Đang đọc file…</Text>
            </View>
          ) : (
            <DashedButton big onPress={() => void pick()} title="Chọn file buổi chạy" sub=".tcx · .fit · .gpx · .zip" />
          )}
          <Card style={{ padding: 16, gap: 10 }}>
            <Text style={{ fontFamily: fonts.semi, fontSize: 15, color: colors.ink }}>Lấy file ở đâu?</Text>
            <Text style={s.p}>
              <Text style={{ fontFamily: fonts.semi, color: colors.ink }}>Garmin Connect (web): </Text>mở hoạt động → biểu tượng bánh răng → "Xuất bản gốc" (.zip) hoặc "Xuất sang TCX".
            </Text>
            <Text style={s.p}>
              <Text style={{ fontFamily: fonts.semi, color: colors.ink }}>Strava (web): </Text>mở hoạt động → nút "…" → "Xuất GPX".
            </Text>
            <Text style={s.p}>Tải về rồi lưu vào ứng dụng Tệp, sau đó chọn ở đây.</Text>
          </Card>
        </>
      ) : null}

      {picked.kind === 'course' || picked.kind === 'unreadable' ? (
        <View style={{ gap: 8, padding: 16, borderRadius: 18, backgroundColor: colors.badbg }}>
          <Text style={[s.err, { marginTop: 0, fontFamily: fonts.semi }]}>
            {picked.kind === 'course' ? 'File này là tuyến, không phải buổi đã chạy' : 'Không đọc được'} · {picked.fileName}
          </Text>
          <Text style={[s.p, { color: colors.ink }]}>
            {picked.kind === 'course' ? 'File tuyến không có giờ chạy từng điểm. Dùng nó để tạo race sắp tới: trang chủ → "Tạo race".' : picked.reason}
          </Text>
          <Pressable onPress={() => void pick()} hitSlop={8}>
            <Text style={s.link}>Chọn file khác</Text>
          </Pressable>
        </View>
      ) : null}

      {picked.kind === 'ready' ? (
        <Preview
          picked={picked}
          onChange={() => void pick()}
          candidates={candidates}
          raceId={raceId}
          setRaceId={setRaceId}
          name={name}
          setName={setName}
          busy={busy}
          error={error}
          duplicate={duplicate}
          onSave={() => void save()}
          onReplace={replace}
          onOpen={(id) => void onSaved(id)}
        />
      ) : null}
    </ScrollView>
  );
}

function Preview({
  picked,
  onChange,
  candidates,
  raceId,
  setRaceId,
  name,
  setName,
  busy,
  error,
  duplicate,
  onSave,
  onReplace,
  onOpen,
}: {
  picked: Extract<Picked, { kind: 'ready' }>;
  onChange: () => void;
  candidates: RaceSummary[];
  raceId: string;
  setRaceId: (id: string) => void;
  name: string;
  setName: (v: string) => void;
  busy: boolean;
  error?: string | undefined;
  duplicate?: Duplicate | undefined;
  onSave: () => void;
  onReplace: (dup: Duplicate) => void;
  onOpen: (sessionId: string) => void;
}) {
  const { payload, overview: o } = picked;
  const label = activitySourceLabel(payload.source, payload.device);
  const hasMetrics = o.metrics.some((m) => m.avgHeartRate !== undefined || m.avgCadence !== undefined);
  const map = useMemo(() => (o.path.length >= 2 ? runMap(o.path, o.summary, o.pathDistances) : undefined), [o]);

  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 18, backgroundColor: colors.sf, borderWidth: 1, borderColor: colors.line }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.ok }} />
        <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 13.5, color: colors.ink }} numberOfLines={1}>{picked.fileName}</Text>
        <Pressable onPress={onChange} hitSlop={8}>
          <Text style={[s.link, { fontSize: 13 }]}>Đổi file</Text>
        </Pressable>
      </View>

      <View style={{ backgroundColor: colors.blk, borderRadius: 24, padding: 18, gap: 4 }}>
        <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.blkmut }}>{day(payload.startedAt)} · bắt đầu {hm(payload.startedAt)}</Text>
        <Text style={{ fontFamily: fonts.displayBold, fontSize: 44, letterSpacing: -1.5, color: colors.onblk }}>
          {km(o.distanceMeters)}
          <Text style={{ fontFamily: fonts.body, fontSize: 15, color: colors.blkmut }}> km</Text>
        </Text>
        <View style={{ flexDirection: 'row', gap: 24, marginTop: 6 }}>
          <View>
            <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.blkmut }}>{o.timerFromDevice ? 'Thời gian (đồng hồ)' : 'Tổng thời gian'}</Text>
            <Text style={{ fontFamily: fonts.displayBold, fontSize: 24, color: colors.onblk }}>{clock(o.durationSeconds)}</Text>
          </View>
          <View>
            <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.blkmut }}>Pace trung bình</Text>
            <Text style={{ fontFamily: fonts.displayBold, fontSize: 24, color: colors.onblk }}>
              {o.averagePaceSecondsPerKm !== undefined ? pace(o.averagePaceSecondsPerKm) : '—'}
              <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.blkmut }}> /km</Text>
            </Text>
          </View>
        </View>
        <View style={{ marginTop: 8, flexDirection: 'row' }}>
          <SourceTag label="FILE" text={fileTagText(label)} onDark />
        </View>
      </View>
      {payload.distanceFromPositions ? <Text style={[s.warn, { marginTop: 0 }]}>File không ghi cự ly của đồng hồ: cự ly cộng từ tọa độ, có thể lệch vài phần trăm.</Text> : null}
      {!o.timerFromDevice ? <Text style={[s.warn, { marginTop: 0 }]}>File không có thời gian đồng hồ: tính từ điểm đầu tới điểm cuối, gồm cả lúc tạm dừng.</Text> : null}

      {duplicate ? (
        <View style={{ gap: 10, padding: 16, borderRadius: 18, backgroundColor: colors.warnbg }}>
          <Text style={{ fontFamily: fonts.semi, fontSize: 15, color: colors.ink }}>Buổi này đã có trong Lịch sử</Text>
          <Text style={s.p}>
            {duplicate.raceName ? `${duplicate.raceName} · ` : ''}
            {day(duplicate.startedAt)} · bắt đầu {hm(duplicate.startedAt)}. Không thêm dòng thứ hai.
          </Text>
          <Button title="Mở buổi đã có" tone="soft" onPress={() => onOpen(duplicate.id)} />
          <Button title="Thay bằng file này" tone="ink" busy={busy} onPress={() => onReplace(duplicate)} />
        </View>
      ) : (
        <Card style={{ padding: 16, gap: 12 }}>
          {candidates.length > 0 ? (
            <View style={{ gap: 8 }}>
              <Text style={[s.label, { marginTop: 0 }]}>Gắn vào race</Text>
              {candidates.map((r) => (
                <Choice key={r.id} on={raceId === r.id} onPress={() => setRaceId(r.id)} title={r.name} sub={`xuất phát ${hm(r.scheduledStartAt)}`} />
              ))}
              <Choice on={raceId === ''} onPress={() => setRaceId('')} title="Không, tạo mục mới" />
            </View>
          ) : null}
          {raceId === '' ? <Field label="Tên buổi chạy" value={name} onChangeText={setName} maxLength={200} /> : null}
          {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
          <Button title="Thêm vào Lịch sử" busy={busy} onPress={onSave} />
        </Card>
      )}

      {map ? (
        <View style={{ gap: 8 }}>
          <Route3DView points={o.path} checkpoints={[]} run={map} height={360} />
          <Text style={{ fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.mut }}>Đường đồng hồ ghi; mỗi mốc là cuối một km theo đồng hồ, kèm pace. Cần mạng để tải bản đồ.</Text>
        </View>
      ) : (
        <Text style={[s.warn, { marginTop: 0 }]}>File không có tọa độ: không vẽ được bản đồ.</Text>
      )}
      <PaceChart summary={o.summary} />
      <PaceTable summary={o.summary} file metrics={hasMetrics ? o.metrics : undefined} />
      {hasMetrics ? <Text style={{ fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.mut }}>Tim: nhịp tim trung bình; Bước: nhịp chân (bước/phút). Chỉ bạn xem được.</Text> : null}
    </>
  );
}

function Choice({ on, onPress, title, sub }: { on: boolean; onPress: () => void; title: string; sub?: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, borderWidth: on ? 2 : 1.5, borderColor: on ? colors.ink : colors.line, backgroundColor: colors.bg }}
    >
      <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
        {on ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.ink }} /> : null}
      </View>
      <Text style={{ flex: 1, fontFamily: fonts.semi, fontSize: 15, color: colors.ink }}>
        {title}
        {sub ? <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.mut }}> {sub}</Text> : null}
      </Text>
    </Pressable>
  );
}
