import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { FeedItem, RunMessages } from './engine/types';
import { colors, fonts } from './theme';
import { SectionTitle, Sheet } from './ui';

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

function Meta({ item, onLime }: { item: FeedItem; onLime?: boolean }) {
  const parts = [item.authorName ?? 'Cổ động viên', hhmm(item.at), ...(item.mark ? [item.mark] : [])];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: onLime ? 'rgba(18,19,20,0.7)' : colors.mut }}>{parts.join(' · ')}</Text>
      {item.outcome === 'SHOW_LATE' ? <Pill text="trễ" /> : null}
      {item.outcome === 'INBOX' ? <Pill text="hộp thư" /> : null}
    </View>
  );
}

function Pill({ text }: { text: string }) {
  return (
    <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 7, backgroundColor: colors.sf2 }}>
      <Text style={{ fontFamily: fonts.semi, fontSize: 10.5, color: colors.ink }}>{text}</Text>
    </View>
  );
}

function Row({ item, first }: { item: FeedItem; first?: boolean }) {
  return (
    <View style={{ gap: 4, paddingVertical: 12, paddingHorizontal: 16, borderTopWidth: first ? 0 : 1, borderTopColor: colors.line }}>
      <Text style={{ fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.ink }}>{item.text}</Text>
      <Meta item={item} />
    </View>
  );
}

/**
 * Spectators' messages on the run screen (FR-065/066): the newest shown one large, the rest in a list. Text only,
 * never read aloud. Inbox messages (too late, or too many at once) are listed but never popped up.
 */
export function MessagesPanel({ messages, onToggleMute }: { messages: RunMessages | undefined; onToggleMute: (muted: boolean) => void }) {
  const [all, setAll] = useState(false);
  const feed = [...(messages?.feed ?? [])].reverse();
  const muted = messages?.muted === true;
  const waiting = (messages?.scheduled.length ?? 0) - Object.keys(messages?.delivered ?? {}).filter((id) => messages?.scheduled.some((m) => m.id === id)).length;
  const latest = feed.find((x) => x.outcome !== 'INBOX');
  const rest = feed.filter((x) => x !== latest);
  const inbox = feed.filter((x) => x.outcome === 'INBOX').length;

  return (
    <View style={{ gap: 8, marginTop: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 }}>
        <SectionTitle style={{ marginBottom: 0 }} {...(feed.length > 0 ? { count: feed.length } : {})}>
          Lời nhắn
        </SectionTitle>
        <Pressable
          onPress={() => onToggleMute(!muted)}
          accessibilityRole="switch"
          accessibilityState={{ checked: !muted }}
          accessibilityLabel="Thông báo lời nhắn"
          style={({ pressed }) => ({ height: 32, paddingHorizontal: 12, borderRadius: 16, justifyContent: 'center', backgroundColor: muted ? colors.sf2 : colors.ink, opacity: pressed ? 0.8 : 1 })}
        >
          <Text style={{ fontFamily: fonts.semi, fontSize: 12.5, color: muted ? colors.ink : colors.onblk }}>{muted ? 'Thông báo: tắt' : 'Thông báo: bật'}</Text>
        </Pressable>
      </View>

      {latest ? (
        <View style={{ borderRadius: 24, backgroundColor: colors.ac, paddingHorizontal: 18, paddingVertical: 16, gap: 8 }}>
          <Text style={{ fontFamily: fonts.display, fontSize: 22, lineHeight: 27, letterSpacing: -0.6, color: colors.acInk }}>{latest.text}</Text>
          <Meta item={latest} onLime />
        </View>
      ) : (
        <View style={{ borderRadius: 20, borderWidth: 1, borderColor: colors.line, borderStyle: 'dashed', paddingHorizontal: 16, paddingVertical: 14 }}>
          <Text style={{ fontFamily: fonts.body, fontSize: 13.5, lineHeight: 20, color: colors.mut }}>
            {waiting > 0 ? `${waiting} lời nhắn hẹn trước sẽ hiện khi bạn tới mốc.` : 'Chưa có lời nhắn.'} Lời nhắn tức thời từ người thân hiện ở đây khi có mạng.
          </Text>
        </View>
      )}

      {rest.length > 0 ? (
        <View style={{ borderRadius: 20, backgroundColor: colors.sf, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }}>
          {rest.slice(0, 2).map((item, i) => (
            <Row key={item.id} item={item} first={i === 0} />
          ))}
          {rest.length > 2 ? (
            <Pressable onPress={() => setAll(true)} accessibilityRole="button" style={({ pressed }) => ({ paddingVertical: 12, paddingHorizontal: 16, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: pressed ? colors.sf2 : 'transparent' })}>
              <Text style={{ fontFamily: fonts.semi, fontSize: 13.5, color: colors.ink }}>Xem tất cả ({feed.length})</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {latest && waiting > 0 ? <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.mut, paddingHorizontal: 6 }}>Còn {waiting} lời nhắn hẹn trước chưa tới mốc.</Text> : null}
      {inbox > 0 ? <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.mut, paddingHorizontal: 6 }}>"hộp thư": tới trễ hoặc tới cùng lúc nhiều lời nhắn, nên không bật thông báo.</Text> : null}
      {messages?.syncProblem ? <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.mut, paddingHorizontal: 6 }}>{messages.syncProblem}</Text> : null}

      <Sheet open={all} onClose={() => setAll(false)} title="Tất cả lời nhắn">
        <View style={{ borderRadius: 20, backgroundColor: colors.bg, overflow: 'hidden' }}>
          {feed.map((item, i) => (
            <Row key={item.id} item={item} first={i === 0} />
          ))}
        </View>
      </Sheet>
    </View>
  );
}

/** One line for the "Sẵn sàng" screen: how many messages are on the phone (FR-064 "đã tải"). */
export function downloadedText(messages: RunMessages | undefined): { done: boolean; value: string } {
  if (!messages || messages.syncedAt === undefined) return { done: false, value: 'chưa tải được' };
  return { done: true, value: `${messages.scheduled.length} lời nhắn · lúc ${hhmm(messages.syncedAt)}` };
}
