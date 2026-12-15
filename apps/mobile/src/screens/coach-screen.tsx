import {
  addDays,
  assignmentProgress,
  localDate,
  parsePlan,
  planSample,
  planTotals,
  shortDate,
  shortDayLabel,
  validatePlanDay,
  weekDays,
  weekdayShort,
  weekStart,
  workoutSteps,
  WORKOUT_STATUS_LABEL,
  type IsoDate,
  type PlanDay,
} from '@runcheer/geo-core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Share, Text, TextInput, View } from 'react-native';
import {
  ApiError,
  assignPlan,
  coachGroupDetail,
  coachGroups,
  copyWeek,
  createCoachGroup,
  deleteAssignment,
  deleteCoachGroup,
  removeMember,
  renameCoachGroup,
  renewInvite,
  updateAssignment,
  type CoachAssignment,
  type CoachGroup,
  type CoachMember,
} from '../api';
import { kmText, StepsList, toneOf, TrainingTabs, type TrainingTab } from '../plan-ui';
import { WEB_URL } from '../route-3d-view';
import { askNotificationPermission } from '../notifications';
import { clearAuth } from '../storage';
import { colors, fonts, s } from '../theme';
import { BackButton, Button, Chevron, Field, RoundButton, Sheet } from '../ui';

const todayVN = () => localDate(Date.now());

function useFail(onSignedOut: () => void, setError: (m?: string) => void) {
  return useCallback(
    async (e: unknown, fallback: string) => {
      if (e instanceof ApiError && e.status === 401) {
        await clearAuth();
        onSignedOut();
        return;
      }
      setError(e instanceof Error ? e.message : fallback);
    },
    [onSignedOut, setError],
  );
}

/** Groups the signed-in account coaches, and a new one. Anyone can start a group. */
export function CoachListScreen({ onBack, onTab, onOpen, onSignedOut }: { onBack: () => void; onTab: (tab: TrainingTab) => void; onOpen: (groupId: string) => void; onSignedOut: () => void }) {
  const [groups, setGroups] = useState<CoachGroup[]>();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const fail = useFail(onSignedOut, setError);

  useEffect(() => {
    coachGroups().then((r) => {
      setGroups(r.groups);
      // A coach gets members' replies as notifications: ask once they coach a group (iOS asks only the first time).
      if (r.groups.length) void askNotificationPermission().catch(() => false);
    }, (e: unknown) => void fail(e, 'Không tải được nhóm.'));
  }, [fail]);

  const create = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const r = await createCoachGroup(name);
      onOpen(r.group.id);
    } catch (e) {
      await fail(e, 'Không tạo được nhóm.');
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 48, gap: 14 }}>
        <BackButton onPress={onBack} />
        <TrainingTabs active="coach" onTab={onTab} />
        <Text style={{ fontFamily: fonts.semi, fontSize: 11, letterSpacing: 1.5, color: colors.mut, marginTop: 4 }}>HUẤN LUYỆN VIÊN</Text>
        <Text style={[s.h1, { marginBottom: 0 }]}>Nhóm HLV</Text>
        <Text style={s.p}>Tạo nhóm, gửi mã mời cho học viên, rồi dán giáo án cả tuần để giao một lần. Bạn chỉ thấy học viên đánh dấu và phản hồi, không thấy lịch sử chạy hay email của họ.</Text>
        {!groups && !error ? <ActivityIndicator color={colors.ink} /> : null}
        {groups?.map((g) => (
          <Pressable key={g.id} onPress={() => onOpen(g.id)} accessibilityRole="button" style={{ padding: 18, gap: 4, borderRadius: 22, backgroundColor: colors.sf, borderWidth: 1, borderColor: colors.line }}>
            <Text style={{ fontFamily: fonts.display, fontSize: 22, letterSpacing: -0.3, color: colors.ink }}>{g.name}</Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 13.5, color: colors.mut }}>{g.memberCount} học viên · mã {g.inviteCode}</Text>
          </Pressable>
        ))}
        {groups?.length === 0 ? <Text style={s.p}>Bạn chưa có nhóm nào.</Text> : null}
        <View style={{ gap: 10, padding: 16, borderRadius: 22, backgroundColor: colors.sf, borderWidth: 1, borderColor: colors.line }}>
          <Text style={{ fontFamily: fonts.display, fontSize: 20, color: colors.ink }}>Tạo nhóm mới</Text>
          <Field value={name} onChangeText={setName} maxLength={60} placeholder="Ví dụ: CLB chạy Thủ Đức" />
          <Button title="Tạo nhóm" onPress={() => void create()} busy={busy} disabled={!name.trim()} />
        </View>
        {error ? <Text style={s.err}>{error}</Text> : null}
      </ScrollView>
    </View>
  );
}

