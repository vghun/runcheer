import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { ApiError, login } from '../api';
import { Brand, TAGLINE_VI } from '../brand';
import { PHOTOS, PhotoCredit, PhotoShade } from '../photos';
import { ServerField } from '../server-field';
import { DEFAULT_SERVER_URL, saveAuth, saveServerUrl } from '../storage';
import { colors, fonts, s } from '../theme';

const PHOTO_HEIGHT = 340;

export function LoginScreen({ onDone, onRegister, onForgot, onVerify, notice }: {
  onDone: (displayName: string) => void;
  onRegister: () => void;
  onForgot: (serverUrl: string) => void;
  /** Right password but the account was never activated: go to the code step. */
  onVerify: (email: string, serverUrl: string) => void;
  notice?: string;
}) {
  const [server, setServer] = useState(DEFAULT_SERVER_URL);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [focus, setFocus] = useState<'email' | 'password'>();
  const photo = PHOTOS.cityRunner;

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
      if (e instanceof ApiError && e.code === 'NOT_VERIFIED') return onVerify(email.trim().toLowerCase(), server.trim().replace(/\/+$/, ''));
      setError(e instanceof Error ? e.message : 'Không đăng nhập được.');
    } finally {
      setBusy(false);
    }
  }

  const disabled = busy || !email || !password || !server;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <StatusBar style="light" />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 40 }}>
        <View style={{ height: PHOTO_HEIGHT, overflow: 'hidden', backgroundColor: '#111' }}>
          <Image source={photo.source} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityIgnoresInvertColors />
          <PhotoShade height={PHOTO_HEIGHT} />
          <View style={{ position: 'absolute', left: 20, top: 64 }}>
            <Brand onDark />
          </View>
          <PhotoCredit photo={photo} style={{ right: 14, top: 64 }} />
        </View>

        <View style={{ paddingHorizontal: 22, marginTop: -56, gap: 22 }}>
          <View style={{ gap: 10 }}>
            <Text style={{ color: colors.ink, fontFamily: fonts.display, fontSize: 44, lineHeight: 44, letterSpacing: -2 }} accessibilityRole="header">
              Always{'\n'}by your{'\n'}
              <Text style={{ color: colors.acTx }}>side.</Text>
            </Text>
            <Text style={{ color: colors.mut, fontFamily: fonts.medium, fontSize: 15 }}>{TAGLINE_VI}</Text>
          </View>

          <View style={{ gap: 12 }}>
            <View>
              <Text style={[s.label, { marginTop: 0 }]}>Gmail</Text>
              <TextInput
                style={[s.input, focus === 'email' && s.inputFocus]}
                value={email}
                onChangeText={setEmail}
                onFocus={() => setFocus('email')}
                onBlur={() => setFocus(undefined)}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="username"
              />
            </View>
            <View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <Text style={[s.label, { marginTop: 0 }]}>Mật khẩu</Text>
                <Pressable onPress={() => onForgot(server.trim().replace(/\/+$/, ''))} hitSlop={8} accessibilityRole="link">
                  <Text style={{ fontFamily: fonts.semi, fontSize: 13, color: colors.acTx }}>Quên mật khẩu?</Text>
                </Pressable>
              </View>
              <TextInput
                style={[s.input, focus === 'password' && s.inputFocus]}
                value={password}
                onChangeText={setPassword}
                onFocus={() => setFocus('password')}
                onBlur={() => setFocus(undefined)}
                secureTextEntry
                textContentType="password"
                onSubmitEditing={() => void submit()}
              />
            </View>
          </View>

          <View style={{ gap: 12 }}>
            {notice ? <Text style={{ color: colors.ok, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 }}>{notice}</Text> : null}
            {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
            <Pressable
              style={({ pressed }) => [s.btn, s.btnAccent, { marginTop: 0, flexDirection: 'row', gap: 10 }, disabled && !busy && { opacity: 0.5 }, pressed && { transform: [{ scale: 0.98 }] }]}
              disabled={disabled}
              onPress={() => void submit()}
              accessibilityRole="button"
            >
              {busy ? <ActivityIndicator color={colors.acInk} /> : null}
              <Text style={s.btnAccentText}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</Text>
            </Pressable>
            {busy ? <Text style={[s.p, { fontSize: 13, lineHeight: 19, textAlign: 'center' }]}>Lần gọi đầu có thể chậm vài giây.</Text> : null}
            <Pressable onPress={onRegister} style={({ pressed }) => [{ padding: 10, borderRadius: 12, alignItems: 'center' }, pressed && { backgroundColor: colors.sf2 }]}>
              <Text style={{ color: colors.ink, fontFamily: fonts.medium, fontSize: 14, textAlign: 'center' }}>
                Chưa có tài khoản? <Text style={{ color: colors.acTx, fontFamily: fonts.semi }}>Đăng ký</Text> <Text style={{ color: colors.mut }}>· bằng Gmail</Text>
              </Text>
            </Pressable>
          </View>

          <ServerField value={server} onChange={setServer} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
