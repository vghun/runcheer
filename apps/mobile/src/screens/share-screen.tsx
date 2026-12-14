import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { ApiError, createShareLink, deleteShareLink, listRaces, listShareLinks, regenerateShareLink, revokeShareLink, type ShareLink, type ShareScope } from '../api';
import { runStore } from '../storage';
import { PHOTOS, PhotoCredit, PhotoHeader } from '../photos';
import { colors, fonts, s } from '../theme';
import { BackButton, Button, Dot, SectionTitle } from '../ui';

const when = (ms: number) => new Date(ms).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
const scopeText = (scope: ShareScope | ShareLink['scope'], raceName?: (id: string) => string | undefined) =>
  scope.kind === 'ALL_SESSIONS' ? 'Mọi buổi chạy của bạn' : scope.kind === 'SESSION' ? 'Một buổi chạy' : (raceName?.(scope.raceId) ? `Race: ${raceName(scope.raceId)}` : 'Một race');
const HEADER = 250;

/** "Make a link for …" button. */
function Option({ icon, title, sub, onPress, disabled }: { icon: ReactNode; title: string; sub: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 22, backgroundColor: colors.sf, borderWidth: pressed ? 1.5 : 1, borderColor: pressed ? colors.ink : colors.line, opacity: disabled ? 0.6 : 1 })}
    >
      <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: colors.sf2, alignItems: 'center', justifyContent: 'center' }}>{icon}</View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontFamily: fonts.semi, fontSize: 15, color: colors.ink }}>{title}</Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.mut }}>{sub}</Text>
      </View>
      <Text style={{ fontFamily: fonts.body, fontSize: 22, color: colors.mut }}>+</Text>
    </Pressable>
  );
}

/**
 * FR-051 on the phone: make a link for the family, send it, revoke it. The server shows a link's address
 * only once (it keeps just a hash), so the new address is shown here right away with a "Gửi" button.
 */
