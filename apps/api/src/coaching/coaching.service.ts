import { randomInt } from 'node:crypto';
import { daysBetween, isIsoDate, isObj } from '../training/validate.js';
import type { AssignmentRecord, AttemptCounter, CoachingConfig, CoachingRepository, GroupRecord, NameLookup, TargetRecord, TargetStatus } from './types.js';

/** Proposed limits, not approved by the owner. Plan limits match geo-core `DEFAULT_PLAN_LIMITS`. */
export const DEFAULT_COACHING_CONFIG: CoachingConfig = {
  maxGroupNameLength: 60,
  maxTitleLength: 40,
  maxDetailLength: 1000,
  maxPlannedKm: 200,
  maxFeedbackLength: 300,
  maxDaysPerPlan: 62,
  maxRangeDays: 62,
  maxGroupsPerCoach: 20,
  maxMembersPerGroup: 200,
  maxGroupsPerRunner: 50,
  maxAssignmentsPerGroup: 3000,
  maxCodeTriesPerHour: 20,
  maxFeedbackItems: 50,
};

export type CoachingError = 'INVALID_INPUT' | 'NOT_FOUND' | 'LIMIT' | 'TOO_MANY_TRIES';
export type CoachingResult<T> = ({ ok: true } & T) | { ok: false; error: CoachingError; message: string };

const invalid = (message: string) => ({ ok: false, error: 'INVALID_INPUT', message }) as const;
const limit = (message: string) => ({ ok: false, error: 'LIMIT', message }) as const;
const NO_GROUP = { ok: false, error: 'NOT_FOUND', message: 'Không tìm thấy nhóm.' } as const;
const NO_WORKOUT = { ok: false, error: 'NOT_FOUND', message: 'Không tìm thấy bài tập.' } as const;
const NO_CODE = { ok: false, error: 'NOT_FOUND', message: 'Mã mời không đúng hoặc đã được đổi.' } as const;

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const HOUR = 3_600_000;
const STATUSES: readonly TargetStatus[] = ['PLANNED', 'DONE', 'SKIPPED'];

/** The calendar day in Vietnam at `now` (same rule as geo-core `localDate`). */
export function vietnamToday(now: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
}

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const isMonday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay() === 1;

/** Upper case, no spaces or dashes: what people type from a message. */
export const normalizeCode = (raw: unknown) => (typeof raw === 'string' ? raw.toUpperCase().replace(/[\s-]/g, '') : '');

export interface PlanDayInput {
  date: string;
  title: string;
  detail: string;
  plannedKm?: number;
}

export interface CoachGroupView {
  id: string;
  name: string;
  inviteCode: string;
  memberCount: number;
  createdAt: number;
}

export interface CoachAssignmentView {
  id: string;
  date: string;
  title: string;
  detail: string;
  plannedKm?: number;
  audience: 'GROUP' | 'SELECTED';
  targets: Array<{ runnerId: string; status: TargetStatus; feedback?: string; statusAt?: number }>;
  createdAt: number;
  updatedAt: number;
}

/** A member's reply, for the coach's phone notification. Never the email. */
export interface CoachFeedbackView {
  assignmentId: string;
  groupId: string;
  groupName: string;
  date: string;
  title: string;
  runnerId: string;
  runnerName: string;
  status: TargetStatus;
  feedback: string;
  feedbackAt: number;
}

export interface AssignedView {
  id: string;
  date: string;
  title: string;
  detail: string;
  plannedKm?: number;
  status: TargetStatus;
  feedback?: string;
  group: { id: string; name: string; coachName: string };
  createdAt: number;
  updatedAt: number;
}

/**
 * Coach groups. Every call names the signed-in account and is checked here: only the coach of a group sees or
 * changes it; a member changes only the status and feedback of their own copy. Anyone else gets "not found".
 * A coach never sees a member's email, runs or own workouts.
 */
export class CoachingService {
  private readonly config: CoachingConfig;
  constructor(
    private readonly repo: CoachingRepository,
    private readonly names: NameLookup,
    private readonly attempts: AttemptCounter,
    private readonly newId: () => string,
    config: Partial<CoachingConfig> = {},
    private readonly newCode: () => string = () => Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join(''),
  ) {
    this.config = { ...DEFAULT_COACHING_CONFIG, ...config };
  }

  // -- coach ----------------------------------------------------------------------------------------------------

