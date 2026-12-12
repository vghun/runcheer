import { prepareSessionRoute, type PreparedRoute } from '@runcheer/geo-core';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Text } from 'react-native';
import { newRunId } from './races';
import { colors, s } from './theme';

type Ready = Extract<PreparedRoute, { status: 'READY' }>;
export type Picked = { kind: 'idle' } | { kind: 'rejected'; fileName: string; errors: string[] } | ({ kind: 'ready'; fileName: string } & Ready);

const km = (m: number) => `${(m / 1000).toFixed(2).replace('.', ',')} km`;

/** Opens the file picker and reads a GPX with geo-core (same code as the web). Undefined when cancelled. */
export async function pickGpx(): Promise<Picked | undefined> {
  const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: '*/*' });
  const asset = res.assets?.[0];
  if (res.canceled || !asset) return undefined;
  const bytes = new Uint8Array(await new File(asset.uri).arrayBuffer());
  // No DEM adapter yet: a GPX without elevation stays "no elevation data", never filled in.
  const prepared = await prepareSessionRoute(bytes, { makeId: newRunId });
  if (prepared.status === 'REJECTED') return { kind: 'rejected', fileName: asset.name, errors: prepared.errors.map((e) => e.message) };
  return { kind: 'ready', fileName: asset.name, ...prepared };
}

/** Route figures from the file (label ROUTE), or why the file was rejected. */
export function PickedSummary({ picked }: { picked: Picked }) {
  if (picked.kind === 'rejected') {
    return (
      <>
        <Text style={s.err}>File {picked.fileName} bị từ chối:</Text>
        {picked.errors.map((m, i) => <Text key={i} style={s.err}>• {m}</Text>)}
      </>
    );
  }
  if (picked.kind !== 'ready') return null;
  const elevation = picked.stats.elevation;
  return (
    <>
      <Text style={s.card}>
        <Text style={{ color: colors.text }}>{picked.fileName}{'\n'}</Text>
        <Text style={{ color: colors.muted }}>
          Cự ly {km(picked.route.totalDistanceMeters)} (từ file GPX){'\n'}
          {elevation.status === 'AVAILABLE' ? `D+ ${Math.round(elevation.gainMeters)} m · D- ${Math.round(elevation.lossMeters)} m` : elevation.status === 'UNRELIABLE' ? 'Độ cao không đáng tin, không hiển thị D+/D-' : 'Không có dữ liệu độ cao'}{'\n'}
          {picked.checkpoints.length} checkpoint
        </Text>
      </Text>
      {picked.notes.map((n, i) => <Text key={i} style={s.warn}>{n}</Text>)}
    </>
  );
}
