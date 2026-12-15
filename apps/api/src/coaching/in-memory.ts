import type { AssignmentRecord, CoachingRepository, FeedbackRecord, GroupRecord, MemberRecord, TargetRecord } from './types.js';

const copy = <T>(v: T): T => structuredClone(v);
const byDate = (a: AssignmentRecord, b: AssignmentRecord) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt;

/** For tests and local runs. Cascades by hand what the database does with foreign keys. */
export class InMemoryCoachingRepository implements CoachingRepository {
  private readonly groups = new Map<string, GroupRecord>();
  private members: MemberRecord[] = [];
  private readonly assignments = new Map<string, AssignmentRecord>();
  private targets: TargetRecord[] = [];

  async insertGroup(g: GroupRecord) { this.groups.set(g.id, copy(g)); }
  async updateGroup(g: GroupRecord) { if (this.groups.has(g.id)) this.groups.set(g.id, copy(g)); }
  async findGroup(id: string) { const g = this.groups.get(id); return g && copy(g); }
  async findGroupByCode(code: string) { const g = [...this.groups.values()].find((x) => x.inviteCode === code); return g && copy(g); }
  async listGroupsByCoach(coachId: string) {
    return [...this.groups.values()].filter((g) => g.coachId === coachId).sort((a, b) => a.createdAt - b.createdAt).map(copy);
  }
  async deleteGroup(id: string) {
    this.groups.delete(id);
    this.members = this.members.filter((m) => m.groupId !== id);
    for (const [aid, a] of this.assignments) if (a.groupId === id) await this.deleteAssignment(aid);
  }

  async addMember(m: MemberRecord) {
    if (!this.members.some((x) => x.groupId === m.groupId && x.runnerId === m.runnerId)) this.members.push(copy(m));
  }
  async findMember(groupId: string, runnerId: string) { const m = this.members.find((x) => x.groupId === groupId && x.runnerId === runnerId); return m && copy(m); }
  async listMembers(groupId: string) { return this.members.filter((m) => m.groupId === groupId).sort((a, b) => a.joinedAt - b.joinedAt).map(copy); }
  async listMemberships(runnerId: string) {
    return this.members
      .filter((m) => m.runnerId === runnerId && this.groups.has(m.groupId))
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((m) => ({ group: copy(this.groups.get(m.groupId)!), joinedAt: m.joinedAt }));
  }
  async removeMember(groupId: string, runnerId: string) {
    this.members = this.members.filter((m) => !(m.groupId === groupId && m.runnerId === runnerId));
    this.targets = this.targets.filter((t) => !(t.runnerId === runnerId && this.assignments.get(t.assignmentId)?.groupId === groupId));
  }

  async insertAssignment(a: AssignmentRecord, runnerIds: readonly string[]) {
    this.assignments.set(a.id, copy(a));
    await this.addTargets(a.id, runnerIds);
  }
  async updateAssignment(a: AssignmentRecord) { if (this.assignments.has(a.id)) this.assignments.set(a.id, copy(a)); }
  async findAssignment(id: string) { const a = this.assignments.get(id); return a && copy(a); }
  async listAssignments(groupId: string, from: string, to: string) {
    return [...this.assignments.values()].filter((a) => a.groupId === groupId && a.date >= from && a.date <= to).sort(byDate).map(copy);
  }
  async countAssignments(groupId: string) { return [...this.assignments.values()].filter((a) => a.groupId === groupId).length; }
  async deleteAssignment(id: string) {
    this.assignments.delete(id);
    this.targets = this.targets.filter((t) => t.assignmentId !== id);
  }
  async listTargets(ids: readonly string[]) { return this.targets.filter((t) => ids.includes(t.assignmentId)).map(copy); }
  async addTargets(assignmentId: string, runnerIds: readonly string[]) {
    for (const runnerId of runnerIds) {
      if (!this.targets.some((t) => t.assignmentId === assignmentId && t.runnerId === runnerId)) this.targets.push({ assignmentId, runnerId, status: 'PLANNED' });
    }
  }
  async findTarget(assignmentId: string, runnerId: string) { const t = this.targets.find((x) => x.assignmentId === assignmentId && x.runnerId === runnerId); return t && copy(t); }
  async updateTarget(t: TargetRecord) {
    const i = this.targets.findIndex((x) => x.assignmentId === t.assignmentId && x.runnerId === t.runnerId);
    if (i >= 0) this.targets[i] = copy(t);
  }
  async listAssignedTo(runnerId: string, from: string, to: string) {
    return this.targets
      .filter((t) => t.runnerId === runnerId)
      .map((t) => ({ assignment: this.assignments.get(t.assignmentId), target: t }))
      .filter((x): x is { assignment: AssignmentRecord; target: TargetRecord } => !!x.assignment && x.assignment.date >= from && x.assignment.date <= to)
      .sort((a, b) => byDate(a.assignment, b.assignment))
      .map(copy);
  }

  async listFeedbackSince(coachId: string, after: number, limit: number) {
    const out: FeedbackRecord[] = [];
    for (const t of this.targets) {
      if (t.feedback === undefined || t.feedbackAt === undefined || t.feedbackAt <= after) continue;
      const assignment = this.assignments.get(t.assignmentId);
      const group = assignment && this.groups.get(assignment.groupId);
      if (!assignment || !group || group.coachId !== coachId) continue;
      if (!this.members.some((m) => m.groupId === group.id && m.runnerId === t.runnerId)) continue;
      out.push(copy({ group, assignment, target: t }));
    }
    return out.sort((a, b) => a.target.feedbackAt! - b.target.feedbackAt!).slice(0, limit);
  }

  async deleteAllOf(accountId: string) {
    for (const g of [...this.groups.values()]) if (g.coachId === accountId) await this.deleteGroup(g.id);
    this.members = this.members.filter((m) => m.runnerId !== accountId);
    this.targets = this.targets.filter((t) => t.runnerId !== accountId);
  }
}