/** `raceId`: opened from a race, so a link for that race is offered (spectators write scheduled messages through it). */
export function ShareScreen({ onBack, onSignedOut, raceId: fromRace }: { onBack: () => void; onSignedOut: () => void; raceId?: string }) {
  const [links, setLinks] = useState<ShareLink[]>();
  const [sessionId, setSessionId] = useState<string>();
  const [raceId, setRaceId] = useState<string | undefined>(fromRace);
  const [fresh, setFresh] = useState<{ url: string; scope: ShareScope }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [raceNames, setRaceNames] = useState<Record<string, string>>({});
  const raceName = (id: string) => raceNames[id];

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
    void listRaces()
      .then((r) => setRaceNames(Object.fromEntries(r.races.map((x) => [x.id, x.name]))))
      .catch(() => undefined);
    void runStore.loadInfo().then((i) => {
      setSessionId(i?.sessionId);
      if (!fromRace && i?.race) setRaceId(i.race.id);
    });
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

  function remove(l: ShareLink) {
    Alert.alert('Xoá liên kết?', l.status === 'ACTIVE' ? 'Ai đang giữ liên kết này sẽ không xem được nữa. Liên kết biến khỏi danh sách.' : 'Liên kết đã thu hồi sẽ biến khỏi danh sách.', [
      { text: 'Giữ lại', style: 'cancel' },
      { text: 'Xoá', style: 'destructive', onPress: () => void run(() => deleteShareLink(l.id)).then(reload) },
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

  const photo = PHOTOS.roadSilhouettes;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingBottom: 44 }}>
      <StatusBar style="light" />
      <PhotoHeader photo={photo} height={HEADER}>
        <View style={{ position: 'absolute', left: 16, top: 58 }}>
          <BackButton onPress={onBack} tone="glassDark" />
        </View>
        <PhotoCredit photo={photo} style={{ right: 14, top: 68 }} />
      </PhotoHeader>

      <View style={{ paddingHorizontal: 18, marginTop: -40, gap: 22 }}>
        <View style={{ gap: 10 }}>
          <Text style={{ fontFamily: fonts.display, fontSize: 36, lineHeight: 42, letterSpacing: -0.8, color: colors.ink }} accessibilityRole="header">
            Chia sẻ cho{'\n'}người thân
          </Text>
          <Text style={[s.p, { fontSize: 14.5, lineHeight: 22 }]}>Người thân mở liên kết là xem được vị trí của bạn, không cần đăng nhập. Chỉ gửi cho người bạn tin; thu hồi được bất cứ lúc nào.</Text>
        </View>

        {fresh ? (
          <View style={{ borderRadius: 24, padding: 18, gap: 12, backgroundColor: colors.ac }}>
            <Text style={{ fontFamily: fonts.semi, fontSize: 10.5, letterSpacing: 1.4, color: colors.acInk, opacity: 0.75 }}>LIÊN KẾT MỚI · {scopeText(fresh.scope, raceName).toUpperCase()}</Text>
            <Text selectable style={{ fontFamily: fonts.display, fontSize: 19, lineHeight: 23, letterSpacing: -0.2, color: colors.acInk }}>{fresh.url}</Text>
            <Button title="Gửi liên kết" tone="inkOnAccent" height={48} onPress={() => void send(fresh.url)} />
            <Text style={{ fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.acInk, opacity: 0.8 }}>Chỉ hiện một lần. Mất thì bấm "Tạo lại" ở dưới. Giữ ngón tay lên địa chỉ để sao chép.</Text>
          </View>
        ) : null}

        <View style={{ gap: 8 }}>
          <Option
            icon={<Text style={{ fontFamily: fonts.body, fontSize: 20, color: colors.ink }}>∞</Text>}
            title="Mọi buổi chạy của bạn"
            sub="Liên kết chung, luôn mở buổi đang chạy"
            disabled={busy}
            onPress={() => void create({ kind: 'ALL_SESSIONS' })}
          />
          {raceId ? (
            <Option
              icon={<Text style={{ fontFamily: fonts.displayBold, fontSize: 15, color: colors.ink }}>R</Text>}
              title="Chỉ race này"
              sub="Người thân gửi được lời nhắn hẹn trước theo km, checkpoint hoặc thời gian chạy"
              disabled={busy}
              onPress={() => void create({ kind: 'RACE', raceId })}
            />
          ) : null}
          {sessionId ? (
            <Option icon={<Dot color={colors.bad} size={9} />} title="Chỉ buổi đang chạy" sub="Hết hạn 24 giờ sau khi kết thúc" disabled={busy} onPress={() => void create({ kind: 'SESSION', sessionId })} />
          ) : null}
          {error ? <Text style={s.err}>{error}</Text> : null}
        </View>

        <View style={{ gap: 8 }}>
          <SectionTitle style={{ marginBottom: 0, paddingHorizontal: 4 }}>Liên kết của bạn</SectionTitle>
          {!links ? <ActivityIndicator color={colors.ink} style={{ marginTop: 8 }} /> : null}
          {links?.length === 0 ? <Text style={[s.p, { fontSize: 14, paddingHorizontal: 4 }]}>Chưa có liên kết nào.</Text> : null}
          {links?.map((l) => {
            const active = l.status === 'ACTIVE';
            return (
              <View key={l.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 16, paddingRight: 14, borderRadius: 20, backgroundColor: colors.sf, borderWidth: 1, borderColor: colors.line, opacity: active ? 1 : 0.6 }}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ fontFamily: fonts.semi, fontSize: 14.5, color: colors.ink }} numberOfLines={1}>{scopeText(l.scope, raceName)}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Dot color={active ? colors.ok : colors.mut} size={6} />
                    <Text style={{ flexShrink: 1, fontFamily: fonts.body, fontSize: 12, color: colors.mut }}>
                      {active ? 'Đang hiệu lực' : `Đã thu hồi ${l.revokedAt ? when(l.revokedAt) : ''}`} · tạo {when(l.createdAt)}
                    </Text>
                  </View>
                </View>
                {active ? (
                  <View style={{ flexDirection: 'row', gap: 4 }}>
                    <Pressable disabled={busy} onPress={() => void regenerate(l)} style={({ pressed }) => ({ height: 34, paddingHorizontal: 11, borderRadius: 17, justifyContent: 'center', backgroundColor: pressed ? colors.ac : colors.sf2 })}>
                      <Text style={{ fontFamily: fonts.semi, fontSize: 12.5, color: colors.ink }}>Tạo lại</Text>
                    </Pressable>
                    <Pressable disabled={busy} onPress={() => revoke(l)} style={({ pressed }) => ({ height: 34, paddingHorizontal: 11, borderRadius: 17, justifyContent: 'center', backgroundColor: pressed ? colors.badbg : 'transparent' })}>
                      <Text style={{ fontFamily: fonts.semi, fontSize: 12.5, color: colors.bad }}>Thu hồi</Text>
                    </Pressable>
                  </View>
                ) : (
                  <Pressable disabled={busy} onPress={() => remove(l)} accessibilityLabel="Xoá liên kết" style={({ pressed }) => ({ height: 34, paddingHorizontal: 11, borderRadius: 17, justifyContent: 'center', backgroundColor: pressed ? colors.badbg : 'transparent' })}>
                    <Text style={{ fontFamily: fonts.semi, fontSize: 12.5, color: colors.bad }}>Xoá</Text>
                  </Pressable>
                )}
              </View>
            );
          })}
        </View>
        <Text style={[s.p, { fontSize: 12.5, lineHeight: 18, paddingHorizontal: 4 }]}>Liên kết của buổi chạy hết hạn 24 giờ sau khi buổi chạy kết thúc.</Text>
      </View>
    </ScrollView>
  );
}