  async listGroups(coachId: string): Promise<CoachingResult<{ groups: CoachGroupView[] }>> {
    const groups = await this.repo.listGroupsByCoach(coachId);
    return { ok: true, groups: await Promise.all(groups.map((g) => this.groupView(g))) };
  }

  async createGroup(coachId: string, raw: unknown, now: number): Promise<CoachingResult<{ group: CoachGroupView }>> {
    const name = this.readName(raw);
    if (typeof name !== 'string') return name;
    if ((await this.repo.listGroupsByCoach(coachId)).length >= this.config.maxGroupsPerCoach) return limit(`Mỗi người tạo tối đa ${this.config.maxGroupsPerCoach} nhóm.`);
    const group: GroupRecord = { id: this.newId(), coachId, name, inviteCode: await this.freshCode(), createdAt: now, updatedAt: now };
    await this.repo.insertGroup(group);
    return { ok: true, group: await this.groupView(group) };
  }

  async renameGroup(coachId: string, groupId: string, raw: unknown, now: number): Promise<CoachingResult<{ group: CoachGroupView }>> {
    const group = await this.coached(coachId, groupId);
    if (!group) return NO_GROUP;
    const name = this.readName(raw);
    if (typeof name !== 'string') return name;
    const next = { ...group, name, updatedAt: now };
    await this.repo.updateGroup(next);
    return { ok: true, group: await this.groupView(next) };
  }

  async renewCode(coachId: string, groupId: string, now: number): Promise<CoachingResult<{ group: CoachGroupView }>> {
    const group = await this.coached(coachId, groupId);
    if (!group) return NO_GROUP;
    const next = { ...group, inviteCode: await this.freshCode(), updatedAt: now };
    await this.repo.updateGroup(next);
    return { ok: true, group: await this.groupView(next) };
  }

  async deleteGroup(coachId: string, groupId: string): Promise<CoachingResult<object>> {
    if (!(await this.coached(coachId, groupId))) return NO_GROUP;
    await this.repo.deleteGroup(groupId);
    return { ok: true };
  }

  /** The group page: members (name only) and the workouts in from..to with every member's status. */
  async groupDetail(coachId: string, groupId: string, from: unknown, to: unknown): Promise<
    CoachingResult<{ group: CoachGroupView; members: Array<{ runnerId: string; displayName: string; joinedAt: number }>; assignments: CoachAssignmentView[] }>
  > {
    const group = await this.coached(coachId, groupId);
    if (!group) return NO_GROUP;
    const range = this.readRange(from, to);
    if (range !== true) return range;
    const members = await this.repo.listMembers(groupId);
    const assignments = await this.repo.listAssignments(groupId, from as string, to as string);
    const targets = await this.repo.listTargets(assignments.map((a) => a.id));
    return {
      ok: true,
      group: await this.groupView(group, members.length),
      members: await Promise.all(members.map(async (m) => ({ runnerId: m.runnerId, displayName: (await this.names(m.runnerId)) ?? 'Thành viên', joinedAt: m.joinedAt }))),
      assignments: assignments.map((a) => this.assignmentView(a, targets.filter((t) => t.assignmentId === a.id))),
    };
  }

  async removeMember(coachId: string, groupId: string, runnerId: string): Promise<CoachingResult<object>> {
    if (!(await this.coached(coachId, groupId))) return NO_GROUP;
    if (!(await this.repo.findMember(groupId, runnerId))) return { ok: false, error: 'NOT_FOUND', message: 'Không tìm thấy học viên trong nhóm.' };
    await this.repo.removeMember(groupId, runnerId);
    return { ok: true };
  }

