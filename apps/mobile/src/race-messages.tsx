import { describeTrigger, reviewReason, type Checkpoint } from '@runcheer/geo-core';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { ApiError, setMessageHidden } from './api';
import type { RemoteMessage } from './engine/types';
import { raceMessages } from './races';
import { colors, fonts, s } from './theme';
import { hasVoice, playVoice } from './voices';
import { SectionTitle } from './ui';

const REVIEW_TEXT = { BEYOND_ROUTE: 'Cần xem lại: mốc km vượt quá tuyến hiện tại, sẽ không hiện.', CHECKPOINT_GONE: 'Cần xem lại: checkpoint không còn trên tuyến, sẽ không hiện.' } as const;
const when = (ms: number) => new Date(ms).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

/**
 * FR-064 / FR-067 on the race screen: the Runner reads every scheduled message before the run and hides the ones
 * they do not want; a hidden message never shows. Messages whose mark no longer fits the route are flagged.
 */
export function RaceMessages({ raceId, checkpoints, totalMeters, onSignedOut }: { raceId: string; checkpoints: Checkpoint[]; totalMeters: number; onSignedOut?: () => void }) {
  const [list, setList] = useState<{ messages: RemoteMessage[]; at: number; offline: boolean } | null>();
  const [busyId, setBusyId] = useState<string>();
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    try {
      setList(await raceMessages(raceId));
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onSignedOut?.();
      setList(null);
    }
  }, [raceId, onSignedOut]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggle(m: RemoteMessage) {
    setBusyId(m.id);
    setError(undefined);
    try {
      await setMessageHidden(m.id, !m.hidden);
      await load();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onSignedOut?.();
      else setError(e instanceof Error ? e.message : 'Có lỗi xảy ra.');
    } finally {
      setBusyId(undefined);
    }
  }

  const scheduled = (list?.messages ?? []).filter((m) => m.kind === 'SCHEDULED' && m.trigger);

  return (
    <View>
      <SectionTitle {...(scheduled.length > 0 ? { count: scheduled.length } : {})}>Lời nhắn hẹn trước</SectionTitle>
      {list === undefined ? <ActivityIndicator color={colors.ink} style={{ alignSelf: 'flex-start' }} /> : null}
      {list === null ? <Text style={[s.p, { fontSize: 14 }]}>Chưa tải được lời nhắn (cần mạng).</Text> : null}
      {list && scheduled.length === 0 ? (
        <Text style={[s.p, { fontSize: 14 }]}>Chưa có lời nhắn. Người thân mở liên kết của race để hẹn lời nhắn theo km, checkpoint hoặc thời gian chạy.</Text>
      ) : null}
      {scheduled.map((m) => {
        const review = reviewReason(m.trigger!, totalMeters, checkpoints);
        return (
          <View key={m.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: colors.line, opacity: m.hidden ? 0.55 : 1 }}>
            <View style={{ flex: 1, gap: 3 }}>
              {m.text ? <Text style={{ fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 20, color: colors.ink, textDecorationLine: m.hidden ? 'line-through' : 'none' }}>{m.text}</Text> : null}
              {m.audio ? (
                hasVoice(m.id) ? (
                  <Pressable onPress={() => void playVoice(m.id, m.audio?.durationMs)} accessibilityRole="button" style={({ pressed }) => ({ alignSelf: 'flex-start', paddingHorizontal: 12, height: 32, borderRadius: 16, justifyContent: 'center', backgroundColor: pressed ? colors.sf2 : colors.ink })}>
                    <Text style={{ fontFamily: fonts.semi, fontSize: 12.5, color: colors.onblk }}>▶ Nghe · {Math.max(1, Math.round(m.audio.durationMs / 1000))} giây</Text>
                  </Pressable>
                ) : (
                  <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.mut }}>Ghi âm {Math.max(1, Math.round(m.audio.durationMs / 1000))} giây (chưa tải về máy)</Text>
                )
              ) : null}
              <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.mut }}>
                {describeTrigger(m.trigger!, checkpoints)} · {m.authorName ?? 'Cổ động viên'}
                {m.hidden ? ' · đã ẩn' : ''}
              </Text>
              {review ? <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.bad }}>{REVIEW_TEXT[review]}</Text> : null}
            </View>
            <Pressable
              onPress={() => void toggle(m)}
              disabled={busyId !== undefined}
              accessibilityRole="button"
              accessibilityLabel={m.hidden ? 'Hiện lại lời nhắn' : 'Ẩn lời nhắn'}
              style={({ pressed }) => ({ height: 36, minWidth: 64, paddingHorizontal: 12, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? colors.sf2 : 'transparent', borderWidth: 1.5, borderColor: colors.ink })}
            >
              {busyId === m.id ? <ActivityIndicator color={colors.ink} /> : <Text style={{ fontFamily: fonts.semi, fontSize: 13, color: colors.ink }}>{m.hidden ? 'Hiện' : 'Ẩn'}</Text>}
            </Pressable>
          </View>
        );
      })}
      {error ? <Text style={s.err}>{error}</Text> : null}
      {list && scheduled.length > 0 ? (
        <Text style={{ fontFamily: fonts.body, fontSize: 12, lineHeight: 18, color: colors.mut, marginTop: 10, paddingHorizontal: 4 }}>
          {list.offline ? `Bản lưu trên máy lúc ${when(list.at)} (không có mạng). ` : ''}Lời nhắn đã ẩn không bao giờ hiện. Trong lúc chạy, chữ hiện trên màn hình và thông báo (không đọc thành tiếng); ghi âm được tự phát thành tiếng.
        </Text>
      ) : null}
    </View>
  );
}
