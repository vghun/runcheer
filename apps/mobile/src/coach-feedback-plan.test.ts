import { describe, expect, it } from 'vitest';
import { feedbackNotices, nextSeen, parseSeen, type CoachFeedbackItem } from './coach-feedback-plan';

const item = (over: Partial<CoachFeedbackItem>): CoachFeedbackItem => ({
  assignmentId: 'a1', groupId: 'g1', groupName: 'CLB Thủ Đức', date: '2026-12-15', title: 'Interval',
  runnerId: 'lan', runnerName: 'Lan', status: 'DONE', feedback: 'Km 5 hơi đuối', feedbackAt: 100, ...over,
});

describe('coach feedback notifications', () => {
  it('one notification per reply, with name, workout, day and status; tapping opens the group', () => {
    expect(feedbackNotices([item({}), item({ runnerId: 'minh', runnerName: 'Minh', status: 'PLANNED', feedback: 'Mai em chạy bù', feedbackAt: 120 })])).toEqual([
      { id: 'coach-feedback-a1-lan-100', title: 'Lan · Interval 15/12', body: 'Hoàn thành · Km 5 hơi đuối', data: { open: 'coachGroup', groupId: 'g1' } },
      { id: 'coach-feedback-a1-minh-120', title: 'Minh · Interval 15/12', body: 'Mai em chạy bù', data: { open: 'coachGroup', groupId: 'g1' } },
    ]);
    expect(feedbackNotices([])).toEqual([]);
  });

  it('more than three become one summary; replies from several groups open the group list', () => {
    const many = ['Lan', 'Minh', 'Hoa', 'Tú'].map((n, k) => item({ runnerId: n, runnerName: n, feedbackAt: 100 + k, groupId: k === 3 ? 'g2' : 'g1' }));
    expect(feedbackNotices(many)).toEqual([
      { id: 'coach-feedback-summary-103', title: '4 phản hồi mới từ học viên', body: 'Lan, Minh và 2 người khác. Mở Nhóm HLV để xem.', data: { open: 'coach' } },
    ]);
    expect(feedbackNotices(many.slice(0, 3).concat(item({ runnerName: 'Lan', feedbackAt: 200 })))[0]).toMatchObject({
      body: 'Lan, Minh và 1 người khác. Mở Nhóm HLV để xem.', data: { open: 'coachGroup', groupId: 'g1' },
    });
  });

  it('the first check starts from the server clock; later ones move to the newest reply shown', () => {
    expect(nextSeen(undefined, [item({ feedbackAt: 50 })], 999)).toBe(999);
    expect(nextSeen(10, [item({ feedbackAt: 50 }), item({ feedbackAt: 70 })], 999)).toBe(70);
    expect(nextSeen(10, [], 999)).toBe(10);
    expect([parseSeen(null), parseSeen('abc'), parseSeen('-1'), parseSeen('123')]).toEqual([undefined, undefined, undefined, 123]);
  });
});