  /**
   * Gives several days at once. Without `runnerIds` the whole group gets them (and people who join later get the
   * days from their join day on). With `replace`, workouts the group already has on those days are removed first.
   */
  async assignPlan(coachId: string, groupId: string, raw: unknown, now: number): Promise<CoachingResult<{ assignments: CoachAssignmentView[] }>> {
    const group = await this.coached(coachId, groupId);
    if (!group) return NO_GROUP;
    if (!isObj(raw) || !Array.isArray(raw['days'])) return invalid('Cần danh sách ngày (days).');
    const daysRaw = raw['days'];
    if (daysRaw.length === 0) return invalid('Chưa có ngày nào để giao.');
    if (daysRaw.length > this.config.maxDaysPerPlan) return invalid(`Mỗi lần giao tối đa ${this.config.maxDaysPerPlan} ngày.`);
    const days: PlanDayInput[] = [];
    for (const d of daysRaw) {
      const day = this.readDay(d);
      if (typeof day === 'string') return invalid(isObj(d) && typeof d['date'] === 'string' ? `Ngày ${d['date']}: ${day}` : day);
      days.push(day);
    }
    const members = (await this.repo.listMembers(groupId)).map((m) => m.runnerId);
    const audience = this.readAudience(raw['runnerIds'], members);
    if (typeof audience === 'string') return invalid(audience);

    const dates = new Set(days.map((d) => d.date));
    const lo = [...dates].sort()[0]!;
    const hi = [...dates].sort().at(-1)!;
    const existing = await this.repo.listAssignments(groupId, lo, hi);
    const removed = raw['replace'] === true ? existing.filter((a) => dates.has(a.date)) : [];
    if ((await this.repo.countAssignments(groupId)) - removed.length + days.length > this.config.maxAssignmentsPerGroup)
      return limit(`Mỗi nhóm tối đa ${this.config.maxAssignmentsPerGroup} bài.`);
    for (const a of removed) await this.repo.deleteAssignment(a.id);

    const created: CoachAssignmentView[] = [];
    for (const [i, day] of days.entries()) {
      const record: AssignmentRecord = {
        id: this.newId(),
        groupId,
        ...day,
        audience: audience.kind,
        // Same paste: keep the order the coach wrote.
        createdAt: now + i,
        updatedAt: now + i,
      };
      await this.repo.insertAssignment(record, audience.runnerIds);
      created.push(this.assignmentView(record, audience.runnerIds.map((runnerId) => ({ assignmentId: record.id, runnerId, status: 'PLANNED' }))));
    }
    return { ok: true, assignments: created };
  }

  /** Change the date, title, text or km. Members' statuses stay. */
  async updateAssignment(coachId: string, assignmentId: string, raw: unknown, now: number): Promise<CoachingResult<{ assignment: CoachAssignmentView }>> {
    const found = await this.coachedAssignment(coachId, assignmentId);
    if (!found) return NO_WORKOUT;
    if (!isObj(raw)) return invalid('Dữ liệu không hợp lệ.');
    const merged = {
      date: 'date' in raw ? raw['date'] : found.date,
      title: 'title' in raw ? raw['title'] : found.title,
      detail: 'detail' in raw ? raw['detail'] : found.detail,
      plannedKm: 'plannedKm' in raw ? (raw['plannedKm'] === null ? undefined : raw['plannedKm']) : found.plannedKm,
    };
    const day = this.readDay(merged);
    if (typeof day === 'string') return invalid(day);
    const { plannedKm: _old, ...rest } = found;
    const next: AssignmentRecord = { ...rest, ...day, updatedAt: now };
    await this.repo.updateAssignment(next);
    return { ok: true, assignment: this.assignmentView(next, await this.repo.listTargets([next.id])) };
  }

  async deleteAssignment(coachId: string, assignmentId: string): Promise<CoachingResult<object>> {
    if (!(await this.coachedAssignment(coachId, assignmentId))) return NO_WORKOUT;
    await this.repo.deleteAssignment(assignmentId);
    return { ok: true };
  }

  /** Copies every workout of one week (Monday to Sunday) to another week, to the same people. */
  async copyWeek(coachId: string, groupId: string, raw: unknown, now: number): Promise<CoachingResult<{ assignments: CoachAssignmentView[] }>> {
    const group = await this.coached(coachId, groupId);
    if (!group) return NO_GROUP;
    const from = isObj(raw) ? raw['fromMonday'] : undefined;
    const to = isObj(raw) ? raw['toMonday'] : undefined;
    if (!isIsoDate(from) || !isIsoDate(to) || !isMonday(from) || !isMonday(to)) return invalid('Cần fromMonday và toMonday là ngày thứ Hai (YYYY-MM-DD).');
    if (from === to) return invalid('Tuần chép tới phải khác tuần gốc.');
    const source = await this.repo.listAssignments(groupId, from, addDays(from, 6));
    if (!source.length) return invalid('Tuần này chưa có bài nào để chép.');
    if ((await this.repo.countAssignments(groupId)) + source.length > this.config.maxAssignmentsPerGroup)
      return limit(`Mỗi nhóm tối đa ${this.config.maxAssignmentsPerGroup} bài.`);
    const members = new Set((await this.repo.listMembers(groupId)).map((m) => m.runnerId));
    const sourceTargets = await this.repo.listTargets(source.map((a) => a.id));
    const shift = daysBetween(from, to);
    const created: CoachAssignmentView[] = [];
    for (const [i, a] of source.entries()) {
      const runnerIds =
        a.audience === 'GROUP' ? [...members] : sourceTargets.filter((t) => t.assignmentId === a.id && members.has(t.runnerId)).map((t) => t.runnerId);
      const record: AssignmentRecord = { ...a, id: this.newId(), date: addDays(a.date, shift), createdAt: now + i, updatedAt: now + i };
      await this.repo.insertAssignment(record, runnerIds);
      created.push(this.assignmentView(record, runnerIds.map((runnerId) => ({ assignmentId: record.id, runnerId, status: 'PLANNED' }))));
    }
    return { ok: true, assignments: created };
  }

