import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { resendCode, type CodePurpose, type CodeSent } from './api';
import { colors, fonts, s } from './theme';

/** Seconds left until `until` (epoch ms), ticking every second; 0 once passed. */
function useSecondsLeft(until: number | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);
  return until ? Math.max(0, Math.ceil((until - now) / 1000)) : 0;
}

export interface SentCode {
  at: number;
  info: CodeSent;
}

/**
 * The emailed 6-digit code: one big numeric field (iOS offers the code from Mail), a 60-second countdown,
 * and "Gửi lại mã", enabled once the server allows a new code. The server checks the expiry again.
 */
export function CodeField({ serverUrl, email, purpose, sent, onResent, code, onChange }: {
  serverUrl: string;
  email: string;
  purpose: CodePurpose;
  sent: SentCode | undefined;
  onResent: (sent: SentCode) => void;
  code: string;
  onChange: (code: string) => void;
}) {
  const expiresIn = useSecondsLeft(sent ? sent.at + sent.info.expiresInSeconds * 1000 : undefined);
  const resendIn = useSecondsLeft(sent ? sent.at + sent.info.resendAfterSeconds * 1000 : undefined);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string }>();
  const [focus, setFocus] = useState(false);

  async function resend() {
    setBusy(true);
    setNote(undefined);
    try {
      const info = await resendCode(serverUrl, email, purpose);
      onResent({ at: Date.now(), info });
      onChange('');
      setNote({ ok: true, text: 'Đã gửi mã mới. Mã cũ không dùng được nữa.' });
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : 'Không gửi lại được mã.' });
    } finally {
      setBusy(false);
    }
  }

  const canResend = !busy && resendIn === 0;
  return (
    <View style={{ gap: 8 }}>
      <Text style={[s.label, { marginTop: 0 }]}>Mã 6 số trong email</Text>
      <TextInput
        value={code}
        onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, 6))}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={6}
        accessibilityLabel="Mã 6 số"
        style={[s.input, focus && s.inputFocus, { height: 64, fontFamily: fonts.displayBold, fontSize: 30, letterSpacing: 12, textAlign: 'center' }]}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <Text style={{ flex: 1, fontFamily: expiresIn === 0 && sent ? fonts.semi : fonts.body, fontSize: 13, color: expiresIn === 0 && sent ? colors.bad : colors.mut }} accessibilityLiveRegion="polite">
          {sent ? (expiresIn > 0 ? `Mã hết hạn sau ${expiresIn} giây` : 'Mã đã hết hạn') : 'Chưa có mã? Bấm "Gửi lại mã".'}
        </Text>
        <Pressable onPress={() => void resend()} disabled={!canResend} hitSlop={8} accessibilityRole="button" accessibilityState={{ disabled: !canResend }}>
          <Text style={{ fontFamily: fonts.semi, fontSize: 14, color: canResend ? colors.acTx : colors.mut }}>
            {busy ? 'Đang gửi…' : resendIn > 0 ? `Gửi lại mã (${resendIn})` : 'Gửi lại mã'}
          </Text>
        </Pressable>
      </View>
      {note ? <Text style={[note.ok ? { color: colors.ok, fontFamily: fonts.medium, fontSize: 13.5 } : s.err, { marginTop: 0 }]}>{note.text}</Text> : null}
    </View>
  );
}
