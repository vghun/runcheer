import type { ConfidenceLevel } from '../route-matching/match-fix';

/**
 * FR-064 to FR-066: spectators' messages. Pure functions that decide, on the Runner's phone, when a message shows.
 * Text only for now: "showing" a message is the app's business (a local notification and the run screen).
 */

/** When a scheduled message is due: a distance along the route, a checkpoint, or a running time. */
export type MessageTrigger =
  | { kind: 'KM'; meters: number }
  | { kind: 'CHECKPOINT'; checkpointId: string }
  | { kind: 'ELAPSED'; ms: number };

export interface ScheduledMessage {
  id: string;
  text: string;
  authorName?: string;
  trigger: MessageTrigger;
  /** Hidden by the Runner before the race: never shown (FR-064). */
  hidden?: boolean;
}

export interface InstantMessage {
  id: string;
  text: string;
  authorName?: string;
  /** Epoch ms the server received it. */
  createdAt: number;
}

/**
 * SHOW: on time. SHOW_LATE: shown once, labelled "trễ" (progress jumped past the mark, FR-065).
 * INBOX: too late or too many at once: kept for the Runner to read later, not shown during the run.
 */
export type DeliveryOutcome = 'SHOW' | 'SHOW_LATE' | 'INBOX';

export interface Delivery {
  messageId: string;
  outcome: DeliveryOutcome;
  /** Epoch ms when it was decided. */
  at: number;
  /** How far past the mark: meters for KM/CHECKPOINT, ms for ELAPSED and instant messages. */
  lateBy?: { meters: number } | { ms: number };
}

/** All proposed values from the SRS, waiting for the owner's approval. */
export interface MessagesConfig {
  /** Past the mark by more than this when it is reached: labelled late. Proposed: 300 m. */
  lateLabelMeters: number;
  /** Past the mark by more than this: inbox (FR-065, proposed 2 km). */
  inboxAfterMeters: number;
  /** Running-time messages: labelled late past this. Proposed: 2 min. */
  lateLabelMs: number;
  /** Running-time messages: inbox past this. Proposed: 15 min. */
  inboxAfterMs: number;
  /** At most this many shown at once; the rest go to the inbox (FR-065/066, proposed 3). */
  maxBurst: number;
  /** Instant messages older than this when they reach the phone go to the inbox (FR-066, proposed 5 min). */
  instantMaxAgeMs: number;
}

export const DEFAULT_MESSAGES_CONFIG: MessagesConfig = {
  lateLabelMeters: 300,
  inboxAfterMeters: 2000,
  lateLabelMs: 2 * 60_000,
  inboxAfterMs: 15 * 60_000,
  maxBurst: 3,
  instantMaxAgeMs: 5 * 60_000,
};

/** Why a scheduled message cannot be shown on this route (FR-063: the route changed after it was written). */
export type ReviewReason = 'BEYOND_ROUTE' | 'CHECKPOINT_GONE';

/** Meters along the route where a KM or CHECKPOINT message is due; undefined for running-time messages. */
export function triggerMeters(trigger: MessageTrigger, checkpoints: ReadonlyArray<{ id: string; distanceMeters: number }>): number | undefined {
  if (trigger.kind === 'KM') return trigger.meters;
  if (trigger.kind === 'CHECKPOINT') return checkpoints.find((c) => c.id === trigger.checkpointId)?.distanceMeters;
  return undefined;
}

const kmText = (meters: number) => `${(Math.round(meters / 100) / 10).toFixed(1).replace('.', ',').replace(/,0$/, '')}`;