  // -- member ---------------------------------------------------------------------------------------------------

  /** What a code opens, before joining: group and coach names. Wrong codes count towards the hourly limit. */
  async previewCode(runnerId: string, rawCode: unknown, now: number): Promise<CoachingResult<{ group: { name: string; coachName: string; memberCount: number; joined: boolean; isCoach: boolean } }>> {
    const group = await this.byCode(runnerId, rawCode, now);
    if (!('id' in group)) return group;
    return {
      ok: true,
      group: {
        name: group.name,
        coachName: (await this.names(group.coachId)) ?? 'HLV',
        memberCount: (await this.repo.listMembers(group.id)).length,
        joined: Boolean(await this.repo.findMember(group.id, runnerId)),
        isCoach: group.coachId === runnerId,
      },
    };
  }

  /** Joins with a code; joining twice is fine. The member gets the group's workouts from today on. */
  async join(runnerId: string, raw: unknown, now: number): Promise<CoachingResult<{ group: { id: string; name: string; coachName: string; joinedAt: number } }>> {
    const group = await this.byCode(runnerId, isObj(raw) ? raw['code'] : undefined, now);
    if (!('id' in group)) return group;
    if (group.coachId === runnerId) return invalid('Bạn là HLV của nhóm này.');
    const coachName = (await this.names(group.coachId)) ?? 'HLV';
    const already = await this.repo.findMember(group.id, runnerId);
    if (already) return { ok: true, group: { id: group.id, name: group.name, coachName, joinedAt: already.joinedAt } };
    if ((await this.repo.listMembers(group.id)).length >= this.config.maxMembersPerGroup) return limit(`Nhóm đã đủ ${this.config.maxMembersPerGroup} học viên.`);
    if ((await this.repo.listMemberships(runnerId)).length >= this.config.maxGroupsPerRunner) return limit(`Mỗi người tham gia tối đa ${this.config.maxGroupsPerRunner} nhóm.`);
    await this.repo.addMember({ groupId: group.id, runnerId, joinedAt: now });
    const today = vietnamToday(now);
    const upcoming = (await this.repo.listAssignments(group.id, today, '9999-12-31')).filter((a) => a.audience === 'GROUP');
    for (const a of upcoming) await this.repo.addTargets(a.id, [runnerId]);
    return { ok: true, group: { id: group.id, name: group.name, coachName, joinedAt: now } };
  }

  async myGroups(runnerId: string): Promise<CoachingResult<{ groups: Array<{ id: string; name: string; coachName: string; joinedAt: number }> }>> {
    const list = await this.repo.listMemberships(runnerId);
    return {
      ok: true,
      groups: await Promise.all(list.map(async ({ group, joinedAt }) => ({ id: group.id, name: group.name, coachName: (await this.names(group.coachId)) ?? 'HLV', joinedAt }))),
    };
  }

  async leave(runnerId: string, groupId: string): Promise<CoachingResult<object>> {
    if (!(await this.repo.findMember(groupId, runnerId))) return NO_GROUP;
    await this.repo.removeMember(groupId, runnerId);
    return { ok: true };
  }

  /** The Runner's workouts from coaches, days from..to, each with their own status. */
  async assignedTo(runnerId: string, from: string, to: string): Promise<AssignedView[]> {
    const rows = await this.repo.listAssignedTo(runnerId, from, to);
    const groups = new Map<string, { id: string; name: string; coachName: string }>();
    const out: AssignedView[] = [];
    for (const { assignment: a, target: t } of rows) {
      let g = groups.get(a.groupId);
      if (!g) {
        const rec = await this.repo.findGroup(a.groupId);
        if (!rec) continue;
        g = { id: rec.id, name: rec.name, coachName: (await this.names(rec.coachId)) ?? 'HLV' };
        groups.set(a.groupId, g);
      }
      out.push({
        id: a.id,
        date: a.date,
        title: a.title,
        detail: a.detail,
        ...(a.plannedKm !== undefined ? { plannedKm: a.plannedKm } : {}),
        status: t.status,
        ...(t.feedback !== undefined ? { feedback: t.feedback } : {}),
        group: g,
        createdAt: a.createdAt,
        updatedAt: a.updatedAt,
      });
    }
    return out;
  }