interface Row extends PlanDay {
  key: string;
  readErrors: string[];
}

/** One group: invite, members, paste a plan, the week with each workout's progress. */
export function CoachGroupScreen({ groupId, onBack, onSignedOut }: { groupId: string; onBack: () => void; onSignedOut: () => void }) {
  const now = todayVN();
  const [monday, setMonday] = useState<IsoDate>(() => weekStart(todayVN()));
  const [data, setData] = useState<{ group: CoachGroup; members: CoachMember[]; assignments: CoachAssignment[] }>();
  const [error, setError] = useState<string>();
  const [note, setNote] = useState<string>();
  const [open, setOpen] = useState<{ assignment?: CoachAssignment; date: IsoDate }>();
  const fail = useFail(onSignedOut, setError);

  const load = useCallback(async () => {
    try {
      setData(await coachGroupDetail(groupId, monday, addDays(monday, 6)));
      setError(undefined);
    } catch (e) {
      await fail(e, 'Không tải được nhóm.');
    }
  }, [groupId, monday, fail]);
  useEffect(() => void load(), [load]);

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setError(undefined);
    setNote(undefined);
    try {
      await fn();
      if (done) setNote(done);
      await load();
    } catch (e) {
      await fail(e, 'Có lỗi xảy ra.');
    }
  };

  if (!data) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingHorizontal: 18, paddingTop: 60, gap: 14 }}>
        <BackButton onPress={onBack} />
        {error ? <Text style={s.err}>{error}</Text> : <ActivityIndicator color={colors.ink} />}
      </View>
    );
  }
  const { group, members, assignments } = data;
  const link = `${WEB_URL}/join/${group.inviteCode}`;
  const nameOf = (id: string) => members.find((m) => m.runnerId === id)?.displayName ?? 'Học viên đã rời nhóm';

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 60, paddingBottom: 48, gap: 14 }}>
        <BackButton onPress={onBack} />
        <Text style={{ fontFamily: fonts.semi, fontSize: 11, letterSpacing: 1.5, color: colors.mut }}>NHÓM · {members.length} HỌC VIÊN</Text>
        <Text style={[s.h1, { marginBottom: 0 }]}>{group.name}</Text>
        {error ? <Text style={s.err}>{error}</Text> : null}
        {note ? <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: colors.acTx }}>{note}</Text> : null}

        <View style={{ gap: 10, padding: 20, borderRadius: 26, backgroundColor: colors.blk }}>
          <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.blkmut }}>Mã mời</Text>
          <Text selectable style={{ fontFamily: fonts.display, fontSize: 36, letterSpacing: 4, color: colors.onblk }}>{group.inviteCode}</Text>
          <Text selectable style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.blkmut }}>{link}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button style={{ flex: 1 }} height={46} title="Gửi link mời" onPress={() => void Share.share({ message: `Vào nhóm “${group.name}” trên RunCheer để nhận giáo án: ${link}\nHoặc nhập mã ${group.inviteCode} trong app (Lịch tập).` })} />
            <Button style={{ flex: 1 }} height={46} tone="inkOnAccent" title="Làm mới mã" onPress={() =>
              Alert.alert('Làm mới mã?', 'Mã và link cũ sẽ không dùng được nữa; học viên đã vào nhóm vẫn ở lại.', [
                { text: 'Huỷ', style: 'cancel' },
                { text: 'Làm mới', onPress: () => void act(() => renewInvite(group.id), 'Đã làm mới mã mời.') },
              ])
            } />
          </View>
        </View>

        <PlanPaste today={now} members={members} onAssign={async (body) => {
          await assignPlan(group.id, body);
          setMonday(weekStart(body.days[0]!.date));
          await load();
        }} onFail={fail} />

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <RoundButton label="Tuần trước" tone="sf" size={42} onPress={() => setMonday(addDays(monday, -7))}><Chevron dir="left" /></RoundButton>
          <Text style={{ flex: 1, textAlign: 'center', fontFamily: fonts.display, fontSize: 18, color: colors.ink }}>{shortDate(monday)} – {shortDate(addDays(monday, 6))}</Text>
          <RoundButton label="Tuần sau" tone="sf" size={42} onPress={() => setMonday(addDays(monday, 7))}><Chevron /></RoundButton>
        </View>
        <Button tone="soft" height={46} title="Chép tuần này sang tuần sau" disabled={!assignments.length} onPress={() => {
          const to = addDays(monday, 7);
          Alert.alert('Chép tuần?', `Chép ${assignments.length} bài sang tuần ${shortDate(to)} – ${shortDate(addDays(to, 6))}.`, [
            { text: 'Huỷ', style: 'cancel' },
            { text: 'Chép', onPress: () => void act(() => copyWeek(group.id, monday, to), 'Đã chép sang tuần sau.') },
          ]);
        }} />
        {weekDays(monday).map((day) => {
          const list = assignments.filter((a) => a.date === day);
          return (
            <View key={day} style={{ padding: 12, gap: 8, borderRadius: 20, backgroundColor: colors.sf, borderWidth: day === now ? 2 : 1, borderColor: day === now ? colors.ink : colors.line }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ fontFamily: fonts.semi, fontSize: 12, letterSpacing: 1, color: colors.mut }}>{weekdayShort(day)}</Text>
                <Text style={{ flex: 1, fontFamily: fonts.display, fontSize: 20, color: day < now ? colors.mut : colors.ink }}>{shortDate(day)}</Text>
                <Pressable onPress={() => setOpen({ date: day })} accessibilityRole="button" accessibilityLabel={`Thêm bài ngày ${shortDate(day)}`} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 11, borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(18,19,20,0.25)' }}>
                  <Text style={{ fontFamily: fonts.semi, fontSize: 13, color: colors.mut }}>+ Thêm</Text>
                </Pressable>
              </View>
              {list.map((a) => {
                const p = assignmentProgress(a.date, a.targets, now);
                return (
                  <Pressable key={a.id} onPress={() => setOpen({ assignment: a, date: a.date })} accessibilityRole="button" style={{ flexDirection: 'row', borderRadius: 14, backgroundColor: colors.bg, overflow: 'hidden' }}>
                    <View style={{ width: 6, backgroundColor: toneOf(a.title).color }} />
                    <View style={{ flex: 1, padding: 10, gap: 2 }}>
                      <Text style={{ fontFamily: fonts.display, fontSize: 15.5, color: colors.ink }}>{a.title}{a.plannedKm !== undefined && a.plannedKm > 0 ? ` · ${kmText(a.plannedKm)}` : ''}</Text>
                      {a.detail ? <Text numberOfLines={2} style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.mut }}>{a.detail}</Text> : null}
                      <Text style={{ fontFamily: fonts.medium, fontSize: 12.5, color: colors.mut }}>
                        <Text style={{ color: colors.ok, fontFamily: fonts.bold }}>{p.done}</Text>/{p.total} hoàn thành
                        {p.missed ? <Text style={{ color: colors.bad }}> · {p.missed} bỏ lỡ</Text> : null}
                        {a.audience === 'SELECTED' ? ' · giao riêng' : ''}
                        {a.targets.some((t) => t.feedback) ? ' · có phản hồi' : ''}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          );
        })}

        <View style={{ gap: 8, padding: 16, borderRadius: 22, backgroundColor: colors.sf, borderWidth: 1, borderColor: colors.line }}>
          <Text style={{ fontFamily: fonts.display, fontSize: 20, color: colors.ink }}>Học viên</Text>
          {members.length === 0 ? <Text style={s.p}>Chưa có ai. Gửi link mời ở trên cho học viên.</Text> : null}
          {members.map((m) => (
            <View key={m.runnerId} style={{ flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 14, backgroundColor: colors.bg }}>
              <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 15, color: colors.ink }}>{m.displayName}</Text>
              <Pressable hitSlop={8} accessibilityRole="button" onPress={() =>
                Alert.alert(`Xoá ${m.displayName} khỏi nhóm?`, 'Các bài đã giao cho họ sẽ biến mất khỏi lịch của họ.', [
                  { text: 'Huỷ', style: 'cancel' },
                  { text: 'Xoá', style: 'destructive', onPress: () => void act(() => removeMember(group.id, m.runnerId)) },
                ])
              }>
                <Text style={{ fontFamily: fonts.semi, fontSize: 13.5, color: colors.bad }}>Xoá</Text>
              </Pressable>
            </View>
          ))}
        </View>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button style={{ flex: 1 }} tone="soft" height={46} title="Đổi tên" onPress={() =>
            Alert.prompt?.('Tên nhóm mới', undefined, (name) => { if (name?.trim()) void act(() => renameCoachGroup(group.id, name)); }, 'plain-text', group.name)
          } />
          <Button style={{ flex: 1 }} tone="soft" height={46} title="Xoá nhóm" onPress={() =>
            Alert.alert(`Xoá nhóm “${group.name}”?`, 'Mọi bài đã giao và phản hồi của học viên sẽ mất.', [
              { text: 'Huỷ', style: 'cancel' },
              { text: 'Xoá nhóm', style: 'destructive', onPress: () => void deleteCoachGroup(group.id).then(onBack, (e: unknown) => fail(e, 'Không xoá được.')) },
            ])
          } />
        </View>
      </ScrollView>

      <AssignmentSheet
        key={open ? `${open.assignment?.id ?? 'new'}-${open.date}` : 'closed'}
        open={!!open}
        groupId={group.id}
        date={open?.date ?? now}
        {...(open?.assignment ? { assignment: open.assignment } : {})}
        nameOf={nameOf}
        today={now}
        onClose={() => setOpen(undefined)}
        onSaved={() => {
          setOpen(undefined);
          void load();
        }}
        onFail={fail}
      />
    </View>
  );
}

