import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, Share, Text, View } from 'react-native';
import {
  acceptFollower,
  ApiError,
  getPerson,
  getPersonRun,
  listFollows,
  myProfileCode,
  personImageSource,
  previewPerson,
  removeFollower,
  renewProfileCode,
  requestFollow,
  unfollow,
  type FollowLists,
  type PersonCard,
  type PersonProfile,
  type Relation,
} from '../api';
import { CoverPhoto } from '../cover';
import { analyzeRun } from '../run-view';
import { clearAuth } from '../storage';
import { colors, fonts, s } from '../theme';
import { BackButton, Button, Card, Chevron, Field, SectionTitle } from '../ui';
import { RunCard, RunResult, type Row } from './history-screen';

type Img = { uri: string; headers: Record<string, string> };

/** What people paste from a message: letters and digits only, 8 at most (same as the web). */
const cleanCode = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
const dayText = (ms: number) => new Date(ms).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' });

/** 401: the sign-in expired, back to the sign-in screen. Anything else: the message to show. */
async function failure(e: unknown, onSignedOut: () => void, fallback: string): Promise<string | undefined> {
  if (e instanceof ApiError && e.status === 401) {
    await clearAuth();
    onSignedOut();
    return undefined;
  }
  return e instanceof Error ? e.message : fallback;
}

/** Another person's avatar (private file, loaded with the sign-in header); the initial while loading or without one. */
export function PersonAvatar({ person, size, ring }: { person: Pick<PersonCard, 'id' | 'displayName' | 'hasAvatar'>; size: number; ring?: boolean }) {
  const [src, setSrc] = useState<Img>();
  useEffect(() => {
    let live = true;
    if (person.hasAvatar) void personImageSource(person.id, 'avatar', 1).then((x) => live && setSrc(x));
    return () => {
      live = false;
    };
  }, [person.id, person.hasAvatar]);
  const initial = (person.displayName.trim()[0] ?? '?').toUpperCase();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', ...(ring ? { borderWidth: 2.5, borderColor: 'rgba(255,255,255,0.92)' } : {}) }}>
      <Text style={{ fontFamily: fonts.display, fontSize: size * 0.42, color: colors.bg }}>{initial}</Text>
      {src ? <Image source={src} style={{ position: 'absolute', width: size, height: size }} resizeMode="cover" accessibilityIgnoresInvertColors onError={() => setSrc(undefined)} /> : null}
    </View>
  );
}

