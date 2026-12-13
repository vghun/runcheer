import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { DEFAULT_SERVER_URL } from './storage';
import { colors, fonts, s } from './theme';

/** "runcheer-api.onrender.com" from "https://runcheer-api.onrender.com". */
const shortHost = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/+$/, '') || '—';

/**
 * The server address is folded away: the app uses the hosted API. "Đổi" opens the field,
 * for testing against a computer on the same Wi-Fi.
 */
export function ServerField({ value, onChange }: { value: string; onChange: (url: string) => void }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Pressable
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: pressed ? colors.mut : colors.line, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 })}
        accessibilityLabel="Đổi máy chủ (chỉ khi thử nghiệm)"
      >
        <Text style={{ flex: 1, color: colors.mut, fontFamily: fonts.body, fontSize: 12.5 }} numberOfLines={1}>Máy chủ · {shortHost(value)}</Text>
        <Text style={{ color: colors.mut, fontFamily: fonts.semi, fontSize: 12.5 }}>Đổi</Text>
      </Pressable>
    );
  }
  return (
    <View>
      <Text style={[s.label, { marginTop: 0 }]}>Địa chỉ máy chủ (chỉ khi thử nghiệm)</Text>
      <TextInput style={s.input} value={value} onChangeText={onChange} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="http://192.168.1.20:3001" placeholderTextColor={colors.mut} />
      <Pressable
        onPress={() => {
          onChange(DEFAULT_SERVER_URL);
          setOpen(false);
        }}
        style={{ marginTop: 10 }}
        hitSlop={8}
      >
        <Text style={s.link}>Dùng máy chủ mặc định</Text>
      </Pressable>
    </View>
  );
}