/**
 * Paste a week as written, check the days, then give them. Without `members` it is the Runner's own plan
 * (owner request 14/12/2026): no audience, "Thêm vào lịch".
 */
export function PlanPaste({ today, members, onAssign, onFail }: {
  today: IsoDate;
  members?: CoachMember[];
  onAssign: (body: { days: PlanDay[]; runnerIds?: string[]; replace: boolean }) => Promise<void>;
  onFail: (e: unknown, fallback: string) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Row[]>();
  const [batch, setBatch] = useState(0);
  const [stray, setStray] = useState(0);
  const [everyone, setEveryone] = useState(true);
  const [chosen, setChosen] = useState<string[]>([]);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string>();
  const self = members === undefined;

  const preview = () => {
    const plan = parsePlan(text, today);
    const b = batch + 1;
    setBatch(b);
    setRows(plan.days.map((d, i) => ({
      key: `${b}-${i}`,
      date: d.date,
      title: d.title,
      detail: d.detail,
      ...(d.plannedKm !== undefined ? { plannedKm: d.plannedKm } : {}),
      readErrors: d.errors.filter((e) => !validatePlanDay(d).includes(e) && !e.startsWith('Trùng ngày')),
    })));
    setStray(plan.stray.length);
    setDone(undefined);
  };

  const errorsOf = useMemo(() => {
    const seen = new Set<string>();
    const out = new Map<string, string[]>();
    for (const r of rows ?? []) {
      const errs = [...r.readErrors, ...validatePlanDay(r)];
      if (r.date && seen.has(r.date)) errs.push('Trùng ngày với một ngày ở trên.');
      seen.add(r.date);
      out.set(r.key, [...new Set(errs)]);
    }
    return out;
  }, [rows]);
  const bad = [...errorsOf.values()].some((e) => e.length > 0);
  const edit = (key: string, patch: Partial<PlanDay>) => setRows((list) => list?.map((r) => (r.key === key ? { ...r, ...patch, readErrors: [] } : r)));

  const submit = async () => {
    if (!rows?.length || bad) return;
    if (!self && !everyone && !chosen.length) return Alert.alert('Chọn ít nhất một học viên.');
    setBusy(true);
    try {
      const days = rows.map(({ date, title, detail, plannedKm }) => ({ date, title, detail, ...(plannedKm !== undefined ? { plannedKm } : {}) }));
      await onAssign({ days, ...(everyone || self ? {} : { runnerIds: chosen }), replace });
      setDone(self ? `Đã thêm ${days.length} ngày vào lịch.` : `Đã giao ${days.length} ngày.`);
      setRows(undefined);
      setText('');
    } catch (e) {
      await onFail(e, self ? 'Không thêm được.' : 'Không giao được.');
    } finally {
      setBusy(false);
    }
  };

  const pill = (label: string, on: boolean, onPress: () => void) => (
    <Pressable key={label} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ paddingHorizontal: 13, paddingVertical: 10, borderRadius: 13, backgroundColor: on ? colors.ink : colors.bg, borderWidth: on ? 0 : 1.5, borderColor: colors.line }}>
      <Text style={{ fontFamily: fonts.semi, fontSize: 14, color: on ? colors.bg : colors.ink }}>{label}</Text>
    </Pressable>
  );

  const totals = planTotals(rows ?? []);
  return (
    <View style={{ gap: 10, padding: 16, borderRadius: 22, backgroundColor: colors.sf, borderWidth: 1, borderColor: colors.line }}>
      <Text style={{ fontFamily: fonts.display, fontSize: 20, color: colors.ink }}>{self ? 'Dán giáo án vào lịch' : 'Giao giáo án'}</Text>
      <Text style={{ fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.mut }}>
        {self
          ? 'Dán giáo án theo đúng mẫu của HLV (chép từ Zalo, Google Sheets…): mỗi ngày gồm ngày, tên bài, mô tả, số km. Xem trước, sửa rồi thêm vào lịch. Chỉ bạn thấy.'
          : 'Dán cả tuần như bạn vẫn viết (chép từ Zalo, Google Sheets…): mỗi ngày gồm ngày, tên bài, mô tả, số km. Xem trước rồi mới giao.'}
      </Text>
      <TextInput
        value={text}
        onChangeText={setText}
        multiline
        placeholder={'T3 15/12\nInterval\nKĐ 2 km, 6×1 km @4:40, TL 2 km\n10'}
        placeholderTextColor={colors.mut}
        style={[s.input, { height: rows ? 100 : 200, paddingTop: 14, textAlignVertical: 'top', backgroundColor: colors.bg }]}
      />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button style={{ flex: 1 }} tone="ink" height={46} title="Xem trước" onPress={preview} disabled={!text.trim()} />
        <Button style={{ flex: 1 }} tone="soft" height={46} title="Xem mẫu" onPress={() => { setText(planSample(today)); setRows(undefined); }} />
      </View>
      {done ? <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: colors.acTx }}>{done}</Text> : null}

      {rows ? (
        <View style={{ gap: 8 }}>
          <Text style={{ fontFamily: fonts.body, fontSize: 14, color: colors.mut }}>
            <Text style={{ fontFamily: fonts.display, fontSize: 18, color: colors.ink }}>{rows.length} ngày</Text> · {kmText(totals.km)} dự kiến
            {totals.daysWithoutKm ? ` (${totals.daysWithoutKm} ngày chưa ghi km)` : ''}
          </Text>
          {stray ? <Text style={s.warn}>Bỏ qua {stray} dòng không thuộc ngày nào.</Text> : null}
          {rows.length === 0 ? <Text style={s.warn}>Không đọc được ngày nào. Mỗi ngày cần bắt đầu bằng một dòng ngày, ví dụ “T3 15/12”.</Text> : null}
          {rows.map((r) => {
            const errs = errorsOf.get(r.key) ?? [];
            return (
              <View key={r.key} style={{ gap: 6, padding: 10, paddingLeft: 14, borderRadius: 16, backgroundColor: errs.length ? colors.badbg : colors.bg, borderWidth: errs.length ? 1.5 : 0, borderColor: colors.bad, overflow: 'hidden' }}>
                <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 5, backgroundColor: errs.length ? colors.bad : toneOf(r.title).color }} />
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <RoundButton label="Ngày trước" tone="sf" size={34} onPress={() => edit(r.key, { date: r.date ? addDays(r.date, -1) : today })}><Chevron dir="left" size={6} /></RoundButton>
                  <Text style={{ minWidth: 70, textAlign: 'center', fontFamily: fonts.display, fontSize: 15, color: colors.ink }}>{r.date ? shortDayLabel(r.date) : '—'}</Text>
                  <RoundButton label="Ngày sau" tone="sf" size={34} onPress={() => edit(r.key, { date: r.date ? addDays(r.date, 1) : today })}><Chevron size={6} /></RoundButton>
                  <View style={{ flex: 1 }} />
                  <Pressable hitSlop={8} onPress={() => setRows((list) => list?.filter((x) => x.key !== r.key))} accessibilityRole="button" accessibilityLabel="Bỏ ngày này">
                    <Text style={{ fontFamily: fonts.semi, fontSize: 18, color: colors.mut }}>×</Text>
                  </Pressable>
                </View>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <TextInput value={r.title} onChangeText={(t) => edit(r.key, { title: t })} maxLength={40} placeholder="Tên bài" placeholderTextColor={colors.mut} style={[s.input, { flex: 1, height: 44, fontFamily: fonts.semi }]} />
                  <TextInput
                    defaultValue={r.plannedKm === undefined ? '' : String(r.plannedKm).replace('.', ',')}
                    onChangeText={(t) => {
                      const v = Number(t.trim().replace(',', '.'));
                      setRows((list) => list?.map((x) => {
                        if (x.key !== r.key) return x;
                        const { plannedKm: _k, ...rest } = x;
                        return t.trim() === '' ? { ...rest, readErrors: [] } : { ...rest, plannedKm: Number.isFinite(v) ? v : -1, readErrors: [] };
                      }));
                    }}
                    keyboardType="decimal-pad"
                    placeholder="km"
                    placeholderTextColor={colors.mut}
                    style={[s.input, { width: 70, height: 44, textAlign: 'right' }]}
                  />
                </View>
                <TextInput value={r.detail} onChangeText={(t) => edit(r.key, { detail: t })} multiline maxLength={1000} placeholder="Mô tả" placeholderTextColor={colors.mut} style={[s.input, { height: 64, paddingTop: 10, fontSize: 15, textAlignVertical: 'top' }]} />
                {errs.length ? <Text style={{ fontFamily: fonts.medium, fontSize: 12.5, color: '#8a1418' }}>{errs.join(' ')}</Text> : null}
              </View>
            );
          })}
          {members ? (
            <>
              <Text style={[s.label, { marginTop: 4, marginBottom: 0 }]}>Giao cho</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {pill(`Cả nhóm (${members.length})`, everyone, () => setEveryone(true))}
                {pill('Chọn người', !everyone, () => setEveryone(false))}
              </View>
            </>
          ) : null}
          {members && !everyone ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {members.map((m) => pill(m.displayName, chosen.includes(m.runnerId), () => setChosen((c) => (c.includes(m.runnerId) ? c.filter((x) => x !== m.runnerId) : [...c, m.runnerId]))))}
            </View>
          ) : null}
          <Pressable onPress={() => setReplace(!replace)} accessibilityRole="checkbox" accessibilityState={{ checked: replace }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
            <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: colors.ink, backgroundColor: replace ? colors.ink : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
              {replace ? <Text style={{ color: colors.bg, fontFamily: fonts.bold, fontSize: 13 }}>✓</Text> : null}
            </View>
            <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 14, color: colors.ink }}>{self ? 'Thay các bài đã dán trước trong những ngày này' : 'Thay các bài nhóm đã có trong những ngày này'}</Text>
          </Pressable>
          <Button title={self ? `Thêm ${rows.length} ngày vào lịch` : `Giao ${rows.length} ngày`} onPress={() => void submit()} busy={busy} disabled={bad || rows.length === 0} />
          {bad ? <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.mut }}>Sửa các ngày tô đỏ trước khi {self ? 'thêm' : 'giao'}.</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

