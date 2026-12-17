import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { ApiError, listRaceSignatures, orderRaceSignatures, setSignatureHidden, type RunnerSignature, type Stroke } from './api';
import { colors, fonts, s } from './theme';
import { Card } from './ui';

/** Width / height of the signing box (geo-core SIGNATURE_ASPECT). */
const ASPECT = 2;
/** A fine pen, as on the certificate (thinner since 17/12/2026). */
const PEN = 1.3;

/**
 * A handwritten signature drawn with plain Views (one rotated bar per segment), so no native drawing package is
 * needed. Points are 0..1 of the signing box.
 */
export function StrokeThumb({ strokes, width, color = colors.ink, faded }: { strokes: Stroke[]; width: number; color?: string; faded?: boolean }) {
  const height = width / ASPECT;
  const pad = 4;
  const w = width - pad * 2;
  const h = height - pad * 2;
  const bars: Array<{ key: string; left: number; top: number; len: number; angle: number }> = [];
  strokes.forEach((stroke, si) => {
    if (stroke.length === 1) {
      const [x, y] = stroke[0]!;
      bars.push({ key: `${si}`, left: pad + x * w - PEN / 2, top: pad + y * h - PEN / 2, len: PEN, angle: 0 });
      return;
    }
    for (let i = 1; i < stroke.length; i++) {
      const [x1, y1] = stroke[i - 1]!;
      const [x2, y2] = stroke[i]!;
      const ax = pad + x1 * w;
      const ay = pad + y1 * h;
      const bx = pad + x2 * w;
      const by = pad + y2 * h;
      // Each bar is a little longer than its segment so the joins have no gaps.
      const len = Math.hypot(bx - ax, by - ay) + PEN * 0.8;
      bars.push({ key: `${si}-${i}`, left: (ax + bx) / 2 - len / 2, top: (ay + by) / 2 - PEN / 2, len, angle: Math.atan2(by - ay, bx - ax) });
    }
  });
  return (
    <View style={{ width, height, opacity: faded ? 0.35 : 1 }} accessible accessibilityLabel="Chữ ký viết tay">
      {bars.map((b) => (
        <View
          key={b.key}
          style={{ position: 'absolute', left: b.left, top: b.top, width: b.len, height: PEN, borderRadius: PEN / 2, backgroundColor: color, transform: [{ rotate: `${b.angle}rad` }] }}
        />
      ))}
    </View>
  );
}

function Small({ title, onPress, disabled, label }: { title: string; onPress: () => void; disabled?: boolean; label?: string }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      hitSlop={4}
      style={({ pressed }) => ({ minWidth: 38, height: 34, paddingHorizontal: 10, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? colors.line : colors.sf2, opacity: disabled ? 0.35 : 1 })}
    >
      <Text style={{ fontFamily: fonts.semi, fontSize: 13, color: colors.ink }}>{title}</Text>
    </Pressable>
  );
}

/**
 * The supporters' handwritten wishes for a race's award: hide or show each, and move them up or down (the order is
 * cell 1, 2, 3… on the award). Needs a network; nothing is kept on the phone.
 */
export function SignaturesPanel({ raceId, onChange, onSignedOut }: { raceId: string; onChange?: (list: RunnerSignature[]) => void; onSignedOut?: () => void }) {
  const [list, setList] = useState<RunnerSignature[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const apply = useCallback(
    (next: RunnerSignature[]) => {
      setList(next);
      onChange?.(next);
    },
    [onChange],
  );

  const fail = (e: unknown) => {
    if (e instanceof ApiError && e.status === 401) return onSignedOut?.();
    setError(e instanceof Error ? e.message : 'Không lưu được. Cần mạng.');
  };

  useEffect(() => {
    listRaceSignatures(raceId)
      .then((r) => apply(r.signatures))
      .catch((e: unknown) => {
        setList([]);
        fail(e);
      });
  }, [raceId]);

  const toggle = async (sig: RunnerSignature) => {
    if (!list) return;
    setBusy(true);
    setError(undefined);
    try {
      const r = await setSignatureHidden(sig.id, !sig.hidden);
      apply(list.map((x) => (x.id === sig.id ? r.signature : x)));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const move = async (i: number, dir: -1 | 1) => {
    if (!list) return;
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j]!, next[i]!];
    const before = list;
    apply(next);
    setBusy(true);
    setError(undefined);
    try {
      const r = await orderRaceSignatures(raceId, next.map((x) => x.id));
      apply(r.signatures);
    } catch (e) {
      apply(before);
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  if (!list) return <ActivityIndicator color={colors.ink} />;
  let cell = 0;
  return (
    <View style={{ gap: 10 }}>
      {list.length === 0 ? (
        <Text style={[s.p, { fontSize: 14 }]}>Chưa có ai ký. Gửi liên kết cổ vũ của giải cho người thân: họ gõ lời chúc và ký tay ngay trên trang đó.</Text>
      ) : (
        <Card>
          {list.map((sig, i) => {
            const n = sig.hidden ? undefined : ++cell;
            return (
              <View key={sig.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 12, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: colors.line }}>
                <Text style={{ width: 22, fontFamily: fonts.display, fontSize: 15, color: sig.hidden ? colors.mut : colors.ink }}>{n ?? '–'}</Text>
                <View style={{ flex: 1, minWidth: 0, borderRadius: 10, backgroundColor: colors.bg, paddingVertical: 4, opacity: sig.hidden ? 0.35 : 1 }}>
                  {sig.text ? (
                    <Text numberOfLines={2} style={{ paddingHorizontal: 8, fontFamily: fonts.body, fontStyle: 'italic', fontSize: 14, lineHeight: 19, color: colors.ink }}>
                      {sig.text}
                    </Text>
                  ) : null}
                  {sig.strokes.length > 0 ? <StrokeThumb strokes={sig.strokes} width={112} /> : null}
                </View>
                <Small title="↑" label="Lên trên" disabled={busy || i === 0} onPress={() => void move(i, -1)} />
                <Small title="↓" label="Xuống dưới" disabled={busy || i === list.length - 1} onPress={() => void move(i, 1)} />
                <Small title={sig.hidden ? 'Hiện' : 'Ẩn'} disabled={busy} onPress={() => void toggle(sig)} />
              </View>
            );
          })}
        </Card>
      )}
      {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
      {list.length > 0 ? (
        <Text style={{ fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.mut }}>
          Số là ô trên chứng nhận (tối đa 6 ô, còn lại thành "và N người khác"). Lời chúc gõ chữ in bằng kiểu chữ người gửi chọn. Mục ẩn không in lên chứng nhận. Không có tên hay email người ký.
        </Text>
      ) : null}
    </View>
  );
}
