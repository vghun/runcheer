import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { ApiError, createShareLink, listShareLinks, regenerateShareLink, revokeShareLink, type ShareLink, type ShareScope } from '../api';
import { runStore } from '../storage';
import { Brand } from '../brand';
import { PHOTOS, PhotoBanner } from '../photos';
import { colors, fonts, s } from '../theme';

const when = (ms: number) => new Date(ms).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
const scopeText = (l: ShareLink) => (l.scope.kind === 'ALL_SESSIONS' ? 'Mọi buổi chạy của bạn' : 'Một buổi chạy');

/**
 * FR-051 on the phone: make a link for the family, send it, revoke it. The server shows a link's address
 * only once (it keeps just a hash), so the new address is shown here right away with a "Gửi" button.
 */
export function ShareScreen({ onBack, onSignedOut }: { onBack: () => void; onSignedOut: () => void }) {
  const [links, setLinks] = useState<ShareLink[]>();
  const [sessionId, setSessionId] = useState<string>();
  const [fresh, setFresh] = useState<{ url: string; scope: ShareScope }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const run = useCallback(
    async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
      setBusy(true);
      setError(undefined);
      try {
        return await work();
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) onSignedOut();
        else setError(e instanceof Error ? e.message : 'Có lỗi xảy ra.');
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [onSignedOut],
  );

  const reload = useCallback(async () => {
    const res = await run(listShareLinks);
    if (res) setLinks(res.links);
  }, [run]);

  useEffect(() => {
    void reload();
    void runStore.loadInfo().then((i) => setSessionId(i?.sessionId));
  }, [reload]);

  async function create(scope: ShareScope) {
    const res = await run(() => createShareLink(scope));
    if (!res) return;
    setFresh({ url: res.url, scope });
    await reload();
    await send(res.url);
  }

  async function regenerate(l: ShareLink) {
    const res = await run(() => regenerateShareLink(l.id));
    if (!res) return;
    setFresh({ url: res.url, scope: l.scope });
    await reload();
    await send(res.url);
  }

  function revoke(l: ShareLink) {
    Alert.alert('Thu hồi liên kết?', 'Ai đang giữ liên kết này sẽ không xem được nữa. Bạn có thể tạo liên kết mới sau.', [
      { text: 'Giữ lại', style: 'cancel' },
      {
        text: 'Thu hồi',
        style: 'destructive',
        onPress: () => void run(() => revokeShareLink(l.id)).then(reload),
      },
    ]);
  }

  async function send(url: string) {
    try {
      // Only `message`: on iOS, passing `url` as well makes some targets (Copy, AirDrop) paste the link twice.
      await Share.share({ message: `Theo dõi mình chạy trên RunCheer: ${url}` });
    } catch {
      /* the Runner closed the sheet; the address stays on screen */
    }
  }

  return (
    <ScrollView style={s.screen}>
      <Pressable onPress={onBack}><Text style={[s.link, { marginBottom: 16 }]}>← Quay lại</Text></Pressable>
      <Brand />
      <PhotoBanner photo={PHOTOS.roadSilhouettes} height={160} />
      <Text style={s.h1}>Chia sẻ cho người thân</Text>
      <Text style={s.p}>Người thân mở liên kết là xem được vị trí của bạn, không cần đăng nhập. Chỉ gửi cho người bạn tin; bạn thu hồi được bất cứ lúc nào.</Text>

      {fresh ? (
        <Text style={[s.card, { borderColor: colors.accent }]} selectable>
          <Text style={{ color: colors.text, fontFamily: fonts.bold }}>Liên kết mới{'\n'}</Text>
          <Text style={{ color: colors.accent }}>{fresh.url}{'\n'}</Text>
          <Text style={{ color: colors.muted, fontSize: 12 }}>Chỉ hiện một lần. Mất thì bấm "Tạo lại" ở dưới.</Text>
        </Text>
      ) : null}
      {fresh ? (
        <Pressable style={s.btn} onPress={() => void send(fresh.url)}><Text style={s.btnText}>Gửi liên kết</Text></Pressable>
      ) : null}

      <Pressable style={[s.btn, s.btnGhost, busy && { opacity: 0.6 }]} disabled={busy} onPress={() => void create({ kind: 'ALL_SESSIONS' })}>
        <Text style={s.btnGhostText}>Tạo liên kết cho mọi buổi chạy</Text>
      </Pressable>
      {sessionId ? (
        <Pressable style={[s.btn, s.btnGhost, busy && { opacity: 0.6 }]} disabled={busy} onPress={() => void create({ kind: 'SESSION', sessionId })}>
          <Text style={s.btnGhostText}>Tạo liên kết chỉ cho buổi đang chạy</Text>
        </Pressable>
      ) : null}
      {error ? <Text style={s.err}>{error}</Text> : null}

      <Text style={[s.label, { marginTop: 26 }]}>LIÊN KẾT CỦA BẠN</Text>
      {!links ? <ActivityIndicator color={colors.accent} style={{ marginTop: 14 }} /> : null}
      {links?.length === 0 ? <Text style={s.p}>Chưa có liên kết nào.</Text> : null}
      {links?.map((l) => (
        <View key={l.id} style={[s.card, { marginTop: 8 }]}>
          <Text style={{ color: colors.text, fontFamily: fonts.semi }}>{scopeText(l)}</Text>
          <Text style={{ color: l.status === 'ACTIVE' ? colors.ok : colors.muted, fontFamily: fonts.body, fontSize: 12, marginTop: 4 }}>
            {l.status === 'ACTIVE' ? 'Đang hiệu lực' : `Đã thu hồi ${l.revokedAt ? when(l.revokedAt) : ''}`} · tạo {when(l.createdAt)}
          </Text>
          {l.status === 'ACTIVE' ? (
            <View style={{ flexDirection: 'row', gap: 16, marginTop: 12 }}>
              <Pressable disabled={busy} onPress={() => void regenerate(l)}><Text style={{ color: colors.accent, fontFamily: fonts.semi }}>Tạo lại</Text></Pressable>
              <Pressable disabled={busy} onPress={() => revoke(l)}><Text style={{ color: colors.danger, fontFamily: fonts.semi }}>Thu hồi</Text></Pressable>
            </View>
          ) : null}
        </View>
      ))}
      <Text style={[s.p, { marginTop: 20, marginBottom: 40 }]}>Liên kết của buổi chạy hết hạn 24 giờ sau khi buổi chạy kết thúc.</Text>
    </ScrollView>
  );
}
