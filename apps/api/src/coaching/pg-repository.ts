import type { Db } from '../db/db.js';
import type { AssignmentRecord, CoachingRepository, GroupRecord, MemberRecord, TargetRecord } from './types.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface GroupRow { id: string; coach_id: string; name: string; invite_code: string; created_at: string | number; updated_at: string | number }
interface MemberRow { group_id: string; runner_id: string; joined_at: string | number }
interface AssignmentRow {
  id: string; group_id: string; date: string; title: string; detail: string; planned_km: string | number | null;
  audience: AssignmentRecord['audience']; created_at: string | number; updated_at: string | number;
}
interface TargetRow { assignment_id: string; runner_id: string; status: TargetRecord['status']; feedback: string | null; status_at: string | number | null }

const group = (r: GroupRow): GroupRecord => ({
  id: r.id, coachId: r.coach_id, name: r.name, inviteCode: r.invite_code, createdAt: Number(r.created_at), updatedAt: Number(r.updated_at),
});
const member = (r: MemberRow): MemberRecord => ({ groupId: r.group_id, runnerId: r.runner_id, joinedAt: Number(r.joined_at) });
const assignment = (r: AssignmentRow): AssignmentRecord => ({
  id: r.id,
  groupId: r.group_id,
  date: r.date,
  title: r.title,
  detail: r.detail,
  ...(r.planned_km !== null ? { plannedKm: Number(r.planned_km) } : {}),
  audience: r.audience,
  createdAt: Number(r.created_at),
  updatedAt: Number(r.updated_at),
});
const target = (r: TargetRow): TargetRecord => ({
  assignmentId: r.assignment_id,
  runnerId: r.runner_id,
  status: r.status,
  ...(r.feedback !== null ? { feedback: r.feedback } : {}),
  ...(r.status_at !== null ? { statusAt: Number(r.status_at) } : {}),
});

/** Coach groups in Postgres (migration 007). Foreign keys cascade deletes; ids that are not UUIDs find nothing. */
export class PgCoachingRepository implements CoachingRepository {
  constructor(private readonly db: Db) {}

  async insertGroup(g: GroupRecord) {
    await this.db.query('insert into coach_groups (id, coach_id, name, invite_code, created_at, updated_at) values ($1,$2,$3,$4,$5,$6)', [
      g.id, g.coachId, g.name, g.inviteCode, g.createdAt, g.updatedAt,
    ]);
  }
  async updateGroup(g: GroupRecord) {
    await this.db.query('update coach_groups set name=$2, invite_code=$3, updated_at=$4 where id=$1', [g.id, g.name, g.inviteCode, g.updatedAt]);
  }
  async findGroup(id: string) {
    if (!UUID.test(id)) return undefined;
    const { rows } = await this.db.query<GroupRow>('select * from coach_groups where id=$1', [id]);
    return rows[0] && group(rows[0]);
  }
  async findGroupByCode(code: string) {
    const { rows } = await this.db.query<GroupRow>('select * from coach_groups where invite_code=$1', [code]);
    return rows[0] && group(rows[0]);
  }
  async listGroupsByCoach(coachId: string) {
    const { rows } = await this.db.query<GroupRow>('select * from coach_groups where coach_id=$1 order by created_at', [coachId]);
    return rows.map(group);
  }
  async deleteGroup(id: string) {
    if (UUID.test(id)) await this.db.query('delete from coach_groups where id=$1', [id]);
  }

  async addMember(m: MemberRecord) {
    await this.db.query('insert into coach_members (group_id, runner_id, joined_at) values ($1,$2,$3) on conflict do nothing', [m.groupId, m.runnerId, m.joinedAt]);
  }
  async findMember(groupId: string, runnerId: string) {
    if (!UUID.test(groupId) || !UUID.test(runnerId)) return undefined;
    const { rows } = await this.db.query<MemberRow>('select * from coach_members where group_id=$1 and runner_id=$2', [groupId, runnerId]);
    return rows[0] && member(rows[0]);
  }
  async listMembers(groupId: string) {
    const { rows } = await this.db.query<MemberRow>('select * from coach_members where group_id=$1 order by joined_at', [groupId]);
    return rows.map(member);
  }
  async listMemberships(runnerId: string) {
    const { rows } = await this.db.query<GroupRow & { joined_at: string | number }>(
      'select g.*, m.joined_at from coach_members m join coach_groups g on g.id = m.group_id where m.runner_id=$1 order by m.joined_at',
      [runnerId],
    );
    return rows.map((r) => ({ group: group(r), joinedAt: Number(r.joined_at) }));
  }
  async removeMember(groupId: string, runnerId: string) {
    if (!UUID.test(groupId) || !UUID.test(runnerId)) return;
    await this.db.query(
      'delete from assignment_targets where runner_id=$2 and assignment_id in (select id from coach_assignments where group_id=$1)',
      [groupId, runnerId],
    );
    await this.db.query('delete from coach_members where group_id=$1 and runner_id=$2', [groupId, runnerId]);
  }

