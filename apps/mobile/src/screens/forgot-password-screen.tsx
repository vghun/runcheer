import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { forgotPassword, resetPassword } from '../api';
import { CodeField, type SentCode } from '../code-field';
import { DEFAULT_SERVER_URL } from '../storage';
import { colors, fonts, s } from '../theme';
import { BackButton, Button, Field } from '../ui';

/** Forgot password: Gmail → a 6-digit code by email → a new password (twice). Every sign-in is ended after. */
export function ForgotPasswordScreen({ onBack, onDone, serverUrl }: { onBack: () => void; onDone: () => void; serverUrl?: string }) {
  const url = (serverUrl ?? DEFAULT_SERVER_URL).trim().replace(/\/+$/, '');
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<SentCode>();
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function request() {
    setBusy(true);
    setError(undefined);
    try {
      setSent({ at: Date.now(), info: await forgotPassword(url, email.trim()) });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không gửi được mã.');
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    if (password !== again) return setError('Hai mật khẩu không giống nhau.');
    setBusy(true);
    setError(undefined);
    try {
      await resetPassword(url, { email: email.trim(), code, password, passwordConfirm: again });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không đổi được mật khẩu.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 62, paddingBottom: 40, gap: 22 }}>
        <View style={{ gap: 18 }}>
          <BackButton onPress={sent ? () => { setSent(undefined); setError(undefined); } : onBack} />
          <View>
            <Text style={s.h1} accessibilityRole="header">{sent ? 'Mật khẩu mới' : 'Quên mật khẩu'}</Text>
            <Text style={s.p}>
              {sent ? (
                <>Nếu <Text style={{ color: colors.ink, fontFamily: fonts.semi }}>{email.trim()}</Text> có tài khoản, mã 6 số đã được gửi tới đó. Đổi xong, mọi thiết bị đang đăng nhập sẽ bị đăng xuất.</>
              ) : (
                'Nhập Gmail của tài khoản. Chúng tôi gửi mã 6 số để đặt mật khẩu mới.'
              )}
            </Text>
          </View>
        </View>

        {!sent ? (
          <Field label="Gmail" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="username" />
        ) : (
          <View style={{ gap: 12 }}>
            <CodeField serverUrl={url} email={email.trim()} purpose="RESET" sent={sent} onResent={setSent} code={code} onChange={setCode} />
            <Field label="Mật khẩu mới" hint="từ 8 ký tự" value={password} onChangeText={setPassword} secureTextEntry textContentType="newPassword" />
            <Field label="Nhập lại mật khẩu mới" value={again} onChangeText={setAgain} secureTextEntry textContentType="newPassword" />
          </View>
        )}

        <View style={{ gap: 12 }}>
          {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
          {!sent ? (
            <Button title={busy ? 'Đang gửi…' : 'Gửi mã'} busy={busy} disabled={!email.trim()} onPress={() => void request()} />
          ) : (
            <Button title={busy ? 'Đang lưu…' : 'Đổi mật khẩu'} busy={busy} disabled={code.length !== 6 || !password || !again} onPress={() => void reset()} />
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