/** Vietnamese wording of a mark, the same on the web and the phone: "Tại km 7", "Tại Nước 1 (km 5,2)", "Sau 45 phút chạy". */
export function describeTrigger(trigger: MessageTrigger, checkpoints: ReadonlyArray<{ id: string; name: string; distanceMeters: number }>): string {
  if (trigger.kind === 'KM') return `Tại km ${kmText(trigger.meters)}`;
  if (trigger.kind === 'CHECKPOINT') {
    const c = checkpoints.find((x) => x.id === trigger.checkpointId);
    return c ? `Tại ${c.name} (km ${kmText(c.distanceMeters)})` : 'Checkpoint không còn trên tuyến';
  }
  const minutes = Math.round(trigger.ms / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `Sau ${h > 0 ? `${h} giờ${m > 0 ? ` ${m} phút` : ''}` : `${m} phút`} chạy`;
}

/** A message that needs another look: its mark is past the end of the route, or its checkpoint is gone. */
export function reviewReason(trigger: MessageTrigger, totalMeters: number, checkpoints: ReadonlyArray<{ id: string; distanceMeters: number }>): ReviewReason | undefined {
  if (trigger.kind === 'CHECKPOINT') return checkpoints.some((c) => c.id === trigger.checkpointId) ? undefined : 'CHECKPOINT_GONE';
  if (trigger.kind === 'KM' && trigger.meters > totalMeters) return 'BEYOND_ROUTE';
  return undefined;
}

export interface DueInput {
  messages: readonly ScheduledMessage[];
  checkpoints: ReadonlyArray<{ id: string; distanceMeters: number }>;
  totalMeters: number;
  /** Estimated progress along the route (ESTIMATED), with the confidence of the latest match. */
  progress?: { meters: number; confidence?: ConfidenceLevel };
  /** Running time since the start. */
  elapsedMs?: number;
  /** Already decided this session (shown or put in the inbox): never again (CLAUDE.md rule 5). */
  delivered: Readonly<Record<string, unknown>>;
  now: number;
}

/**
 * FR-065: scheduled messages that are due now, in the order to show them. "Reached or passed" the mark, never
 * "exactly at" it, so a jump from km 6.8 to km 9.5 does not skip the km 7 message. Distance marks wait while the
 * match confidence is low. Each message is decided once per session.
 */
export function dueMessages(input: DueInput, config: MessagesConfig = DEFAULT_MESSAGES_CONFIG): Delivery[] {
  const due: Array<{ id: string; order: number; lateBy: Delivery['lateBy']; late: boolean; inbox: boolean }> = [];
  for (const m of input.messages) {
    if (m.hidden || input.delivered[m.id] !== undefined) continue;
    if (reviewReason(m.trigger, input.totalMeters, input.checkpoints)) continue;
    if (m.trigger.kind === 'ELAPSED') {
      if (input.elapsedMs === undefined || input.elapsedMs < m.trigger.ms) continue;
      const over = input.elapsedMs - m.trigger.ms;
      // Running-time messages come after distance ones that are due at the same moment.
      due.push({ id: m.id, order: 1e12 + m.trigger.ms, lateBy: { ms: over }, late: over > config.lateLabelMs, inbox: over > config.inboxAfterMs });
      continue;
    }
    const at = triggerMeters(m.trigger, input.checkpoints);
    const p = input.progress;
    if (at === undefined || !p || p.confidence === 'LOW' || p.meters < at) continue;
    const over = p.meters - at;
    due.push({ id: m.id, order: at, lateBy: { meters: over }, late: over > config.lateLabelMeters, inbox: over > config.inboxAfterMeters });
  }
  due.sort((a, b) => a.order - b.order);
  let shown = 0;
  return due.map((d) => {
    const outcome: DeliveryOutcome = d.inbox || shown >= config.maxBurst ? 'INBOX' : d.late ? 'SHOW_LATE' : 'SHOW';
    if (outcome !== 'INBOX') shown += 1;
    return { messageId: d.id, outcome, at: input.now, ...(d.lateBy ? { lateBy: d.lateBy } : {}) };
  });
}

/**
 * FR-066: instant messages that just reached the phone. The newest `maxBurst` that are fresh enough show; the
 * rest, and anything older than `instantMaxAgeMs` (the phone was offline), go to the inbox.
 */
export function intakeInstant(
  messages: readonly InstantMessage[],
  delivered: Readonly<Record<string, unknown>>,
  now: number,
  config: MessagesConfig = DEFAULT_MESSAGES_CONFIG,
): Delivery[] {
  const fresh = messages.filter((m) => delivered[m.id] === undefined).sort((a, b) => b.createdAt - a.createdAt);
  let shown = 0;
  const out = fresh.map((m) => {
    const age = Math.max(0, now - m.createdAt);
    const show = age <= config.instantMaxAgeMs && shown < config.maxBurst;
    if (show) shown += 1;
    return { messageId: m.id, outcome: show ? 'SHOW' : 'INBOX', at: now, lateBy: { ms: age } } satisfies Delivery;
  });
  // Shown oldest first, so they read in the order they were sent.
  return out.reverse();
}