  async insertAssignment(a: AssignmentRecord, runnerIds: readonly string[]) {
    await this.db.query(
      `insert into coach_assignments (id, group_id, date, title, detail, planned_km, audience, created_at, updated_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [a.id, a.groupId, a.date, a.title, a.detail, a.plannedKm ?? null, a.audience, a.createdAt, a.updatedAt],
    );
    await this.addTargets(a.id, runnerIds);
  }
  async updateAssignment(a: AssignmentRecord) {
    await this.db.query('update coach_assignments set date=$2, title=$3, detail=$4, planned_km=$5, updated_at=$6 where id=$1', [
      a.id, a.date, a.title, a.detail, a.plannedKm ?? null, a.updatedAt,
    ]);
  }
  async findAssignment(id: string) {
    if (!UUID.test(id)) return undefined;
    const { rows } = await this.db.query<AssignmentRow>('select * from coach_assignments where id=$1', [id]);
    return rows[0] && assignment(rows[0]);
  }
  async listAssignments(groupId: string, from: string, to: string) {
    const { rows } = await this.db.query<AssignmentRow>(
      'select * from coach_assignments where group_id=$1 and date between $2 and $3 order by date, created_at',
      [groupId, from, to],
    );
    return rows.map(assignment);
  }
  async countAssignments(groupId: string) {
    const { rows } = await this.db.query<{ n: string | number }>('select count(*) as n from coach_assignments where group_id=$1', [groupId]);
    return Number(rows[0]?.n ?? 0);
  }
  async deleteAssignment(id: string) {
    if (UUID.test(id)) await this.db.query('delete from coach_assignments where id=$1', [id]);
  }
  async listTargets(ids: readonly string[]) {
    if (!ids.length) return [];
    const { rows } = await this.db.query<TargetRow>('select * from assignment_targets where assignment_id = any($1::uuid[])', [ids]);
    return rows.map(target);
  }
  async addTargets(assignmentId: string, runnerIds: readonly string[]) {
    if (!runnerIds.length) return;
    await this.db.query(
      `insert into assignment_targets (assignment_id, runner_id, status)
       select $1, unnest($2::uuid[]), 'PLANNED' on conflict do nothing`,
      [assignmentId, runnerIds],
    );
  }
  async findTarget(assignmentId: string, runnerId: string) {
    if (!UUID.test(assignmentId) || !UUID.test(runnerId)) return undefined;
    const { rows } = await this.db.query<TargetRow>('select * from assignment_targets where assignment_id=$1 and runner_id=$2', [assignmentId, runnerId]);
    return rows[0] && target(rows[0]);
  }
  async updateTarget(t: TargetRecord) {
    await this.db.query('update assignment_targets set status=$3, feedback=$4, status_at=$5 where assignment_id=$1 and runner_id=$2', [
      t.assignmentId, t.runnerId, t.status, t.feedback ?? null, t.statusAt ?? null,
    ]);
  }
  async listAssignedTo(runnerId: string, from: string, to: string) {
    const { rows } = await this.db.query<AssignmentRow & TargetRow>(
      `select a.*, t.assignment_id, t.runner_id, t.status, t.feedback, t.status_at
       from assignment_targets t join coach_assignments a on a.id = t.assignment_id
       where t.runner_id=$1 and a.date between $2 and $3 order by a.date, a.created_at`,
      [runnerId, from, to],
    );
    return rows.map((r) => ({ assignment: assignment(r), target: target(r) }));
  }

  async deleteAllOf(accountId: string) {
    // Foreign keys already cascade when the account row goes; this also covers deleting the data alone.
    await this.db.query('delete from coach_groups where coach_id=$1', [accountId]);
    await this.db.query('delete from assignment_targets where runner_id=$1', [accountId]);
    await this.db.query('delete from coach_members where runner_id=$1', [accountId]);
  }
}
