import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { ApiError, avatarSource, coverSource, deleteAccount, getMe, removeAvatar, removeCover, renameMe, uploadAvatar, uploadCover, type Profile } from '../api';
import { CoverPhoto, shrinkCover } from '../cover';
import { base64ToBytes } from '../base64';
import { clearAuth, readAuth, saveAuth } from '../storage';
import { colors, fonts, s } from '../theme';
import { BackButton, Button, Card, Field, Sheet } from '../ui';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

/** The Runner's own profile: display name (what spectators see), avatar, sign out, delete account. */
export function ProfileScreen({ onBack, onRenamed, onSignedOut }: { onBack: () => void; onRenamed: (displayName: string) => void; onSignedOut: () => void }) {
  const [profile, setProfile] = useState<Profile>();
  const [name, setName] = useState('');
  const [photo, setPhoto] = useState<{ uri: string; headers: Record<string, string> }>();
  const [cover, setCover] = useState<{ uri: string; headers: Record<string, string> }>();
  const [busy, setBusy] = useState<'name' | 'photo' | 'cover' | 'delete'>();
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState<string>();
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState('');

  const failed = useCallback(
    async (e: unknown, fallback: string) => {
      if (e instanceof ApiError && e.status === 401) {
        await clearAuth();
        return onSignedOut();
      }
      setError(e instanceof Error ? e.message : fallback);
    },
    [onSignedOut],
  );

  const show = useCallback(async (p: Profile) => {
    setProfile(p);
    setPhoto(p.hasAvatar ? await avatarSource(Date.now()) : undefined);
    setCover(p.hasCover ? await coverSource(p.coverUpdatedAt ?? Date.now()) : undefined);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const { profile: p } = await getMe();
        setName(p.displayName);
        await show(p);
      } catch (e) {
        await failed(e, 'Không tải được hồ sơ.');
      }
    })();
  }, [failed, show]);

  async function saveName() {
    setBusy('name');
    setError(undefined);
    setSaved(undefined);
    try {
      const { profile: p } = await renameMe(name);
      setName(p.displayName);
      await show(p);
      const auth = await readAuth();
      if (auth) await saveAuth({ ...auth, displayName: p.displayName });
      onRenamed(p.displayName);
      setSaved('Đã lưu tên.');
    } catch (e) {
      await failed(e, 'Không lưu được tên.');
    } finally {
      setBusy(undefined);
    }
  }

  async function pickPhoto() {
    setError(undefined);
    setSaved(undefined);
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7, base64: true });
    const asset = picked.canceled ? undefined : picked.assets[0];
    if (!asset?.base64) return;
    const bytes = base64ToBytes(asset.base64);
    if (bytes.length > MAX_AVATAR_BYTES) return setError('Ảnh lớn hơn 2 MB. Hãy chọn ảnh khác hoặc cắt nhỏ hơn.');
    setBusy('photo');
    try {
      await show((await uploadAvatar(bytes)).profile);
      setSaved('Đã đổi ảnh đại diện.');
    } catch (e) {
      await failed(e, 'Không tải ảnh lên được.');
    } finally {
      setBusy(undefined);
    }
  }

  /** Cover of the home screen: shrunk on the phone (1600 px JPEG) before upload. */
  async function pickCover() {
    setError(undefined);
    setSaved(undefined);
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    const asset = picked.canceled ? undefined : picked.assets[0];
    if (!asset) return;
    setBusy('cover');
    try {
      const bytes = await shrinkCover(asset.uri, asset.width, asset.height);
      await show((await uploadCover(bytes)).profile);
      setSaved('Đã đổi ảnh bìa.');
    } catch (e) {
      await failed(e, 'Không tải ảnh bìa lên được.');
    } finally {
      setBusy(undefined);
    }
  }

  async function defaultCover() {
    setBusy('cover');
    setError(undefined);
    setSaved(undefined);
    try {
      await show((await removeCover()).profile);
      setSaved('Đã dùng lại ảnh mặc định.');
    } catch (e) {
      await failed(e, 'Không đổi được ảnh bìa.');
    } finally {
      setBusy(undefined);
    }
  }

  function dropPhoto() {
    Alert.alert('Xoá ảnh đại diện?', undefined, [
      { text: 'Huỷ', style: 'cancel' },
      {
        text: 'Xoá',
        style: 'destructive',
        onPress: () =>
          void (async () => {
            setBusy('photo');
            setError(undefined);
            try {
              await show((await removeAvatar()).profile);
            } catch (e) {
              await failed(e, 'Không xoá được ảnh.');
            } finally {
              setBusy(undefined);
            }
          })(),
      },
    ]);
  }

  async function removeAccount() {
    setBusy('delete');
    setError(undefined);
    try {
      await deleteAccount(password);
      setDeleting(false);
      await clearAuth();
      onSignedOut();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401 && e.code === 'INVALID_CREDENTIALS') setError(e.message);
      else await failed(e, 'Không xoá được tài khoản.');
    } finally {
      setBusy(undefined);
    }
  }

  const initial = ((profile?.displayName ?? name).trim()[0] ?? '?').toUpperCase();

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 48, gap: 18 }}>
        <View style={{ gap: 14 }}>
          <BackButton onPress={onBack} />
          <Text style={s.h1} accessibilityRole="header">Hồ sơ</Text>
        </View>

        {!profile ? (
          error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : <ActivityIndicator color={colors.ink} />
        ) : (
          <>
            <Card style={{ alignItems: 'center', gap: 12, padding: 20 }}>
              <View style={{ width: 104, height: 104, borderRadius: 52, overflow: 'hidden', backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
                {photo ? (
                  <Image source={photo} style={{ width: 104, height: 104 }} accessibilityLabel="Ảnh đại diện" />
                ) : (
                  <Text style={{ fontFamily: fonts.display, fontSize: 44, color: colors.bg }}>{initial}</Text>
                )}
                {busy === 'photo' ? (
                  <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' }}>
                    <ActivityIndicator color="#fff" />
                  </View>
                ) : null}
              </View>
              <Text style={{ fontFamily: fonts.body, fontSize: 14, color: colors.mut }}>{profile.email}</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable onPress={() => void pickPhoto()} disabled={busy !== undefined} style={({ pressed }) => [chip, pressed && { backgroundColor: colors.sf2 }]}>
                  <Text style={chipText}>{profile.hasAvatar ? 'Đổi ảnh' : 'Thêm ảnh'}</Text>
                </Pressable>
                {profile.hasAvatar ? (
                  <Pressable onPress={dropPhoto} disabled={busy !== undefined} style={({ pressed }) => [chip, pressed && { backgroundColor: colors.sf2 }]}>
                    <Text style={[chipText, { color: colors.bad }]}>Xoá ảnh</Text>
                  </Pressable>
                ) : null}
              </View>
              <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.mut, textAlign: 'center' }}>PNG, JPEG hoặc WebP, tối đa 2 MB. Chỉ bạn xem được ảnh này.</Text>
            </Card>

            <Card style={{ gap: 12, padding: 0 }}>
              <CoverPhoto key={cover?.uri ?? 'default'} source={cover} height={150}>
                {busy === 'cover' ? (
                  <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' }}>
                    <ActivityIndicator color="#fff" />
                  </View>
                ) : null}
              </CoverPhoto>
              <View style={{ paddingHorizontal: 18, paddingBottom: 18, gap: 10 }}>
                <Text style={{ fontFamily: fonts.semi, fontSize: 15, color: colors.ink }}>Ảnh bìa</Text>
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  <Pressable onPress={() => void pickCover()} disabled={busy !== undefined} style={({ pressed }) => [chip, pressed && { backgroundColor: colors.sf2 }]}>
                    <Text style={chipText}>Chọn ảnh</Text>
                  </Pressable>
                  {profile.hasCover ? (
                    <Pressable onPress={() => void defaultCover()} disabled={busy !== undefined} style={({ pressed }) => [chip, pressed && { backgroundColor: colors.sf2 }]}>
                      <Text style={chipText}>Dùng ảnh mặc định</Text>
                    </Pressable>
                  ) : null}
                </View>
                <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18, color: colors.mut }}>Hiện ở trang chủ app và trang "Race của bạn" trên web. Ảnh được thu nhỏ trên máy rồi lưu riêng tư; cổ động viên không thấy.</Text>
              </View>
            </Card>

            <Card style={{ gap: 12, padding: 18 }}>
              <Field label="Tên hiển thị" hint="cổ động viên thấy tên này" value={name} onChangeText={setName} maxLength={40} textContentType="name" />
              <Button title="Lưu tên" tone="ink" busy={busy === 'name'} disabled={!name.trim() || name.trim() === profile.displayName || busy !== undefined} onPress={() => void saveName()} />
            </Card>

            {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
            {saved ? <Text style={{ color: colors.ok, fontFamily: fonts.medium, fontSize: 14 }}>{saved}</Text> : null}

            <Pressable
              onPress={() => void clearAuth().then(onSignedOut)}
              style={({ pressed }) => ({ height: 52, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 16, backgroundColor: pressed ? colors.sf2 : colors.sf, borderWidth: 1, borderColor: colors.line })}
            >
              <Text style={{ fontFamily: fonts.semi, fontSize: 15, color: colors.ink }}>Đăng xuất</Text>
            </Pressable>
            <Pressable onPress={() => { setPassword(''); setError(undefined); setDeleting(true); }} style={{ padding: 12, alignItems: 'center' }}>
              <Text style={{ fontFamily: fonts.semi, fontSize: 14, color: colors.bad }}>Xoá tài khoản</Text>
            </Pressable>
          </>
        )}
      </ScrollView>

      <Sheet open={deleting} onClose={() => setDeleting(false)} title="Xoá tài khoản">
        <Text style={[s.p, { fontSize: 14, lineHeight: 21 }]}>
          Xoá vĩnh viễn tài khoản cùng mọi race, buổi chạy, liên kết chia sẻ, lời nhắn, file giọng nói và ảnh. Không khôi phục được.
        </Text>
        <Field label="Nhập mật khẩu để xác nhận" value={password} onChangeText={setPassword} secureTextEntry textContentType="password" />
        {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
        <Button title="Xoá vĩnh viễn" tone="bad" busy={busy === 'delete'} disabled={!password} onPress={() => void removeAccount()} />
      </Sheet>
    </KeyboardAvoidingView>
  );
}

const chip = { height: 38, paddingHorizontal: 16, borderRadius: 19, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.sf, justifyContent: 'center' as const };
const chipText = { fontFamily: fonts.semi, fontSize: 14, color: colors.ink };