function AssignmentSheet({ open, groupId, assignment, date, nameOf, today, onClose, onSaved, onFail }: {
  open: boolean;
  groupId: string;
  assignment?: CoachAssignment;
  date: IsoDate;
  nameOf: (id: string) => string;
  today: IsoDate;
  onClose: () => void;
  onSaved: () => void;
  onFail: (e: unknown, fallback: string) => Promise<void>;
}) {
  const [day, setDay] = useState(assignment?.date ?? date);
  const [title, setTitle] = useState(assignment?.title ?? '');
  const [detail, setDetail] = useState(assignment?.detail ?? '');
  const [km, setKm] = useState(assignment?.plannedKm !== undefined ? String(assignment.plannedKm).replace('.', ',') : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const save = async () => {
    const t = km.trim();
    const v = Number(t.replace(',', '.'));
    if (t && !Number.isFinite(v)) return setError('Số km phải là số, ví dụ 10 hoặc 7,5.');
    setBusy(true);
    setError(undefined);
    try {
      if (assignment) await updateAssignment(assignment.id, { date: day, title, detail, plannedKm: t ? v : null });
      else await assignPlan(groupId, { days: [{ date: day, title, detail, ...(t ? { plannedKm: v } : {}) }] });
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.status !== 401) setError(e.message);
      else await onFail(e, 'Không lưu được.');
      setBusy(false);
    }
  };

  const remove = () => {
    if (!assignment) return;
    Alert.alert('Xoá bài này?', 'Trạng thái và phản hồi của học viên cho bài này cũng mất.', [
      { text: 'Huỷ', style: 'cancel' },
      {
        text: 'Xoá',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteAssignment(assignment.id);
            onSaved();
          } catch (e) {
            await onFail(e, 'Không xoá được.');
          }
        },
      },
    ]);
  };

  return (
    <Sheet open={open} onClose={onClose} title={assignment ? assignment.title : `Thêm bài ${weekdayShort(date)} ${shortDate(date)}`}>
      {assignment ? (
        <>
          <StepsList steps={workoutSteps(assignment.detail)} />
          <Text style={{ fontFamily: fonts.display, fontSize: 18, color: colors.ink }}>Học viên ({assignment.targets.length})</Text>
          {assignment.targets.map((t) => {
            const shown = t.status === 'PLANNED' && assignment.date < today ? 'MISSED' : t.status;
            return (
              <View key={t.runnerId} style={{ gap: 4, padding: 12, borderRadius: 14, backgroundColor: colors.sf }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={{ flex: 1, fontFamily: fonts.semi, fontSize: 15, color: colors.ink }}>{nameOf(t.runnerId)}</Text>
                  <Text style={{ fontFamily: fonts.semi, fontSize: 12.5, color: shown === 'DONE' ? colors.ok : shown === 'PLANNED' ? colors.mut : colors.bad }}>{WORKOUT_STATUS_LABEL[shown]}</Text>
                </View>
                {t.feedback ? <Text style={{ fontFamily: fonts.body, fontSize: 14, color: colors.mut }}>“{t.feedback}”</Text> : null}
              </View>
            );
          })}
        </>
      ) : null}
      <View>
        <Text style={[s.label, { marginTop: 0 }]}>Ngày</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <RoundButton label="Ngày trước" tone="sf" size={44} onPress={() => setDay(addDays(day, -1))}><Chevron dir="left" /></RoundButton>
          <Text style={{ flex: 1, textAlign: 'center', fontFamily: fonts.display, fontSize: 18, color: colors.ink }}>{weekdayShort(day)} · {shortDate(day)}/{day.slice(0, 4)}</Text>
          <RoundButton label="Ngày sau" tone="sf" size={44} onPress={() => setDay(addDays(day, 1))}><Chevron /></RoundButton>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}><Field label="Tên bài" value={title} onChangeText={setTitle} maxLength={40} placeholder="Interval" /></View>
        <View style={{ width: 90 }}><Field label="Km" value={km} onChangeText={setKm} keyboardType="decimal-pad" placeholder="10" /></View>
      </View>
      <Field label="Mô tả" value={detail} onChangeText={setDetail} maxLength={1000} multiline placeholder="KĐ 2 km, 6×1 km @4:40 (nghỉ 2 phút), TL 2 km" style={{ height: 100, paddingTop: 14, textAlignVertical: 'top' }} />
      {error ? <Text style={s.err}>{error}</Text> : null}
      <Button title={assignment ? 'Lưu thay đổi' : 'Giao cho cả nhóm'} onPress={() => void save()} busy={busy} disabled={!title.trim()} />
      {assignment ? <Button title="Xoá bài" tone="soft" onPress={remove} disabled={busy} /> : null}
    </Sheet>
  );
}
