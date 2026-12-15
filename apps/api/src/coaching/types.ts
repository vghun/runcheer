/**
 * Coach groups (owner decision 13/12/2026). Anyone can start a group and is its coach; Runners join with an
 * invite code. Rights belong to the group, not to the account: `accounts.role` stays RUNNER.
 * A coach sees only the status and feedback of the workouts they gave, nothing else of a member.
 */
export type TargetStatus = 'PLANNED' | 'DONE' | 'SKIPPED';

export interface GroupRecord {
  id: string;
  coachId: string;
  name: string;
  /** 8 characters, upper case, no look-alikes. Shown again to the coach; a coach renews it if it leaks. */
  inviteCode: string;
  createdAt: number;
  updatedAt: number;
}

export interface MemberRecord {
  groupId: string;
  runnerId: string;
  joinedAt: number;
}

/** A workout the coach gave: date, free title, free text, km as the coach wrote it. */
export interface AssignmentRecord {
  id: string;
  groupId: string;
  date: string;
  title: string;
  detail: string;
  plannedKm?: number;
  /** GROUP: every member, and members who join later get it if its day is today or later. */
  audience: 'GROUP' | 'SELECTED';
  createdAt: number;
  updatedAt: number;
}

/** One member's copy of a workout: their status and their note to the coach. */
export interface TargetRecord {
  assignmentId: string;
  runnerId: string;
  status: TargetStatus;
  feedback?: string;
  statusAt?: number;
  /** When the feedback text last changed to a new, non-empty text. Coach notifications ask for newer ones. */
  feedbackAt?: number;
}

/** A member's reply, for the coach's notifications. */
export interface FeedbackRecord {
  group: GroupRecord;
  assignment: AssignmentRecord;
  target: TargetRecord;
}

export interface CoachingRepository {
  insertGroup(g: GroupRecord): Promise<void>;
  updateGroup(g: GroupRecord): Promise<void>;
  findGroup(id: string): Promise<GroupRecord | undefined>;
  findGroupByCode(code: string): Promise<GroupRecord | undefined>;
  listGroupsByCoach(coachId: string): Promise<GroupRecord[]>;
  /** Removes the group with its members, workouts and statuses. */
  deleteGroup(id: string): Promise<void>;

  addMember(m: MemberRecord): Promise<void>;
  findMember(groupId: string, runnerId: string): Promise<MemberRecord | undefined>;
  listMembers(groupId: string): Promise<MemberRecord[]>;
  /** Groups the Runner joined, with when. */
  listMemberships(runnerId: string): Promise<Array<{ group: GroupRecord; joinedAt: number }>>;
  /** Removes the member and every status row of theirs in this group. */
  removeMember(groupId: string, runnerId: string): Promise<void>;

  insertAssignment(a: AssignmentRecord, runnerIds: readonly string[]): Promise<void>;
  updateAssignment(a: AssignmentRecord): Promise<void>;
  findAssignment(id: string): Promise<AssignmentRecord | undefined>;
  /** Days from..to inclusive, by date then creation. */
  listAssignments(groupId: string, from: string, to: string): Promise<AssignmentRecord[]>;
  countAssignments(groupId: string): Promise<number>;
  deleteAssignment(id: string): Promise<void>;
  listTargets(assignmentIds: readonly string[]): Promise<TargetRecord[]>;
  addTargets(assignmentId: string, runnerIds: readonly string[]): Promise<void>;
  findTarget(assignmentId: string, runnerId: string): Promise<TargetRecord | undefined>;
  updateTarget(t: TargetRecord): Promise<void>;
  /** Workouts given to the Runner, days from..to, with their own status row. */
  listAssignedTo(runnerId: string, from: string, to: string): Promise<Array<{ assignment: AssignmentRecord; target: TargetRecord }>>;
  /** Replies with feedbackAt > after in groups this account coaches, from members still in the group; oldest first. */
  listFeedbackSince(coachId: string, after: number, limit: number): Promise<FeedbackRecord[]>;

  /** Account deletion: groups they coach, their memberships and status rows. */
  deleteAllOf(accountId: string): Promise<void>;
}

/** Failed invite-code tries, counted in the database (serverless instances keep no memory). */
export interface AttemptCounter {
  record(key: string, at: number): Promise<void>;
  since(key: string, since: number): Promise<number[]>;
}

/** Name shown for an account (never the email). */
export type NameLookup = (accountId: string) => Promise<string | undefined>;

/** Limits. All proposed, not approved by the owner. */
export interface CoachingConfig {
  maxGroupNameLength: number;
  maxTitleLength: number;
  maxDetailLength: number;
  maxPlannedKm: number;
  maxFeedbackLength: number;
  /** Days in one paste, and widest range one list call may ask for. */
  maxDaysPerPlan: number;
  maxRangeDays: number;
  maxGroupsPerCoach: number;
  maxMembersPerGroup: number;
  maxGroupsPerRunner: number;
  maxAssignmentsPerGroup: number;
  /** Wrong invite codes per account per hour. */
  maxCodeTriesPerHour: number;
  /** Replies returned by one coach-notification call. */
  maxFeedbackItems: number;
}
