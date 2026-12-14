import { prepareSessionRoute, readActivityFile, type PreparedRoute } from '@runcheer/geo-core';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Pressable, Text, View } from 'react-native';
import { ProfileBars } from './elevation-profile';
import { newRunId } from './races';
import { colors, fonts, s } from './theme';
import { SourceTag } from './ui';

type Ready = Extract<PreparedRoute, { status: 'READY' }>;
export type Picked = { kind: 'idle' } | { kind: 'rejected'; fileName: string; errors: string[] } | ({ kind: 'ready'; fileName: string } & Ready);

const km = (m: number) => (m / 1000).toFixed(2).replace('.', ',');

/** Opens the file picker and reads a GPX with geo-core (same code as the web). Undefined when cancelled. */
export async function pickGpx(): Promise<Picked | undefined> {
  const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: '*/*' });
  const asset = res.assets?.[0];
  if (res.canceled || !asset) return undefined;
  const bytes = new Uint8Array(await new File(asset.uri).arrayBuffer());
  // A run already done (watch file) belongs to the history, not to a race: say where it goes.
  const read = readActivityFile(asset.name, bytes);
  if (read.kind === 'ACTIVITY') {
    const date = new Date(read.activity.startedAt).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' });
    return {
      kind: 'rejected',
      fileName: asset.name,
      errors: [`File này là buổi đã chạy ngày ${date}, ${km(read.activity.distanceMeters)} km, không phải tuyến. Để thêm vào lịch sử: trang chủ → Lịch sử race → "Thêm buổi đã chạy".`],
    };
  }
  // No DEM adapter yet: a GPX without elevation stays "no elevation data", never filled in.
  const prepared = await prepareSessionRoute(bytes, { makeId: newRunId });
  if (prepared.status === 'REJECTED') return { kind: 'rejected', fileName: asset.name, errors: prepared.errors.map((e) => e.message) };
  return { kind: 'ready', fileName: asset.name, ...prepared };
}

/** One figure of the file card. */
function Stat({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={{ fontFamily: fonts.body, fontSize: 11, color: colors.mut }}>{label}</Text>
      <Text style={{ fontFamily: fonts.display, fontSize: 22, letterSpacing: -0.7, color: colors.ink }}>
        {value}
        {unit ? <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.mut }}> {unit}</Text> : null}
      </Text>
    </View>
  );
}

/**
 * Route figures from the file (label ROUTE), or why the file was rejected. `onChange` adds "Đổi file";
 * `oldMeters` shows the distance of the route it would replace.
 */
export function PickedSummary({ picked, onChange, oldMeters }: { picked: Picked; onChange?: () => void; oldMeters?: number }) {
  if (picked.kind === 'rejected') {
    return (
      <View style={{ gap: 4, padding: 14, borderRadius: 16, backgroundColor: colors.badbg }}>
        <Text style={[s.err, { marginTop: 0 }]}>File {picked.fileName} bị từ chối:</Text>
        {picked.errors.map((m, i) => <Text key={i} style={[s.err, { marginTop: 0 }]}>• {m}</Text>)}
        {onChange ? (
          <Pressable onPress={onChange} hitSlop={8} style={{ marginTop: 6 }}>
            <Text style={s.link}>Chọn file khác</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }
  if (picked.kind !== 'ready') return null;
  const elevation = picked.stats.elevation;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ padding: 16, gap: 14, borderRadius: 22, backgroundColor: colors.sf, borderWidth: 1, borderColor: colors.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.ok }} />
          <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 13.5, color: colors.ink }} numberOfLines={1}>{picked.fileName}</Text>
          {onChange ? (
            <Pressable onPress={onChange} hitSlop={8}>
              <Text style={[s.link, { fontSize: 13 }]}>Đổi file</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Stat label="Cự ly" value={km(picked.route.totalDistanceMeters)} unit="km" />
          {elevation.status === 'AVAILABLE' ? <Stat label="D+" value={String(Math.round(elevation.gainMeters))} unit="m" /> : null}
          {elevation.status === 'AVAILABLE' ? <Stat label="D-" value={String(Math.round(elevation.lossMeters))} unit="m" /> : null}
          <Stat label="Checkpoint" value={String(picked.checkpoints.length)} />
        </View>
        {elevation.status !== 'UNAVAILABLE' ? <ProfileBars profile={elevation.profile} total={picked.route.totalDistanceMeters} height={44} /> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <SourceTag label="ROUTE" />
          <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 12, color: colors.mut }}>
            {elevation.status === 'AVAILABLE' ? 'Tính từ file GPX.' : elevation.status === 'UNRELIABLE' ? 'Độ cao không đáng tin, không hiển thị D+/D-.' : 'Không có dữ liệu độ cao.'}
            {oldMeters !== undefined ? ` Tuyến cũ ${km(oldMeters)} km.` : ''}
          </Text>
        </View>
      </View>
      {picked.notes.map((n, i) => <Text key={i} style={[s.warn, { marginTop: 0 }]}>{n}</Text>)}
    </View>
  );
}