  /** A member marks their copy done or skipped and writes to the coach. Nothing else of the workout changes. */
  async updateMyStatus(runnerId: string, assignmentId: string, raw: unknown, now: number): Promise<CoachingResult<{ status: TargetStatus; feedback?: string }>> {
    const target = await this.repo.findTarget(assignmentId, runnerId);
    if (!target) return NO_WORKOUT;
    if (!isObj(raw)) return invalid('Dữ liệu không hợp lệ.');
    const extra = Object.keys(raw).filter((k) => k !== 'status' && k !== 'feedback');
    if (extra.length) return invalid('Học viên chỉ đổi được trạng thái và phản hồi.');
    const next: TargetRecord = { ...target };
    if ('status' in raw) {
      if (!STATUSES.includes(raw['status'] as TargetStatus)) return invalid('Trạng thái không hợp lệ.');
      next.status = raw['status'] as TargetStatus;
      next.statusAt = now;
    }
    if ('feedback' in raw) {
      const f = raw['feedback'];
      if (f === null || (typeof f === 'string' && !f.trim())) delete next.feedback;
      else if (typeof f !== 'string') return invalid('Phản hồi không hợp lệ.');
      else if (f.trim().length > this.config.maxFeedbackLength) return invalid(`Phản hồi tối đa ${this.config.maxFeedbackLength} ký tự.`);
      else next.feedback = f.trim();
      if (next.feedback !== undefined && next.feedback !== target.feedback) next.feedbackAt = now;
      if (next.feedback === undefined) delete next.feedbackAt;
    }
    await this.repo.updateTarget(next);
    return { ok: true, status: next.status, ...(next.feedback !== undefined ? { feedback: next.feedback } : {}) };
  }

  /**
   * Replies newer than `after` in the groups this account coaches, oldest first, for the coach's notifications.
   * `now` lets a first call start from here without showing old replies. Replies of members who left are gone.
   */
  async coachFeedback(coachId: string, rawAfter: unknown, now: number): Promise<CoachingResult<{ items: CoachFeedbackView[]; now: number }>> {
    const after = rawAfter === undefined || rawAfter === '' ? 0 : Number(rawAfter);
    if (!Number.isFinite(after) || after < 0) return invalid('after phải là mốc thời gian (ms).');
    const rows = await this.repo.listFeedbackSince(coachId, after, this.config.maxFeedbackItems);
    const items = await Promise.all(
      rows.map(async ({ group, assignment, target }) => ({
        assignmentId: assignment.id,
        groupId: group.id,
        groupName: group.name,
        date: assignment.date,
        title: assignment.title,
        runnerId: target.runnerId,
        runnerName: (await this.names(target.runnerId)) ?? 'Thành viên',
        status: target.status,
        feedback: target.feedback ?? '',
        feedbackAt: target.feedbackAt ?? 0,
      })),
    );
    return { ok: true, items, now };
  }

  async deleteAllOf(accountId: string): Promise<void> {
    await this.repo.deleteAllOf(accountId);
  }

  // -- helpers --------------------------------------------------------------------------------------------------

  readRange(from: unknown, to: unknown): true | { ok: false; error: 'INVALID_INPUT'; message: string } {
    if (!isIsoDate(from) || !isIsoDate(to)) return invalid('Cần khoảng ngày from và to dạng YYYY-MM-DD.');
    const span = daysBetween(from, to);
    if (span < 0 || span > this.config.maxRangeDays) return invalid(`Khoảng ngày tối đa ${this.config.maxRangeDays} ngày.`);
    return true;
  }

  private async coached(coachId: string, groupId: string): Promise<GroupRecord | undefined> {
    const g = await this.repo.findGroup(groupId);
    return g && g.coachId === coachId ? g : undefined;
  }

  private async coachedAssignment(coachId: string, assignmentId: string): Promise<AssignmentRecord | undefined> {
    const a = await this.repo.findAssignment(assignmentId);
    return a && (await this.coached(coachId, a.groupId)) ? a : undefined;
  }

