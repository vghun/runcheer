import { StyleSheet } from 'react-native';

/** Same tokens as the web (apps/web/app/globals.css): paper, ink, one red accent, hairline rules. */
export const colors = {
  bg: '#f4f4f2',
  card: '#ffffff',
  text: '#0d0d0d',
  muted: '#6e6e6a',
  accent: '#e3261c',
  danger: '#e3261c',
  ok: '#1f7a46',
  border: '#dcdcd8',
  night: '#121212',
  nightMuted: '#9a9a96',
  onInk: '#ffffff',
};

/**
 * Font family names as registered by useFonts in App.tsx. Each weight is its own family:
 * never combine these with fontWeight (iOS would fall back to the system font).
 */
export const fonts = {
  display: 'Anton_400Regular',
  body: 'Archivo_400Regular',
  semi: 'Archivo_600SemiBold',
  bold: 'Archivo_700Bold',
};

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 20, paddingTop: 60 },
  eyebrow: { color: colors.text, fontFamily: fonts.bold, fontSize: 12, letterSpacing: 2, textTransform: 'uppercase', marginBottom: 14 },
  h1: { color: colors.text, fontFamily: fonts.display, fontSize: 40, lineHeight: 44, textTransform: 'uppercase', marginBottom: 8 },
  p: { color: colors.muted, fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
  label: { color: colors.text, fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1.6, textTransform: 'uppercase', marginTop: 16, marginBottom: 6 },
  input: { backgroundColor: colors.card, color: colors.text, fontFamily: fonts.body, borderRadius: 6, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 13, fontSize: 16 },
  btn: { backgroundColor: colors.text, borderRadius: 999, minHeight: 52, paddingVertical: 15, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  btnGhost: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.text },
  btnRed: { backgroundColor: colors.accent },
  btnText: { color: colors.onInk, fontFamily: fonts.bold, fontSize: 14, letterSpacing: 1.4, textTransform: 'uppercase' },
  btnGhostText: { color: colors.text, fontFamily: fonts.bold, fontSize: 14, letterSpacing: 1.4, textTransform: 'uppercase', textAlign: 'center' },
  card: { backgroundColor: colors.card, borderRadius: 8, padding: 16, marginTop: 14, borderWidth: 1, borderColor: colors.border, fontFamily: fonts.body, lineHeight: 21 },
  /** Black contrast block, like the web's .sp-band. */
  band: { backgroundColor: colors.night, borderColor: colors.night },
  big: { color: colors.text, fontFamily: fonts.display, fontSize: 52, lineHeight: 58 },
  err: { color: colors.danger, fontFamily: fonts.semi, fontSize: 14, marginTop: 12, lineHeight: 20 },
  warn: { color: colors.text, fontFamily: fonts.body, fontSize: 13, marginTop: 10, lineHeight: 19, borderLeftWidth: 3, borderLeftColor: colors.accent, paddingLeft: 10 },
  link: { color: colors.accent, fontFamily: fonts.semi },
  rule: { height: 1, backgroundColor: colors.border, marginTop: 28 },
});