function PersonLine({ person, sub, onPress, children }: { person: PersonCard; sub?: string; onPress?: () => void; children?: ReactNode }) {
  const body = (
    <>
      <PersonAvatar person={person} size={44} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: fonts.semi, fontSize: 15.5, color: colors.ink }} numberOfLines={1}>{person.displayName}</Text>
        {sub ? <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.mut }}>{sub}</Text> : null}
      </View>
    </>
  );
  return (
    <Card style={{ paddingVertical: 10, paddingLeft: 12, paddingRight: 8, gap: 10 }}>
      {onPress ? (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`Xem hồ sơ ${person.displayName}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {body}
          <Chevron />
        </Pressable>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>{body}</View>
      )}
      {children ? <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'flex-end' }}>{children}</View> : null}
    </Card>
  );
}

function SmallButton({ title, onPress, tone = 'plain', disabled }: { title: string; onPress: () => void; tone?: 'accent' | 'plain' | 'bad'; disabled?: boolean }) {
  const bg = tone === 'accent' ? colors.ac : 'transparent';
  const fg = tone === 'bad' ? colors.bad : colors.ink;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => ({ height: 38, paddingHorizontal: 14, borderRadius: 19, justifyContent: 'center', backgroundColor: pressed ? (tone === 'bad' ? colors.badbg : colors.sf2) : bg, borderWidth: tone === 'accent' ? 0 : 1, borderColor: colors.line, opacity: disabled ? 0.5 : 1 })}
    >
      <Text style={{ fontFamily: fonts.semi, fontSize: 13.5, color: fg }}>{title}</Text>
    </Pressable>
  );
}

const Empty = ({ children }: { children: string }) => (
  <Text style={[s.p, { padding: 14, borderRadius: 18, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.line }]}>{children}</Text>
);

/**
 * "Bạn chạy": the own profile link (sent through the phone's share sheet), a code box to follow someone, follow
 * requests to accept, followers, and the people followed. Following needs the other person's approval.
 */
export function PeopleScreen({ onBack, onOpenPerson, onSignedOut }: { onBack: () => void; onOpenPerson: (id: string) => void; onSignedOut: () => void }) {
  const [mine, setMine] = useState<{ code: string; url: string }>();
  const [lists, setLists] = useState<FollowLists>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [found, setFound] = useState<{ person: PersonCard; relation: Relation }>();
  const [findError, setFindError] = useState<string>();

  const load = useCallback(async () => {
    setError(undefined);
    try {
      const [m, l] = await Promise.all([myProfileCode(), listFollows()]);
      setMine(m);
      setLists(l);
    } catch (e) {
      const msg = await failure(e, onSignedOut, 'Không tải được danh sách.');
      if (msg) setError(msg);
    }
  }, [onSignedOut]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Runs a change, then reloads the lists; a refusal shows as an alert. */
  const act = async (work: () => Promise<unknown>, title: string) => {
    setBusy(true);
    try {
      await work();
      await load();
    } catch (e) {
      const msg = await failure(e, onSignedOut, 'Cần mạng để làm việc này.');
      if (msg) Alert.alert(title, msg);
    } finally {
      setBusy(false);
    }
  };

  const shareLink = () => {
    if (!mine) return;
    void Share.share({ message: `Theo dõi mình trên RunCheer (mã ${mine.code}): ${mine.url}` });
  };

  const renew = () =>
    Alert.alert('Đổi mã hồ sơ?', 'Link và mã cũ sẽ không dùng được nữa. Người đang theo dõi bạn vẫn giữ nguyên.', [
      { text: 'Giữ mã cũ', style: 'cancel' },
      { text: 'Đổi mã', onPress: () => void act(async () => setMine(await renewProfileCode()), 'Không đổi được mã') },
    ]);

  const find = async () => {
    const c = cleanCode(code);
    setFound(undefined);
    setFindError(undefined);
    if (c.length !== 8) return setFindError('Mã hồ sơ gồm 8 chữ và số.');
    setBusy(true);
    try {
      setFound(await previewPerson(c));
    } catch (e) {
      const msg = await failure(e, onSignedOut, 'Không tìm được mã này.');
      if (msg) setFindError(msg);
    } finally {
      setBusy(false);
    }
  };

  const send = () =>
    void act(async () => {
      const r = await requestFollow(cleanCode(code));
      setFound(r);
    }, 'Không gửi được lời mời');

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 48, gap: 16 }} keyboardShouldPersistTaps="handled">
      <BackButton onPress={onBack} />
      <View>
        <Text style={[s.h1, { marginBottom: 4 }]} accessibilityRole="header">Bạn chạy</Text>
        <Text style={s.p}>Người theo dõi bạn xem được tên, ảnh, ảnh bìa và các buổi chạy đã kết thúc của bạn (cả bản đồ). Không thấy email, nhịp tim, nhịp chân hay buổi đang chạy.</Text>
      </View>
      {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}

      <View style={{ backgroundColor: colors.blk, borderRadius: 24, padding: 18, gap: 10 }}>
        <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.blkmut }}>Mã hồ sơ của bạn</Text>
        {mine ? (
          <Text selectable style={{ fontFamily: fonts.displayBold, fontSize: 34, letterSpacing: 3, color: colors.onblk }}>{mine.code}</Text>
        ) : (
          <ActivityIndicator color={colors.onblk} style={{ alignSelf: 'flex-start' }} />
        )}
        <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18, color: colors.blkmut }}>Gửi link hoặc mã cho bạn chạy. Họ gửi lời mời, bạn chấp nhận thì họ mới xem được.</Text>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
          <Button title="Gửi link hồ sơ" onPress={shareLink} disabled={!mine} style={{ flex: 1 }} height={48} />
          <Button title="Đổi mã" tone="soft" onPress={renew} disabled={!mine || busy} style={{ width: 110 }} height={48} />
        </View>
      </View>

      <View style={{ gap: 10 }}>
        <SectionTitle style={{ marginBottom: 0 }}>Theo dõi một người</SectionTitle>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field
              value={code}
              onChangeText={(v) => {
                setCode(cleanCode(v));
                setFound(undefined);
                setFindError(undefined);
              }}
              placeholder="Mã 8 ký tự"
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={12}
              onSubmitEditing={() => void find()}
            />
          </View>
          <Button title="Tìm" tone="ink" onPress={() => void find()} busy={busy && !found} style={{ width: 80 }} height={52} />
        </View>
        {findError ? <Text style={[s.err, { marginTop: 0 }]}>{findError}</Text> : null}
        {found ? (
          <PersonLine
            person={found.person}
            sub={found.relation === 'SELF' ? 'Đây là mã của bạn.' : found.relation === 'PENDING' ? 'Đã gửi lời mời, chờ người này chấp nhận.' : found.relation === 'ACCEPTED' ? 'Bạn đang theo dõi người này.' : undefined}
            {...(found.relation === 'ACCEPTED' ? { onPress: () => onOpenPerson(found.person.id) } : {})}
          >
            {found.relation === 'NONE' ? <SmallButton title="Gửi lời mời theo dõi" tone="accent" disabled={busy} onPress={send} /> : null}
          </PersonLine>
        ) : null}
      </View>

      {!lists && !error ? <ActivityIndicator color={colors.ink} /> : null}
      {lists ? (
        <>
          <View style={{ gap: 8 }}>
            <SectionTitle count={lists.requests.length} style={{ marginBottom: 0 }}>Lời mời theo dõi</SectionTitle>
            {lists.requests.length === 0 ? <Empty>Chưa có lời mời nào.</Empty> : null}
            {lists.requests.map((p) => (
              <PersonLine key={p.id} person={p} sub={`Gửi ngày ${dayText(p.at)}`}>
                <SmallButton title="Từ chối" disabled={busy} onPress={() => void act(() => removeFollower(p.id), 'Không từ chối được')} />
                <SmallButton title="Chấp nhận" tone="accent" disabled={busy} onPress={() => void act(() => acceptFollower(p.id), 'Không chấp nhận được')} />
              </PersonLine>
            ))}
          </View>

          <View style={{ gap: 8 }}>
            <SectionTitle count={lists.followers.length} style={{ marginBottom: 0 }}>Người theo dõi bạn</SectionTitle>
            {lists.followers.length === 0 ? <Empty>Chưa có ai. Gửi link hồ sơ cho bạn chạy để họ theo dõi bạn.</Empty> : null}
            {lists.followers.map((p) => (
              <PersonLine key={p.id} person={p} sub={`Theo dõi từ ${dayText(p.since)}`}>
                <SmallButton
                  title="Xoá"
                  tone="bad"
                  disabled={busy}
                  onPress={() =>
                    Alert.alert(`Xoá ${p.displayName} khỏi người theo dõi?`, 'Người này không xem được hồ sơ và lịch sử của bạn nữa. Họ không nhận thông báo.', [
                      { text: 'Giữ lại', style: 'cancel' },
                      { text: 'Xoá', style: 'destructive', onPress: () => void act(() => removeFollower(p.id), 'Không xoá được') },
                    ])
                  }
                />
              </PersonLine>
            ))}
          </View>

          <View style={{ gap: 8 }}>
            <SectionTitle count={lists.following.length} style={{ marginBottom: 0 }}>Đang theo dõi</SectionTitle>
            {lists.following.length === 0 ? <Empty>Bạn chưa theo dõi ai. Nhập mã hồ sơ của bạn chạy ở trên.</Empty> : null}
            {lists.following.map((p) => (
              <PersonLine
                key={p.id}
                person={p}
                sub={p.status === 'PENDING' ? 'Chờ chấp nhận' : `Từ ${dayText(p.at)}`}
                {...(p.status === 'ACCEPTED' ? { onPress: () => onOpenPerson(p.id) } : {})}
              >
                <SmallButton
                  title={p.status === 'PENDING' ? 'Huỷ lời mời' : 'Bỏ theo dõi'}
                  disabled={busy}
                  onPress={() =>
                    p.status === 'PENDING'
                      ? void act(() => unfollow(p.id), 'Không huỷ được')
                      : Alert.alert(`Bỏ theo dõi ${p.displayName}?`, 'Muốn xem lại thì phải gửi lời mời mới.', [
                          { text: 'Giữ lại', style: 'cancel' },
                          { text: 'Bỏ theo dõi', style: 'destructive', onPress: () => void act(() => unfollow(p.id), 'Không bỏ theo dõi được') },
                        ])
                  }
                />
              </PersonLine>
            ))}
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}

/** Another Runner's profile, seen by an accepted follower: cover, avatar, name, and their finished runs (read only). */
export function PersonScreen({ personId, onBack, onSignedOut }: { personId: string; onBack: () => void; onSignedOut: () => void }) {
  const [person, setPerson] = useState<PersonProfile>();
  const [cover, setCover] = useState<Img | null>();
  const [rows, setRows] = useState<Row[]>();
  const [error, setError] = useState<string>();
  const [open, setOpen] = useState<Row>();

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const { person: p, sessions } = await getPerson(personId);
        if (!live) return;
        setPerson(p);
        setCover(p.hasCover ? ((await personImageSource(p.id, 'cover', p.coverUpdatedAt ?? 1)) ?? null) : null);
        const results = await Promise.all(sessions.slice(0, 50).map((x) => getPersonRun(personId, x.id)));
        if (live) setRows(results.map((result) => ({ result, view: analyzeRun(result) })));
      } catch (e) {
        const msg = await failure(e, onSignedOut, 'Không tải được hồ sơ.');
        if (live && msg) {
          setError(e instanceof ApiError && e.status === 404 ? 'Không tìm thấy người này, hoặc bạn không còn theo dõi họ.' : msg);
          setCover(null);
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [personId, onSignedOut]);

  if (open && person) return <RunResult row={open} owner={person.displayName} onBack={() => setOpen(undefined)} />;

  return (
    <>
      <StatusBar style="light" />
      <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingBottom: 48 }}>
        <CoverPhoto source={cover ?? undefined} pending={cover === undefined} height={300} rounded={30}>
          <View style={{ position: 'absolute', top: 56, left: 18 }}>
            <BackButton onPress={onBack} tone="glassDark" />
          </View>
          {person ? (
            <View style={{ position: 'absolute', left: 18, right: 18, bottom: 34, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <PersonAvatar person={person} size={58} ring />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontFamily: fonts.displayBold, fontSize: 28, letterSpacing: -0.9, color: '#ffffff' }} numberOfLines={1} accessibilityRole="header">{person.displayName}</Text>
                <Text style={{ fontFamily: fonts.body, fontSize: 13.5, color: 'rgba(255,255,255,0.82)' }}>
                  {person.followerCount} người theo dõi · theo dõi {person.followingCount}
                </Text>
              </View>
            </View>
          ) : null}
        </CoverPhoto>

        <View style={{ paddingHorizontal: 18, paddingTop: 18, gap: 14 }}>
          {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
          {person ? <SectionTitle {...(rows ? { count: rows.length } : {})} style={{ marginBottom: 0 }}>Lịch sử race</SectionTitle> : null}
          {!rows && !error ? <ActivityIndicator color={colors.ink} /> : null}
          {rows && rows.length === 0 ? <Empty>Người này chưa có buổi chạy nào kết thúc.</Empty> : null}
          {rows?.map((row) => <RunCard key={row.result.session.id} row={row} onPress={() => setOpen(row)} />)}
          {rows && rows.length > 0 ? (
            <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18, color: colors.mut }}>
              ESTIMATED: cự ly đo dọc tuyến GPX từ vị trí GPS đã khớp tuyến. FILE: số đọc từ file đồng hồ người này đã thêm. Nhịp tim và nhịp chân chỉ chủ tài khoản xem được.
            </Text>
          ) : null}
        </View>
      </ScrollView>
    </>
  );
}
