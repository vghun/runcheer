import { describe, expect, it } from 'vitest';
import { describeTrigger, dueMessages, intakeInstant, reviewReason, type DueInput, type ScheduledMessage } from './index';

const km = (id: string, meters: number): ScheduledMessage => ({ id, text: `km ${meters}`, trigger: { kind: 'KM', meters } });
const base: Omit<DueInput, 'messages'> = { checkpoints: [{ id: 'cp1', distanceMeters: 5000 }], totalMeters: 21_100, delivered: {}, now: 1000 };

describe('FR-065 scheduled messages (AC-014)', () => {
  it('shows a km message once the mark is reached, not before', () => {
    const messages = [km('a', 7000)];
    expect(dueMessages({ ...base, messages, progress: { meters: 6990, confidence: 'HIGH' } })).toEqual([]);
    expect(dueMessages({ ...base, messages, progress: { meters: 7000, confidence: 'HIGH' } })).toMatchObject([{ messageId: 'a', outcome: 'SHOW' }]);
  });

  it('does not lose the km 7 message when progress jumps from km 6.8 to km 9.5: shown once, late', () => {
    const messages = [km('a', 7000)];
    expect(dueMessages({ ...base, messages, progress: { meters: 6800, confidence: 'HIGH' } })).toEqual([]);
    const d = dueMessages({ ...base, messages, progress: { meters: 9500, confidence: 'HIGH' } });
    expect(d).toEqual([{ messageId: 'a', outcome: 'INBOX', at: 1000, lateBy: { meters: 2500 } }]);
    const small = dueMessages({ ...base, messages, progress: { meters: 7800, confidence: 'HIGH' } });
    expect(small).toMatchObject([{ messageId: 'a', outcome: 'SHOW_LATE', lateBy: { meters: 800 } }]);
  });

  it('waits while route-matching confidence is low', () => {
    const messages = [km('a', 7000)];
    expect(dueMessages({ ...base, messages, progress: { meters: 7100, confidence: 'LOW' } })).toEqual([]);
    expect(dueMessages({ ...base, messages, progress: { meters: 7100, confidence: 'MEDIUM' } })).toHaveLength(1);
  });

  it('never shows a message twice, even when progress goes back', () => {
    const messages = [km('a', 7000)];
    const delivered = { a: { outcome: 'SHOW' } };
    expect(dueMessages({ ...base, messages, delivered, progress: { meters: 7200, confidence: 'HIGH' } })).toEqual([]);
  });

  it('shows at most 3 at once in km order; the rest go to the inbox', () => {
    const messages = [km('d', 4000), km('a', 1000), km('c', 3000), km('b', 2000)];
    const d = dueMessages({ ...base, messages, progress: { meters: 4000, confidence: 'HIGH' } });
    expect(d.map((x) => [x.messageId, x.outcome])).toEqual([
      ['a', 'INBOX'],
      ['b', 'SHOW_LATE'],
      ['c', 'SHOW_LATE'],
      ['d', 'SHOW'],
    ]);
    const near = dueMessages({ ...base, messages: [km('a', 3800), km('b', 3850), km('c', 3900), km('d', 3950)], progress: { meters: 4000, confidence: 'HIGH' } });
    expect(near.map((x) => x.outcome)).toEqual(['SHOW', 'SHOW', 'SHOW', 'INBOX']);
  });

  it('handles checkpoint and running-time marks, skips hidden messages', () => {
    const messages: ScheduledMessage[] = [
      { id: 'cp', text: 'cp', trigger: { kind: 'CHECKPOINT', checkpointId: 'cp1' } },
      { id: 't', text: 't', trigger: { kind: 'ELAPSED', ms: 30 * 60_000 } },
      { ...km('h', 100), hidden: true },
    ];
    const d = dueMessages({ ...base, messages, progress: { meters: 5000, confidence: 'HIGH' }, elapsedMs: 31 * 60_000 });
    expect(d.map((x) => x.messageId)).toEqual(['cp', 't']);
    expect(dueMessages({ ...base, messages, elapsedMs: 10 * 60_000 })).toEqual([]);
  });

  it('flags and never shows a message past the end of a changed route or for a removed checkpoint', () => {
    expect(reviewReason({ kind: 'KM', meters: 25_000 }, 21_100, [])).toBe('BEYOND_ROUTE');
    expect(reviewReason({ kind: 'CHECKPOINT', checkpointId: 'gone' }, 21_100, [])).toBe('CHECKPOINT_GONE');
    expect(dueMessages({ ...base, messages: [km('far', 25_000)], progress: { meters: 21_100, confidence: 'HIGH' } })).toEqual([]);
  });
});

describe('FR-066 instant messages', () => {
  it('shows the 3 newest fresh ones (oldest first); older or extra ones go to the inbox', () => {
    const now = 10 * 60_000;
    const msgs = [0, 6, 7, 8, 9].map((min) => ({ id: `m${min}`, text: 'x', createdAt: min * 60_000 }));
    const d = intakeInstant(msgs, {}, now);
    expect(d.map((x) => [x.messageId, x.outcome])).toEqual([
      ['m0', 'INBOX'],
      ['m6', 'INBOX'],
      ['m7', 'SHOW'],
      ['m8', 'SHOW'],
      ['m9', 'SHOW'],
    ]);
    expect(intakeInstant(msgs, { m9: true }, now).some((x) => x.messageId === 'm9')).toBe(false);
  });
});

describe('describeTrigger', () => {
  const cps = [{ id: 'c1', name: 'Nước 1', distanceMeters: 5230 }];
  it('words each kind of mark', () => {
    expect(describeTrigger({ kind: 'KM', meters: 7000 }, cps)).toBe('Tại km 7');
    expect(describeTrigger({ kind: 'KM', meters: 6850 }, cps)).toBe('Tại km 6,9');
    expect(describeTrigger({ kind: 'CHECKPOINT', checkpointId: 'c1' }, cps)).toBe('Tại Nước 1 (km 5,2)');
    expect(describeTrigger({ kind: 'CHECKPOINT', checkpointId: 'gone' }, cps)).toBe('Checkpoint không còn trên tuyến');
    expect(describeTrigger({ kind: 'ELAPSED', ms: 45 * 60_000 }, cps)).toBe('Sau 45 phút chạy');
    expect(describeTrigger({ kind: 'ELAPSED', ms: 90 * 60_000 }, cps)).toBe('Sau 1 giờ 30 phút chạy');
  });
});
