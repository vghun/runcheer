import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { register, verifyRegistration } from '../api';
import { CodeField, type SentCode } from '../code-field';
import { ServerField } from '../server-field';
import { DEFAULT_SERVER_URL, saveAuth, saveServerUrl } from '../storage';
import { colors, fonts, s } from '../theme';
import { BackButton, Button, Field } from '../ui';
import { Tagline } from '../brand';

/** Hint under the passwords: turns green when met. Only checks what the form already asks for. */
function Check({ ok, text }: { ok: boolean; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingHorizontal: 11, borderRadius: 15, backgroundColor: ok ? 'rgba(22,146,76,0.12)' : colors.sf2 }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: ok ? colors.ok : colors.mut }}>{ok ? '✓' : '·'}</Text>
      <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: ok ? colors.ok : colors.mut }}>{text}</Text>
    </View>
  );
}

const isGmail = (email: string) => email.trim().toLowerCase().endsWith('@gmail.com');

/**
 * Open sign-up for any Gmail address: Gmail + password (twice) → a 6-digit code by email → the right code
 * activates the account and signs in. `verifyEmail` opens straight on the code step (sign-in of an inactive account).
 */
export function RegisterScreen({ onDone, onBack, verifyEmail, serverUrl: initialServer }: { onDone: (displayName: string) => void; onBack: () => void; verifyEmail?: string; serverUrl?: string }) {
  const [server, setServer] = useState(initialServer ?? DEFAULT_SERVER_URL);
  const [email, setEmail] = useState(verifyEmail ?? '');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [step, setStep] = useState<'form' | 'code'>(verifyEmail ? 'code' : 'form');
  const [sent, setSent] = useState<SentCode>();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const url = server.trim().replace(/\/+$/, '');
  const mismatch = again.length > 0 && again !== password;

  async function sendCode() {
    if (!isGmail(email)) return setError('Hãy dùng địa chỉ @gmail.com.');
    if (password !== again) return setError('Hai mật khẩu không giống nhau.');
    setBusy(true);
    setError(undefined);
    try {
      const info = await register(url, { email: email.trim(), password, passwordConfirm: again });
      setSent({ at: Date.now(), info });
      setCode('');
      setStep('code');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không đăng ký được.');
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    setBusy(true);
    setError(undefined);
    try {
      const res = await verifyRegistration(url, email.trim(), code);
      await saveServerUrl(url);
      await saveAuth({ token: res.token, expiresAt: res.expiresAt, displayName: res.profile.displayName });
      onDone(res.profile.displayName);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không kiểm tra được mã.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 62, paddingBottom: 40, gap: 22 }}>
        <View style={{ gap: 18 }}>
          <BackButton onPress={step === 'code' && !verifyEmail ? () => { setStep('form'); setError(undefined); } : onBack} />
          <View>
            {step === 'code' ? null : <View style={{ marginBottom: 10 }}><Tagline /></View>}
            <Text style={s.h1} accessibilityRole="header">{step === 'code' ? 'Nhập mã' : 'Đăng ký'}</Text>
            <Text style={s.p}>
              {step === 'code' ? (
                <>Mã 6 số đã gửi tới <Text style={{ color: colors.ink, fontFamily: fonts.semi }}>{email.trim()}</Text>. Xem cả mục Spam nếu chưa thấy.</>
              ) : (
                'Dùng địa chỉ Gmail. Chúng tôi gửi mã 6 số để kích hoạt tài khoản.'
              )}
            </Text>
          </View>
        </View>

        {step === 'form' ? (
          <View style={{ gap: 12 }}>
            <Field label="Gmail" placeholder="ten@gmail.com" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="username" />
            <Field label="Mật khẩu" value={password} onChangeText={setPassword} secureTextEntry textContentType="newPassword" />
            <Field label="Nhập lại mật khẩu" value={again} onChangeText={setAgain} secureTextEntry textContentType="newPassword" />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              <Check ok={isGmail(email)} text="Địa chỉ @gmail.com" />
              <Check ok={password.length >= 8} text="Từ 8 ký tự" />
              <Check ok={again.length > 0 && again === password} text="Hai mật khẩu giống nhau" />
            </View>
            {mismatch ? <Text style={[s.warn, { marginTop: 0 }]}>Hai mật khẩu không giống nhau.</Text> : null}
          </View>
        ) : (
          <CodeField serverUrl={url} email={email.trim()} purpose="REGISTER" sent={sent} onResent={setSent} code={code} onChange={setCode} />
        )}

        <View style={{ gap: 12 }}>
          {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
          {step === 'form' ? (
            <Button title={busy ? 'Đang gửi mã…' : 'Gửi mã kích hoạt'} busy={busy} disabled={!email || !password || !again || !server} onPress={() => void sendCode()} />
          ) : (
            <Button title={busy ? 'Đang kiểm tra…' : 'Kích hoạt tài khoản'} busy={busy} disabled={code.length !== 6} onPress={() => void verify()} />
          )}
          {busy ? <Text style={[s.p, { fontSize: 13, lineHeight: 19, textAlign: 'center' }]}>Lần gọi đầu có thể chậm vài giây.</Text> : null}
          {step === 'form' ? (
            <Pressable onPress={onBack} style={({ pressed }) => [{ padding: 10, borderRadius: 12, alignItems: 'center' }, pressed && { backgroundColor: colors.sf2 }]}>
              <Text style={{ color: colors.ink, fontFamily: fonts.medium, fontSize: 14 }}>
                Đã có tài khoản? <Text style={{ color: colors.acTx, fontFamily: fonts.semi }}>Đăng nhập</Text>
              </Text>
            </Pressable>
          ) : null}
        </View>

        {step === 'form' ? <ServerField value={server} onChange={setServer} /> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
