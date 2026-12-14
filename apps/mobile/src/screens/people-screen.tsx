import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, Share, Text, View } from 'react-native';
import {
  ApiError,
  getFeed,
  getPerson,
  getPersonRun,
  joinFriend,
  listFriends,
  myFriendLink,
  personImageSource,
  previewPerson,
  removeFriend,
  renewFriendLink,
  type Friend,
  type Invite,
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

/** Opens the phone's share sheet with the invite link. */
const shareInvite = (invite: Invite) => void Share.share({ message: `Kết bạn với mình trên RunCheer để xem buổi chạy của nhau: ${invite.url}` });

type FeedRow = Row & { person: PersonCard };

function Tabs({ tab, onTab, friends }: { tab: 'feed' | 'friends'; onTab: (t: 'feed' | 'friends') => void; friends?: number }) {
  const item = (key: 'feed' | 'friends', label: string) => (
    <Pressable
      key={key}
      onPress={() => onTab(key)}
      accessibilityRole="tab"
      accessibilityState={{ selected: tab === key }}
      style={{ flex: 1, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: tab === key ? colors.sf : 'transparent' }}
    >
      <Text style={{ fontFamily: fonts.semi, fontSize: 14.5, color: tab === key ? colors.ink : colors.mut }}>{label}</Text>
    </Pressable>
  );
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: 4, padding: 4, borderRadius: 18, backgroundColor: colors.sf2 }}>
      {item('feed', 'Bảng tin')}
      {item('friends', `Bạn bè${friends !== undefined ? ` ${friends}` : ''}`)}
    </View>
  );
}

/**
 * "Bạn chạy" (owner's decision 14/12/2026): the feed of friends' finished runs, and the friends tab with the invite
 * link (sent through the phone's share sheet), a box for a code, and the list. Opening a link and tapping "Kết bạn"
 * makes two Runners friends at once, both ways.
 */
