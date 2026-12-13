import { describeTrigger, dueMessages, intakeInstant, type Delivery } from '@runcheer/geo-core';
import type { EngineDeps, FeedItem, RemoteMessage, RunInfo, RunMessages, RunState, StoredScheduled } from './types';

/** Proposed values (SRS AC-014: an instant message reaches the phone in about 10 s with a network). */
export const MESSAGE_TIMING = {
  instantPollMs: 10_000,
  /** While "Sẵn sàng": spectators can still add or change scheduled messages until the start. */
  scheduledRefreshArmedMs: 60_000,
  /** After the start the list is locked; the Runner may still hide one from the web. */
  scheduledRefreshLiveMs: 5 * 60_000,
  /** A recording that failed to download is tried again after this long. */
  voiceRetryMs: 20_000,
};

export const emptyMessages = (): RunMessages => ({ scheduled: [], delivered: {}, feed: [] });

/** Scheduled messages the phone keeps: hidden ones never show (FR-064), so they are not kept at all. */
export function toScheduled(remote: readonly RemoteMessage[]): StoredScheduled[] {
  return remote
    .filter((m) => m.kind === 'SCHEDULED' && !m.hidden && m.trigger)
    .map((m) => ({
      id: m.id,
      text: m.text,
      trigger: m.trigger!,
      ...(m.authorName ? { authorName: m.authorName } : {}),
      ...(m.audio ? { voiceMs: m.audio.durationMs } : {}),
    }));
}

function feedItem(d: Delivery, m: { id: string; text: string; authorName?: string; voiceMs?: number }, kind: FeedItem['kind'], mark?: string): FeedItem {
  return {
    id: m.id,
    kind,
    text: m.text,
    ...(m.authorName ? { authorName: m.authorName } : {}),
    outcome: d.outcome,
    at: d.at,
    ...(mark ? { mark } : {}),
    ...(m.voiceMs !== undefined ? { voiceMs: m.voiceMs } : {}),
  };
}

function record(msgs: RunMessages, items: Array<{ d: Delivery; item: FeedItem }>): RunMessages {
  if (items.length === 0) return msgs;
  const delivered = { ...msgs.delivered };
  for (const { d } of items) delivered[d.messageId] = d;
  return { ...msgs, delivered, feed: [...msgs.feed, ...items.map((x) => x.item)] };
}

/**
 * FR-065, on the phone and offline: scheduled messages whose mark was reached or passed. Distance marks use the
 * estimated progress (ESTIMATED) and wait while the match is not trusted; running-time marks use the start time.
 */
export function decideScheduled(info: RunInfo, state: RunState, now: number): { state: RunState; show: FeedItem[] } {
  const msgs = state.messages;
  if (!msgs || msgs.scheduled.length === 0 || state.phase === 'ARMED' || state.stoppedAt !== undefined) return { state, show: [] };
  const startedAt = state.startedAt ?? info.startedAt;
  const match = state.tracker.match;
  const level = state.tracker.lastMatch?.confidence?.level;
  const decided = dueMessages({
    messages: msgs.scheduled,
    checkpoints: info.checkpoints,
    totalMeters: info.route.totalDistanceMeters,
    ...(match.hasMatched ? { progress: { meters: match.progressMeters, ...(level ? { confidence: level } : {}) } } : {}),
    elapsedMs: Math.max(0, now - startedAt),
    delivered: msgs.delivered,
    now,
  });
  const byId = new Map(msgs.scheduled.map((m) => [m.id, m]));
  const items = decided.flatMap((d) => {
    const m = byId.get(d.messageId);
    return m ? [{ d, item: feedItem(d, m, 'SCHEDULED', describeTrigger(m.trigger, info.checkpoints)) }] : [];
  });
  return { state: { ...state, messages: record(msgs, items) }, show: items.map((x) => x.item).filter((x) => x.outcome !== 'INBOX') };
}

/**
 * The network part: refresh the scheduled list (until it is locked) and fetch new instant messages (FR-066).
 * Failures only leave a note; nothing here blocks the run or the uploads.
 */
export async function syncMessages(deps: EngineDeps, info: RunInfo, state: RunState, now: number): Promise<{ state: RunState; show: FeedItem[] }> {
  if (state.stoppedAt !== undefined || state.serverClosed) return { state, show: [] };
  let msgs = state.messages ?? emptyMessages();
  const show: FeedItem[] = [];

  if (info.race) {
    const every = state.phase === 'ARMED' ? MESSAGE_TIMING.scheduledRefreshArmedMs : MESSAGE_TIMING.scheduledRefreshLiveMs;
    if (msgs.syncedAt === undefined || now - msgs.syncedAt >= every) {
      const r = await deps.uploader.fetchRaceMessages({ serverUrl: info.serverUrl, raceId: info.race.id });
      if (r.kind === 'OK') {
        const { syncProblem: _cleared, ...rest } = msgs;
        const voices = deps.voices ? await deps.voices.ensure(r.messages.filter((m) => m.kind === 'SCHEDULED')).catch(() => undefined) : undefined;
        msgs = { ...rest, scheduled: toScheduled(r.messages), syncedAt: now, ...(voices ? { voices } : {}) };
        // A recording not downloaded yet is tried again at the next refresh, sooner than usual.
        if (voices && voices.have < voices.total) msgs = { ...msgs, syncedAt: now - every + MESSAGE_TIMING.voiceRetryMs };
      } else msgs = { ...msgs, syncProblem: 'Chưa tải được lời nhắn mới nhất. Đang dùng bản đã tải trên máy.' };
    }
  }

  // Instant messages: only once the server has the run (a race start not yet accepted has no run there).
  const live = state.phase !== 'ARMED' && !state.startOp;
  if (live && (msgs.instantCheckedAt === undefined || now - msgs.instantCheckedAt >= MESSAGE_TIMING.instantPollMs)) {
    msgs = { ...msgs, instantCheckedAt: now };
    const r = await deps.uploader.fetchInstantMessages(info, msgs.instantAfter);
    if (r.kind === 'OK') {
      const instant = r.messages.filter((m) => m.kind === 'INSTANT' && !m.hidden);
      // Recordings first, so they can play when shown; one that fails still shows as text.
      if (deps.voices && instant.some((m) => m.audio)) await deps.voices.ensure(instant).catch(() => undefined);
      const decided = intakeInstant(instant, msgs.delivered, now);
      const byId = new Map(instant.map((m) => [m.id, m]));
      const items = decided.flatMap((d) => {
        const m = byId.get(d.messageId);
        return m ? [{ d, item: feedItem(d, { ...m, ...(m.audio ? { voiceMs: m.audio.durationMs } : {}) }, 'INSTANT') }] : [];
      });
      msgs = record(msgs, items);
      const newest = instant.reduce((max, m) => Math.max(max, m.createdAt), msgs.instantAfter ?? 0);
      if (newest > 0) msgs = { ...msgs, instantAfter: newest };
      show.push(...items.map((x) => x.item).filter((x) => x.outcome !== 'INBOX'));
    }
  }
  return { state: { ...state, messages: msgs }, show };
}

/** Notifications after the state is saved: a crash may lose one, but never shows one twice. */
export async function notifyMessages(deps: EngineDeps, state: RunState, items: readonly FeedItem[]): Promise<void> {
  if (state.messages?.muted) return;
  for (const item of items) await deps.notifier?.message(item).catch(() => undefined);
}
