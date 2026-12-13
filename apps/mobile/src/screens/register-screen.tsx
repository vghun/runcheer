import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { login, register } from '../api';
import { ServerField } from '../server-field';
import { DEFAULT_SERVER_URL, saveAuth, saveServerUrl } from '../storage';
import { colors, fonts, s } from '../theme';
import { BackButton, Button, Field } from '../ui';

/** Hint under the passwords: turns green when met. Only checks what the form already asks for. */
function Check({ ok, text }: { ok: boolean; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingHorizontal: 11, borderRadius: 15, backgroundColor: ok ? 'rgba(22,146,76,0.12)' : colors.sf2 }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: ok ? colors.ok : colors.mut }}>{ok ? '✓' : '·'}</Text>
      <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: ok ? colors.ok : colors.mut }}>{text}</Text>
    </View>
  );
}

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
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 62, paddingBottom: 40, gap: 22 }}>
        <View style={{ gap: 18 }}>
          <BackButton onPress={onBack} />
          <View>
            <Text style={s.h1} accessibilityRole="header">Đăng ký</Text>
            <Text style={s.p}>Chỉ dành cho email được mời. Mật khẩu từ 8 ký tự.</Text>
          </View>
        </View>

        <View style={{ gap: 12 }}>
          <Field label="Tên hiển thị" hint="cổ động viên sẽ thấy" value={name} onChangeText={setName} textContentType="name" />
          <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="username" />
          <Field label="Mật khẩu" value={password} onChangeText={setPassword} secureTextEntry textContentType="newPassword" />
          <Field label="Nhập lại mật khẩu" value={again} onChangeText={setAgain} secureTextEntry textContentType="newPassword" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <Check ok={password.length >= 8} text="Từ 8 ký tự" />
            <Check ok={again.length > 0 && again === password} text="Hai mật khẩu giống nhau" />
          </View>
          {mismatch ? <Text style={[s.warn, { marginTop: 0 }]}>Hai mật khẩu chưa giống nhau.</Text> : null}
        </View>

        <View style={{ gap: 12 }}>
          {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
          <Button title={busy ? 'Đang đăng ký…' : 'Đăng ký và đăng nhập'} busy={busy} disabled={!name.trim() || !email || !password || !again || !server} onPress={() => void submit()} />
          {busy ? <Text style={[s.p, { fontSize: 13, lineHeight: 19, textAlign: 'center' }]}>Máy chủ miễn phí có thể đang ngủ: lần đầu chờ tới 1 phút.</Text> : null}
          <Pressable onPress={onBack} style={({ pressed }) => [{ padding: 10, borderRadius: 12, alignItems: 'center' }, pressed && { backgroundColor: colors.sf2 }]}>
            <Text style={{ color: colors.ink, fontFamily: fonts.medium, fontSize: 14 }}>
              Đã có tài khoản? <Text style={{ color: colors.acTx, fontFamily: fonts.semi }}>Đăng nhập</Text>
            </Text>
          </Pressable>
        </View>

        <ServerField value={server} onChange={setServer} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
