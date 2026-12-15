import { StyleSheet } from 'react-native';

/**
 * Same tokens as the web (apps/web/app/globals.css) and the "RunCheer App" design: warm paper page, white
 * rounded surfaces, near-black ink, one lime accent. Lime is a fill (buttons, the runner's dot); text in the
 * accent colour uses `acTx`, which stays readable on the light page. Errors use `bad`, never the accent.
 */
export const colors = {
  bg: '#f2f1ec',
  sf: '#ffffff',
  sf2: '#e8e6df',
  ink: '#121314',
  mut: '#6a6964',
  line: 'rgba(18,19,20,0.09)',
  blk: '#141517',
  onblk: '#f4f3ee',
  blkmut: '#a3a29c',
  ac: '#cdf23f',
  acInk: '#121314',
  acTx: '#4a6a00',
  ok: '#16924c',
  bad: '#e0383e',
  warnbg: '#fbf1cf',
  badbg: '#fdeced',
  /** Champagne line for records, badges and the certificate only (rings, stars, the trophy); never a text background. */
  gold: '#c8b27a',
};

/**
 * Font family names as registered by useFonts in App.tsx. Each weight is its own family:
 * never combine these with fontWeight (iOS would fall back to the system font).
 * Mobile redesign 15/12/2026 (owner's call): headlines and figures in Manrope (upright, 600/700, never italic);
 * body text stays Be Vietnam Pro; Bricolage Grotesque only for the RunCheer wordmark.
 */
export const fonts = {
  /** Screen and section titles. */
  display: 'Manrope_600SemiBold',
  displayBold: 'Manrope_700Bold',
  /** Figures: distance, time, pace, counts. */
  num: 'Manrope_600SemiBold',
  numBold: 'Manrope_700Bold',
  /** Only the RunCheer wordmark. */
  brand: 'BricolageGrotesque_700Bold',
  body: 'BeVietnamPro_400Regular',
  medium: 'BeVietnamPro_500Medium',
  semi: 'BeVietnamPro_600SemiBold',
  bold: 'BeVietnamPro_700Bold',
};

export const s = StyleSheet.create({
  h1: { color: colors.ink, fontFamily: fonts.display, fontSize: 40, lineHeight: 46, letterSpacing: -0.8, marginBottom: 8 },
  p: { color: colors.mut, fontFamily: fonts.body, fontSize: 15, lineHeight: 23 },
  label: { color: colors.mut, fontFamily: fonts.medium, fontSize: 13, marginTop: 14, marginBottom: 7 },
  input: { height: 54, backgroundColor: colors.sf, color: colors.ink, fontFamily: fonts.body, borderRadius: 16, borderWidth: 1.5, borderColor: colors.line, paddingHorizontal: 16, fontSize: 16 },
  inputFocus: { borderColor: colors.ink },
  btn: { backgroundColor: colors.ink, borderRadius: 18, minHeight: 56, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  /** Main action of a screen: the accent fill with dark text. */
  btnAccent: { backgroundColor: colors.ac, shadowColor: colors.ac, shadowOpacity: 0.6, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 3 },
  btnAccentText: { color: colors.acInk, fontFamily: fonts.semi, fontSize: 16 },
  err: { color: colors.bad, fontFamily: fonts.medium, fontSize: 14, marginTop: 12, lineHeight: 20 },
  warn: { color: colors.ink, fontFamily: fonts.body, fontSize: 13, marginTop: 10, lineHeight: 19, backgroundColor: colors.warnbg, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, overflow: 'hidden' },
  link: { color: colors.acTx, fontFamily: fonts.semi },
});