  private async byCode(runnerId: string, rawCode: unknown, now: number): Promise<GroupRecord | { ok: false; error: CoachingError; message: string }> {
    const key = `join:${runnerId}`;
    if ((await this.attempts.since(key, now - HOUR)).length >= this.config.maxCodeTriesPerHour)
      return { ok: false, error: 'TOO_MANY_TRIES', message: 'Nhập sai mã quá nhiều lần. Thử lại sau một giờ.' };
    const code = normalizeCode(rawCode);
    const group = code.length === CODE_LENGTH ? await this.repo.findGroupByCode(code) : undefined;
    if (!group) {
      await this.attempts.record(key, now);
      return NO_CODE;
    }
    return group;
  }

  private async freshCode(): Promise<string> {
    for (let i = 0; i < 10; i++) {
      const code = this.newCode();
      if (!(await this.repo.findGroupByCode(code))) return code;
    }
    throw new Error('Không tạo được mã mời mới.');
  }

  private async groupView(g: GroupRecord, memberCount?: number): Promise<CoachGroupView> {
    return { id: g.id, name: g.name, inviteCode: g.inviteCode, memberCount: memberCount ?? (await this.repo.listMembers(g.id)).length, createdAt: g.createdAt };
  }

  private assignmentView(a: AssignmentRecord, targets: TargetRecord[]): CoachAssignmentView {
    return {
      id: a.id,
      date: a.date,
      title: a.title,
      detail: a.detail,
      ...(a.plannedKm !== undefined ? { plannedKm: a.plannedKm } : {}),
      audience: a.audience,
      targets: targets.map((t) => ({
        runnerId: t.runnerId,
        status: t.status,
        ...(t.feedback !== undefined ? { feedback: t.feedback } : {}),
        ...(t.statusAt !== undefined ? { statusAt: t.statusAt } : {}),
      })),
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
    };
  }

  private readName(raw: unknown): string | { ok: false; error: 'INVALID_INPUT'; message: string } {
    const name = isObj(raw) && typeof raw['name'] === 'string' ? raw['name'].trim() : '';
    if (!name) return invalid('Cần tên nhóm.');
    if (name.length > this.config.maxGroupNameLength) return invalid(`Tên nhóm tối đa ${this.config.maxGroupNameLength} ký tự.`);
    return name;
  }

  /** Same checks as geo-core `validatePlanDay`. Returns the message when a day is not valid. */
  private readDay(raw: unknown): PlanDayInput | string {
    if (!isObj(raw)) return 'Dữ liệu ngày không hợp lệ.';
    const { date, title, detail, plannedKm } = raw;
    if (!isIsoDate(date)) return 'Ngày không hợp lệ.';
    const t = typeof title === 'string' ? title.trim() : '';
    if (!t) return 'Thiếu tên bài.';
    if (t.length > this.config.maxTitleLength) return `Tên bài dài quá ${this.config.maxTitleLength} ký tự.`;
    if (detail !== undefined && detail !== null && typeof detail !== 'string') return 'Mô tả không hợp lệ.';
    const d = typeof detail === 'string' ? detail.trim() : '';
    if (d.length > this.config.maxDetailLength) return `Mô tả dài quá ${this.config.maxDetailLength} ký tự.`;
    if (plannedKm !== undefined && plannedKm !== null) {
      if (typeof plannedKm !== 'number' || !Number.isFinite(plannedKm) || plannedKm < 0) return 'Số km không hợp lệ.';
      if (plannedKm > this.config.maxPlannedKm) return `Số km lớn quá ${this.config.maxPlannedKm}.`;
    }
    return { date, title: t, detail: d, ...(typeof plannedKm === 'number' ? { plannedKm: Math.round(plannedKm * 100) / 100 } : {}) };
  }

  private readAudience(raw: unknown, members: string[]): { kind: 'GROUP' | 'SELECTED'; runnerIds: string[] } | string {
    if (raw === undefined || raw === null) return { kind: 'GROUP', runnerIds: members };
    if (!Array.isArray(raw) || raw.some((id) => typeof id !== 'string')) return 'runnerIds phải là danh sách mã học viên.';
    const ids = [...new Set(raw as string[])];
    if (!ids.length) return 'Chọn ít nhất một học viên.';
    if (ids.some((id) => !members.includes(id))) return 'Có người không còn trong nhóm.';
    return { kind: 'SELECTED', runnerIds: ids };
  }
}
