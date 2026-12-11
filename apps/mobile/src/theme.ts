import { StyleSheet } from 'react-native';

export const colors = { bg: '#0f1115', card: '#1a1d24', text: '#f2f3f5', muted: '#9aa0ab', accent: '#e8864f', danger: '#e5605a', ok: '#5cb88a', border: '#2b303a' };

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 20, paddingTop: 64 },
  h1: { color: colors.text, fontSize: 26, fontWeight: '700', marginBottom: 6 },
  p: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  label: { color: colors.muted, fontSize: 12, marginTop: 14, marginBottom: 4 },
  input: { backgroundColor: colors.card, color: colors.text, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 11, fontSize: 16 },
  btn: { backgroundColor: colors.accent, borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 18 },
  btnGhost: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  btnText: { color: '#1b1209', fontSize: 16, fontWeight: '700' },
  btnGhostText: { color: colors.text, fontSize: 16, fontWeight: '600' },
  card: { backgroundColor: colors.card, borderRadius: 14, padding: 16, marginTop: 14, borderWidth: 1, borderColor: colors.border },
  big: { color: colors.text, fontSize: 34, fontWeight: '700' },
  err: { color: colors.danger, fontSize: 14, marginTop: 12 },
  warn: { color: colors.accent, fontSize: 13, marginTop: 8, lineHeight: 18 },
});
