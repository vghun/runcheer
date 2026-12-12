import { useState } from 'react';
import { Pressable, Text, TextInput } from 'react-native';
import { DEFAULT_SERVER_URL } from './storage';
import { colors, s } from './theme';

/**
 * The server address is hidden: the app uses the hosted API. "Máy chủ khác" opens the field,
 * for testing against a computer on the same Wi-Fi.
 */
export function ServerField({ value, onChange }: { value: string; onChange: (url: string) => void }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Pressable onPress={() => setOpen(true)} style={{ marginTop: 22, alignItems: 'center' }} hitSlop={8}>
        <Text style={[s.p, { fontSize: 12 }]}>Máy chủ khác (chỉ khi thử nghiệm)</Text>
      </Pressable>
    );
  }
  return (
    <>
      <Text style={s.label}>Địa chỉ máy chủ</Text>
      <TextInput style={s.input} value={value} onChangeText={onChange} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="http://192.168.1.20:3001" placeholderTextColor={colors.muted} />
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
    </>
  );
}
