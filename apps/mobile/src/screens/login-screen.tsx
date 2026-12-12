import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput } from 'react-native';
import { login } from '../api';
import { ServerField } from '../server-field';
import { DEFAULT_SERVER_URL, saveAuth, saveServerUrl } from '../storage';
import { Brand } from '../brand';
import { PHOTOS, PhotoBanner } from '../photos';
import { colors, s } from '../theme';

export function LoginScreen({ onDone, onRegister }: { onDone: (displayName: string) => void; onRegister: () => void }) {
  const [server, setServer] = useState(DEFAULT_SERVER_URL);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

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
        <Text style={s.label}>Email</Text>
        <TextInput style={s.input} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" />
        <Text style={s.label}>Mật khẩu</Text>
        <TextInput style={s.input} value={password} onChangeText={setPassword} secureTextEntry onSubmitEditing={() => void submit()} />
        {error ? <Text style={s.err}>{error}</Text> : null}
        <Pressable style={[s.btn, busy && { opacity: 0.6 }]} disabled={busy || !email || !password || !server} onPress={() => void submit()}>
          {busy ? <ActivityIndicator color={colors.onInk} /> : <Text style={s.btnText}>Đăng nhập</Text>}
        </Pressable>
        {busy ? <Text style={[s.p, { fontSize: 13, marginTop: 10, textAlign: 'center' }]}>Máy chủ miễn phí có thể đang ngủ: lần đầu chờ tới 1 phút.</Text> : null}
        <Pressable onPress={onRegister} style={{ marginTop: 18, alignItems: 'center' }}>
          <Text style={s.link}>Chưa có tài khoản? Đăng ký (chỉ email được mời)</Text>
        </Pressable>
        <ServerField value={server} onChange={setServer} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
