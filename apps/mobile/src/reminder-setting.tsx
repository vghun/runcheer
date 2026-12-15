import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { askNotificationPermission } from './notifications';
import { colors, fonts } from './theme';
import { Button, Icon, RoundButton, Sheet } from './ui';
import { reminderTimeText, stepReminder, type ReminderSettings } from './workout-reminder-plan';
import { loadReminderSettings, saveReminderSettings } from './workout-reminders';

/**
 * "Nhắc bài tập lúc 07:00" on the Today screen: one line, and a sheet to switch it off or pick the time (every 15
 * minutes, 05:00–10:00). Kept on this phone only.
 */
export function ReminderSetting() {
  const [settings, setSettings] = useState<ReminderSettings>();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ReminderSettings>();
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    void loadReminderSettings().then(async (s) => {
      setSettings(s);
      // On by default: ask once for the permission the first time the line shows.
      if (s.on) setDenied(!(await askNotificationPermission().catch(() => false)));
    });
  }, []);

  if (!settings) return null;
  const save = async () => {
    if (!draft) return;
    setBusy(true);
    await saveReminderSettings(draft);
    if (draft.on) setDenied(!(await askNotificationPermission().catch(() => false)));
    setSettings(draft);
    setBusy(false);
    setOpen(false);
  };

  return (
    <>
      <Pressable
        onPress={() => {
          setDraft(settings);
          setOpen(true);
        }}
        accessibilityRole="button"
        accessibilityLabel={settings.on ? `Nhắc bài tập lúc ${reminderTimeText(settings)}. Đổi giờ` : 'Nhắc bài tập đang tắt. Bật lại'}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 20, backgroundColor: pressed ? colors.sf2 : colors.sf, borderWidth: 1, borderColor: colors.line })}
      >
        <Icon name="bell" size={19} color={settings.on && !denied ? colors.ink : colors.mut} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: fonts.semi, fontSize: 14.5, color: colors.ink }}>{settings.on ? `Nhắc bài tập lúc ${reminderTimeText(settings)}` : 'Nhắc bài tập đang tắt'}</Text>
          {settings.on && denied ? <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.bad }}>Chưa cho phép thông báo: bật trong Cài đặt › RunCheer.</Text> : null}
        </View>
        <Text style={{ fontFamily: fonts.semi, fontSize: 13, color: colors.acTx }}>Đổi</Text>
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title="Nhắc bài tập buổi sáng">
        {draft ? (
          <>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title="Bật" tone={draft.on ? 'ink' : 'soft'} height={44} onPress={() => setDraft({ ...draft, on: true })} style={{ flex: 1 }} />
              <Button title="Tắt" tone={!draft.on ? 'ink' : 'soft'} height={44} onPress={() => setDraft({ ...draft, on: false })} style={{ flex: 1 }} />
            </View>
            {draft.on ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 22, paddingVertical: 6 }}>
                <RoundButton label="Sớm hơn 15 phút" onPress={() => setDraft(stepReminder(draft, -1))}>
                  <Icon name="chevron-left" />
                </RoundButton>
                <Text style={{ fontFamily: fonts.numBold, fontSize: 40, letterSpacing: -1, color: colors.ink, minWidth: 130, textAlign: 'center' }} accessibilityLabel={`Nhắc lúc ${reminderTimeText(draft)}`}>
                  {reminderTimeText(draft)}
                </Text>
                <RoundButton label="Muộn hơn 15 phút" onPress={() => setDraft(stepReminder(draft, 1))}>
                  <Icon name="chevron-right" />
                </RoundButton>
              </View>
            ) : null}
            <Text style={{ fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18, color: colors.mut }}>
              Mỗi sáng có bài chưa tập, máy nhắc tên bài và km theo giáo án, cả khi mất mạng. Ngày nghỉ hoặc bài đã đánh dấu thì không nhắc. HLV sửa bài thì lời nhắc cập nhật khi bạn mở app. Chỉ lưu trên máy này.
            </Text>
            <Button title="Lưu" busy={busy} onPress={() => void save()} />
          </>
        ) : null}
      </Sheet>
    </>
  );
}
