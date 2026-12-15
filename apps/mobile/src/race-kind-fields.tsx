import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { RaceKindInfo } from './api';
import { BIB_MAX, EVENT_DISTANCES, emptyDraft, kindBody, kindLabel, type KindDraft } from './race-kind';
import { colors, fonts, s } from './theme';
import { Button, Field } from './ui';

/** "Giải chạy · 21K · BIB 1234" / "Tập" as a small chip; nothing for an unclassified race. */
export function KindChip({ info, onDark }: { info: RaceKindInfo | undefined; onDark?: boolean }) {
  const label = kindLabel(info);
  if (!label) return null;
  const event = info?.kind === 'EVENT';
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        paddingHorizontal: 9,
        paddingVertical: 4,
        borderRadius: 10,
        backgroundColor: event ? colors.ink : 'transparent',
        borderWidth: event ? 0 : 1,
        borderColor: onDark ? colors.blkmut : colors.line,
      }}
    >
      <Text style={{ fontFamily: fonts.semi, fontSize: 11, letterSpacing: 0.6, color: event ? colors.ac : onDark ? colors.blkmut : colors.mut }}>{label.toUpperCase()}</Text>
    </View>
  );
}

function Choice({ on, title, sub, onPress, disabled }: { on: boolean; title: string; sub: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ selected: on, disabled }}
      style={({ pressed }) => ({
        flex: 1,
        gap: 4,
        padding: 14,
        borderRadius: 18,
        backgroundColor: on ? colors.ink : colors.sf,
        borderWidth: on ? 0 : 1.5,
        borderColor: colors.line,
        transform: [{ scale: pressed ? 0.98 : 1 }],
      })}
    >
      <Text style={{ fontFamily: fonts.semi, fontSize: 15, color: on ? colors.ac : colors.ink }}>{title}</Text>
      <Text style={{ fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: on ? colors.blkmut : colors.mut }}>{sub}</Text>
    </Pressable>
  );
}

/** Two big choices, then the registered distance and the bib for a race. Same wording as the web. */
export function RaceKindFields({ value, onChange, disabled }: { value: KindDraft; onChange: (d: KindDraft) => void; disabled?: boolean }) {
  const set = (patch: Partial<KindDraft>) => onChange({ ...value, ...patch });
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Choice on={value.kind === 'EVENT'} title="Giải chạy" sub="Giải có BTC, số BIB. Chạy đủ tuyến thì có bằng khen." onPress={() => set({ kind: 'EVENT' })} {...(disabled ? { disabled } : {})} />
        <Choice on={value.kind === 'TRAINING'} title="Buổi tập có người theo dõi" sub="Người thân vẫn xem và gửi cổ vũ. Không có bằng khen." onPress={() => set({ kind: 'TRAINING' })} {...(disabled ? { disabled } : {})} />
      </View>
      {value.kind === 'EVENT' ? (
        <>
          <Text style={[s.label, { marginTop: 2, marginBottom: 0 }]}>Cự ly đăng ký</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup">
            {EVENT_DISTANCES.map((d) => {
              const on = value.eventDistance === d.key;
              return (
                <Pressable
                  key={d.key}
                  disabled={disabled}
                  onPress={() => set({ eventDistance: d.key })}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  style={{ minWidth: 58, height: 42, paddingHorizontal: 14, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.ink : colors.sf, borderWidth: on ? 0 : 1.5, borderColor: colors.line }}
                >
                  <Text style={{ fontFamily: fonts.semi, fontSize: 14, color: on ? colors.bg : colors.ink }}>{d.label}</Text>
                </Pressable>
              );
            })}
          </View>
          {value.eventDistance === 'OTHER' ? (
            <Field label="Cự ly đăng ký (km)" value={value.otherKm} onChangeText={(otherKm) => set({ otherKm })} keyboardType="decimal-pad" placeholder="Ví dụ 15" editable={!disabled} />
          ) : null}
          <Field label="Số BIB" hint="không bắt buộc" value={value.bib} onChangeText={(bib) => set({ bib })} maxLength={BIB_MAX} autoCapitalize="characters" autoCorrect={false} placeholder="Ví dụ 21042" editable={!disabled} />
          <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18, color: colors.mut }}>
            Bằng khen chỉ có cho giải chạy tạo trước giờ chạy ít nhất 24 giờ và chạy đủ tuyến. Bằng khen hiện ở kết quả buổi chạy trong app.
          </Text>
        </>
      ) : null}
    </View>
  );
}

/** An old race with no kind: asked once, then fixed (the server allows it even after the run). */
export function KindPrompt({ raceName, onSave }: { raceName: string; onSave: (body: Record<string, unknown>) => Promise<void> }) {
  const [draft, setDraft] = useState<KindDraft>(emptyDraft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const save = async () => {
    const b = kindBody(draft);
    if (!b.ok) return setError(b.message);
    setBusy(true);
    setError(undefined);
    try {
      await onSave(b.body);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không lưu được. Cần mạng.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 12, padding: 16, borderRadius: 22, backgroundColor: colors.warnbg }}>
      <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.ink }}>
        <Text style={{ fontFamily: fonts.semi }}>"{raceName}" là giải chạy hay buổi tập?</Text> Chỉ hỏi một lần, chọn rồi không đổi được.
      </Text>
      <RaceKindFields value={draft} onChange={setDraft} disabled={busy} />
      {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
      <Button title="Lưu" busy={busy} disabled={!draft.kind} onPress={() => void save()} height={48} />
    </View>
  );
}
