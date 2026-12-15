/**
 * Coach notifications (owner request 15/12/2026): a member's reply to a workout shows on the coach's phone, like a
 * cheer message. Pure: which notifications to show and what the phone has seen. Local notifications only.
 */
export interface CoachFeedbackItem {
  assignmentId: string;
  groupId: string;
  groupName: string;
  date: string;
  title: string;
  runnerId: string;
  runnerName: string;
  status: 'PLANNED' | 'DONE' | 'SKIPPED';
  feedback: string;
  feedbackAt: number;
}

export interface FeedbackNotice {
  id: string;
  title: string;
  body: string;
  data: { open: 'coachGroup'; groupId: string } | { open: 'coach' };
}

/** At most this many notifications at once; more become one summary. Proposed value. */
export const MAX_FEEDBACK_NOTICES = 3;

const dayMonth = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
const STATUS_TEXT: Record<CoachFeedbackItem['status'], string> = { PLANNED: '', DONE: 'Hoàn thành · ', SKIPPED: 'Bỏ lỡ · ' };

export function feedbackNotices(items: readonly CoachFeedbackItem[], max = MAX_FEEDBACK_NOTICES): FeedbackNotice[] {
  if (!items.length) return [];
  if (items.length <= max) {
    return items.map((i) => ({
      // Same reply, same id: the foreground check and the background task never show it twice.
      id: `coach-feedback-${i.assignmentId}-${i.runnerId}-${i.feedbackAt}`,
      title: `${i.runnerName} · ${i.title} ${dayMonth(i.date)}`,
      body: `${STATUS_TEXT[i.status]}${i.feedback}`,
      data: { open: 'coachGroup', groupId: i.groupId },
    }));
  }
  const names = [...new Set(items.map((i) => i.runnerName))];
  const groups = [...new Set(items.map((i) => i.groupId))];
  const who = names.length <= 2 ? names.join(' và ') : `${names.slice(0, 2).join(', ')} và ${names.length - 2} người khác`;
  return [{
    id: `coach-feedback-summary-${items[items.length - 1]!.feedbackAt}`,
    title: `${items.length} phản hồi mới từ học viên`,
    body: `${who}. Mở Nhóm HLV để xem.`,
    data: groups.length === 1 ? { open: 'coachGroup', groupId: groups[0]! } : { open: 'coach' },
  }];
}

/**
 * What the phone has seen after one check. The first check only starts from the server's clock, so a coach is not
 * flooded with old replies; after that, the newest reply shown (oldest first, so a long list comes in parts).
 */
export function nextSeen(prev: number | undefined, items: readonly CoachFeedbackItem[], serverNow: number): number {
  if (prev === undefined) return serverNow;
  return items.reduce((m, i) => Math.max(m, i.feedbackAt), prev);
}

export function parseSeen(raw: string | null): number | undefined {
  const n = raw === null ? NaN : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}
