import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput } from 'react-native';
import { login, register } from '../api';
import { ServerField } from '../server-field';
import { DEFAULT_SERVER_URL, saveAuth, saveServerUrl } from '../storage';
import { Brand } from '../brand';
import { PHOTOS, PhotoBanner } from '../photos';
import { colors, s } from '../theme';

/** Sign-up is invite-only: the server accepts only emails the project owner listed, and says so in one fixed sentence. */
export function RegisterScreen({ onDone, onBack }: { onDone: (displayName: string) => void; onBack: () => void }) {
  const [server, setServer] = useState(DEFAULT_SERVER_URL);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const mismatch = again.length > 0 && again !== password;

  async function submit() {
    if (password !== again) return setError('Hai mật khẩu chưa giống nhau.');
    setBusy(true);
    setError(undefined);
    try {
      const url = server.trim().replace(/\/+$/, '');
      await register(url, { email: email.trim(), password, displayName: name.trim() });
      // Registration does not sign in by itself: do it now so the Runner lands on the home screen.
      const res = await login(url, email.trim(), password);
      await saveServerUrl(url);
      await saveAuth({ token: res.token, expiresAt: res.expiresAt, displayName: res.profile.displayName });
      onDone(res.profile.displayName);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không đăng ký được.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={s.screen} keyboardShouldPersistTaps="handled">
        <Brand />
        <PhotoBanner photo={PHOTOS.trailSunset} height={170} />
        <Text style={s.h1}>Đăng ký</Text>
        <Text style={s.p}>Chỉ dành cho email được mời. Mật khẩu từ 8 ký tự.</Text>
        <Text style={s.label}>Tên hiển thị (cổ động viên sẽ thấy)</Text>
        <TextInput style={s.input} value={name} onChangeText={setName} />
        <Text style={s.label}>Email</Text>
        <TextInput style={s.input} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" />
        <Text style={s.label}>Mật khẩu</Text>
        <TextInput style={s.input} value={password} onChangeText={setPassword} secureTextEntry />
        <Text style={s.label}>Nhập lại mật khẩu</Text>
        <TextInput style={s.input} value={again} onChangeText={setAgain} secureTextEntry />
        {mismatch ? <Text style={s.warn}>Hai mật khẩu chưa giống nhau.</Text> : null}
        {error ? <Text style={s.err}>{error}</Text> : null}
        <Pressable style={[s.btn, busy && { opacity: 0.6 }]} disabled={busy || !name.trim() || !email || !password || !again || !server} onPress={() => void submit()}>
          {busy ? <ActivityIndicator color={colors.onInk} /> : <Text style={s.btnText}>Tạo tài khoản</Text>}
        </Pressable>
        {busy ? <Text style={[s.p, { fontSize: 13, marginTop: 10, textAlign: 'center' }]}>Máy chủ miễn phí có thể đang ngủ: lần đầu chờ tới 1 phút.</Text> : null}
        <Pressable onPress={onBack} style={{ marginTop: 18, alignItems: 'center' }}>
          <Text style={s.link}>Đã có tài khoản? Đăng nhập</Text>
        </Pressable>
        <ServerField value={server} onChange={setServer} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
