import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput } from 'react-native';
import { login } from '../api';
import { readServerUrl, saveAuth, saveServerUrl } from '../storage';
import { Brand } from '../brand';
import { PHOTOS, PhotoBanner } from '../photos';
import { colors, s } from '../theme';

export function LoginScreen({ onDone, onRegister }: { onDone: (displayName: string) => void; onRegister: () => void }) {
  const [server, setServer] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    void readServerUrl().then(setServer);
  }, []);

  async function submit() {
    setBusy(true);
    setError(undefined);
    try {
      const url = server.trim().replace(/\/+$/, '');
      const res = await login(url, email.trim(), password);
      await saveServerUrl(url);
      await saveAuth({ token: res.token, expiresAt: res.expiresAt, displayName: res.profile.displayName });
      onDone(res.profile.displayName);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không đăng nhập được.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={s.screen} keyboardShouldPersistTaps="handled">
        <Brand />
        <PhotoBanner photo={PHOTOS.cityRunner} caption="Người thân xem bạn chạy" height={230} />
        <Text style={s.h1}>Chạy.{'\n'}Người thân{'\n'}<Text style={{ color: colors.accent }}>dõi theo.</Text></Text>
        <Text style={s.p}>Đăng nhập bằng tài khoản Runner.</Text>
        <Text style={s.label}>Địa chỉ máy chủ</Text>
        <TextInput style={s.input} value={server} onChangeText={setServer} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="http://192.168.1.20:3001" placeholderTextColor={colors.muted} />
        <Text style={s.label}>Email</Text>
        <TextInput style={s.input} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" />
        <Text style={s.label}>Mật khẩu</Text>
        <TextInput style={s.input} value={password} onChangeText={setPassword} secureTextEntry onSubmitEditing={() => void submit()} />
        {error ? <Text style={s.err}>{error}</Text> : null}
        <Pressable style={[s.btn, busy && { opacity: 0.6 }]} disabled={busy || !email || !password || !server} onPress={() => void submit()}>
          {busy ? <ActivityIndicator color={colors.onInk} /> : <Text style={s.btnText}>Đăng nhập</Text>}
        </Pressable>
        <Pressable onPress={onRegister} style={{ marginTop: 18, alignItems: 'center' }}>
          <Text style={s.link}>Chưa có tài khoản? Đăng ký (chỉ email được mời)</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