export function PeopleScreen({ onBack, onOpenPerson, onSignedOut }: { onBack: () => void; onOpenPerson: (id: string) => void; onSignedOut: () => void }) {
  const [tab, setTab] = useState<'feed' | 'friends'>('feed');
  const [invite, setInvite] = useState<Invite>();
  const [friends, setFriends] = useState<Friend[]>();
  const [feed, setFeed] = useState<FeedRow[]>();
  const [next, setNext] = useState<number>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [found, setFound] = useState<{ person: PersonCard; relation: Relation }>();
  const [findError, setFindError] = useState<string>();
  const [open, setOpen] = useState<FeedRow>();

  const load = useCallback(async () => {
    setError(undefined);
    try {
      const [m, f] = await Promise.all([myFriendLink(), listFriends()]);
      setInvite(m);
      setFriends(f.friends);
    } catch (e) {
      const msg = await failure(e, onSignedOut, 'Không tải được danh sách bạn.');
      if (msg) setError(msg);
    }
  }, [onSignedOut]);

  /** One page of the feed; numbers are worked out on the phone by geo-core (`analyzeRun`). */
  const loadFeed = useCallback(
    async (before?: number) => {
      setBusy(true);
      try {
        const page = await getFeed(before);
        const rows = await Promise.all(
          page.items.map(async ({ person, session }) => {
            const result = await getPersonRun(person.id, session.id);
            return { person, result, view: analyzeRun(result) };
          }),
        );
        setFeed((old) => (before !== undefined ? [...(old ?? []), ...rows] : rows));
        setNext(page.next);
      } catch (e) {
        const msg = await failure(e, onSignedOut, 'Không tải được bảng tin.');
        if (msg) setError(msg);
      } finally {
        setBusy(false);
      }
    },
    [onSignedOut],
  );

  useEffect(() => {
    void load();
    void loadFeed();
  }, [load, loadFeed]);

  /** Runs a change, then reloads; a refusal shows as an alert. */
  const act = async (work: () => Promise<unknown>, title: string) => {
    setBusy(true);
    try {
      await work();
      await load();
      await loadFeed();
    } catch (e) {
      const msg = await failure(e, onSignedOut, 'Cần mạng để làm việc này.');
      if (msg) Alert.alert(title, msg);
    } finally {
      setBusy(false);
    }
  };

  const renew = () =>
    Alert.alert('Đổi link kết bạn?', 'Link cũ sẽ không dùng được nữa. Bạn bè hiện có vẫn giữ nguyên.', [
      { text: 'Giữ link cũ', style: 'cancel' },
      { text: 'Đổi link', onPress: () => void act(async () => setInvite(await renewFriendLink()), 'Không đổi được link') },
    ]);

  const find = async () => {
    const c = cleanCode(code);
    setFound(undefined);
    setFindError(undefined);
    if (c.length !== 8) return setFindError('Mã kết bạn gồm 8 chữ và số.');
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

  const join = () =>
    void act(async () => {
      setFound(await joinFriend(cleanCode(code)));
      setCode('');
    }, 'Không kết bạn được');

  if (open) return <RunResult row={open} owner={open.person.displayName} onBack={() => setOpen(undefined)} />;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 48, gap: 16 }} keyboardShouldPersistTaps="handled">
      <BackButton onPress={onBack} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <Text style={[s.h1, { marginBottom: 0, flexShrink: 1 }]} accessibilityRole="header">Bạn chạy</Text>
        <Button title="+ Mời bạn" onPress={() => invite && shareInvite(invite)} disabled={!invite} style={{ width: 132 }} height={48} />
      </View>
      {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
      <Tabs tab={tab} onTab={setTab} {...(friends ? { friends: friends.length } : {})} />

      {tab === 'feed' ? (
        <View style={{ gap: 18 }}>
          {!feed && !error ? <ActivityIndicator color={colors.ink} /> : null}
          {feed && feed.length === 0 ? (
            <Empty>{friends && friends.length === 0 ? 'Chưa có bạn nào. Bấm “Mời bạn” để gửi link kết bạn cho bạn chạy.' : 'Bạn bè chưa có buổi chạy nào kết thúc.'}</Empty>
          ) : null}
          {feed?.map((row) => (
            <View key={row.result.session.id} style={{ gap: 8 }}>
              <Pressable onPress={() => onOpenPerson(row.person.id)} accessibilityRole="button" accessibilityLabel={`Xem hồ sơ ${row.person.displayName}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'flex-start' }}>
                <PersonAvatar person={row.person} size={32} />
                <Text style={{ fontFamily: fonts.semi, fontSize: 15, color: colors.ink }}>{row.person.displayName}</Text>
              </Pressable>
              <RunCard row={row} onPress={() => setOpen(row)} />
            </View>
          ))}
          {next !== undefined ? <Button title="Xem thêm" tone="soft" onPress={() => void loadFeed(next)} busy={busy} height={48} /> : null}
        </View>
      ) : (
        <>
          <View style={{ backgroundColor: colors.blk, borderRadius: 24, padding: 18, gap: 10 }}>
            <Text style={{ fontFamily: fonts.semi, fontSize: 16, color: colors.onblk }}>Link kết bạn của bạn</Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.blkmut }}>
              Gửi cho bạn chạy qua Zalo, Messenger… Họ mở link, bấm “Kết bạn” là hai người xem được buổi chạy đã xong của nhau.
            </Text>
            {invite ? (
              <>
                <Text selectable style={{ fontFamily: fonts.body, fontSize: 13, color: colors.onblk }}>{invite.url}</Text>
                <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.blkmut }}>Dùng được tới {dayText(invite.expiresAt)}.</Text>
              </>
            ) : (
              <ActivityIndicator color={colors.onblk} style={{ alignSelf: 'flex-start' }} />
            )}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
              <Button title="Gửi link" onPress={() => invite && shareInvite(invite)} disabled={!invite} style={{ flex: 1 }} height={48} />
              <Button title="Đổi link" tone="soft" onPress={renew} disabled={!invite || busy} style={{ width: 110 }} height={48} />
            </View>
          </View>

          <View style={{ gap: 10 }}>
            <SectionTitle style={{ marginBottom: 0 }}>Bạn chạy gửi mã?</SectionTitle>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
              <View style={{ flex: 1 }}>
                <Field
                  value={code}
                  onChangeText={(v) => {
                    setCode(cleanCode(v));
                    setFound(undefined);
                    setFindError(undefined);
                  }}
                  placeholder="Mã 8 ký tự sau /u/"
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
                sub={found.relation === 'SELF' ? 'Đây là mã của bạn.' : found.relation === 'FRIEND' ? 'Hai bạn đã là bạn bè.' : 'Kết bạn thì hai người xem được buổi chạy đã xong của nhau.'}
                {...(found.relation === 'FRIEND' ? { onPress: () => onOpenPerson(found.person.id) } : {})}
              >
                {found.relation === 'NONE' ? <SmallButton title="Kết bạn" tone="accent" disabled={busy} onPress={join} /> : null}
              </PersonLine>
            ) : null}
          </View>

          <View style={{ gap: 8 }}>
            <SectionTitle {...(friends ? { count: friends.length } : {})} style={{ marginBottom: 0 }}>Bạn bè</SectionTitle>
            {!friends && !error ? <ActivityIndicator color={colors.ink} /> : null}
            {friends && friends.length === 0 ? <Empty>Chưa có bạn nào. Gửi link kết bạn ở trên.</Empty> : null}
            {friends?.map((p) => (
              <PersonLine key={p.id} person={p} sub={`Bạn từ ${dayText(p.since)}`} onPress={() => onOpenPerson(p.id)}>
                <SmallButton
                  title="Xoá bạn"
                  tone="bad"
                  disabled={busy}
                  onPress={() =>
                    Alert.alert(`Xoá ${p.displayName} khỏi bạn bè?`, 'Hai người không xem được buổi chạy của nhau nữa. Người kia không nhận thông báo.', [
                      { text: 'Giữ lại', style: 'cancel' },
                      { text: 'Xoá bạn', style: 'destructive', onPress: () => void act(() => removeFriend(p.id), 'Không xoá được') },
                    ])
                  }
                />
              </PersonLine>
            ))}
          </View>
        </>
      )}
      <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18, color: colors.mut }}>
        Bạn bè xem được tên, ảnh, ảnh bìa và các buổi chạy đã kết thúc của nhau (cả bản đồ). Không ai thấy email, nhịp tim, nhịp chân hay buổi đang chạy.
      </Text>
    </ScrollView>
  );
}

/** A friend's profile: cover, avatar, name, and their finished runs (read only); "Xoá bạn" at the end. */
export function PersonScreen({ personId, onBack, onSignedOut }: { personId: string; onBack: () => void; onSignedOut: () => void }) {
  const [person, setPerson] = useState<PersonProfile>();
  const [cover, setCover] = useState<Img | null>();
  const [rows, setRows] = useState<Row[]>();
  const [error, setError] = useState<string>();
  const [open, setOpen] = useState<Row>();
  const [removing, setRemoving] = useState(false);

  const remove = () => {
    if (!person) return;
    Alert.alert(`Xoá ${person.displayName} khỏi bạn bè?`, 'Hai người không xem được buổi chạy của nhau nữa. Người kia không nhận thông báo.', [
      { text: 'Giữ lại', style: 'cancel' },
      {
        text: 'Xoá bạn',
        style: 'destructive',
        onPress: () => {
          setRemoving(true);
          removeFriend(person.id).then(onBack, async (e: unknown) => {
            setRemoving(false);
            const msg = await failure(e, onSignedOut, 'Cần mạng để xoá bạn.');
            if (msg) Alert.alert('Không xoá được', msg);
          });
        },
      },
    ]);
  };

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
          setError(e instanceof ApiError && e.status === 404 ? 'Không tìm thấy người này, hoặc hai bạn không còn là bạn bè.' : msg);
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
                <Text style={{ fontFamily: fonts.displayBold, fontSize: 28, letterSpacing: -0.45, color: '#ffffff' }} numberOfLines={1} accessibilityRole="header">{person.displayName}</Text>
                <Text style={{ fontFamily: fonts.body, fontSize: 13.5, color: 'rgba(255,255,255,0.82)' }}>
                  {person.friendCount} bạn bè
                </Text>
              </View>
            </View>
          ) : null}
        </CoverPhoto>

        <View style={{ paddingHorizontal: 18, paddingTop: 18, gap: 14 }}>
          {error ? <Text style={[s.err, { marginTop: 0 }]}>{error}</Text> : null}
          {person ? <SectionTitle {...(rows ? { count: rows.length } : {})} style={{ marginBottom: 0 }}>Lịch sử</SectionTitle> : null}
          {!rows && !error ? <ActivityIndicator color={colors.ink} /> : null}
          {rows && rows.length === 0 ? <Empty>Người này chưa có buổi chạy nào kết thúc.</Empty> : null}
          {rows?.map((row) => <RunCard key={row.result.session.id} row={row} onPress={() => setOpen(row)} />)}
          {rows && rows.length > 0 ? (
            <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18, color: colors.mut }}>
              ESTIMATED: cự ly đo dọc tuyến GPX từ vị trí GPS đã khớp tuyến. FILE: số đọc từ file đồng hồ người này đã thêm. Nhịp tim và nhịp chân chỉ chủ tài khoản xem được.
            </Text>
          ) : null}
          {person && !error ? <Button title="Xoá bạn" tone="soft" onPress={remove} busy={removing} height={48} style={{ marginTop: 12 }} /> : null}
        </View>
      </ScrollView>
    </>
  );
}
