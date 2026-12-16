import { buildUpdate, createFreeTracker, createStartWatch, createTracker, markSent, needsManualStartReminder, setFreePaused, trackFix, trackFreeFix, watchFix, type GpsFix } from '@runcheer/geo-core';
import { decideScheduled, emptyMessages, notifyMessages, syncMessages } from './messages';
import type { CheckpointOp, EngineDeps, FeedItem, RunInfo, RunMessages, RunState, StartedBy, UploadOutcome, UploadProblem } from './types';
import { initialRunState } from './types';

export { initialRunState };

const MAX_UPLOADS_PER_FLUSH = 50;

const PROBLEM_TEXT = {
  OFFLINE: 'Chưa gửi được lên máy chủ (mất mạng). Dữ liệu vẫn lưu trên máy và sẽ gửi khi có mạng.',
  UNAUTHORIZED: 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại để tiếp tục gửi; dữ liệu vẫn lưu trên máy.',
  SESSION_CLOSED: 'Máy chủ báo buổi chạy đã kết thúc hoặc không còn. Đã ngừng gửi.',
} as const;

/** Updates are applied one after another: the background task and the screen may both call in. */
let chain: Promise<unknown> = Promise.resolve();
function serialize<T>(work: () => Promise<T>): Promise<T> {
  const next = chain.then(work, work);
  chain = next.catch(() => undefined);
  return next;
}

/** Fresh state for a run that is starting. */
export function newRunState(): RunState {
  return initialRunState(createTracker());
}

/** "Chạy ngay": a free run starting now. Its start waits for the server like a race start, so it can begin offline. */
export function freeRunState(startedAt: number): RunState {
  return { ...initialRunState(createFreeTracker()), phase: 'LIVE', startedAt, startedBy: 'MANUAL', startOp: { startedAt, startedBy: 'MANUAL' } };
}

/** Fresh state for a race after "Sẵn sàng": GPS on, waiting for the start (FR-063). */
export function armedRunState(messages?: RunMessages): RunState {
  return { ...initialRunState(createTracker()), phase: 'ARMED', startWatch: createStartWatch(), ...(messages ? { messages } : {}) };
}

/** The race goes live: from now on fixes feed the tracker and the start is queued for the server. */
function goLive(state: RunState, startedAt: number, startedBy: StartedBy): RunState {
  const { startWatch: _w, startCheck: _c, ...rest } = state;
  return { ...rest, phase: 'LIVE', startedAt, startedBy, startOp: { startedAt, startedBy } };
}

/** Once per run: armed, past the scheduled time by the reminder delay, not started. */
async function remindIfNeeded(deps: EngineDeps, info: RunInfo, state: RunState, now: number): Promise<RunState> {
  if (state.phase !== 'ARMED' || !info.race || state.reminded?.manualStart) return state;
  if (!needsManualStartReminder(now, info.race.scheduledStartAt, state.startWatch ?? createStartWatch())) return state;
  await deps.notifier?.manualStartReminder(info.raceName).catch(() => undefined);
  return { ...state, reminded: { ...state.reminded, manualStart: true } };
}

function problem(outcome: Exclude<UploadOutcome, { kind: 'OK' }>, now: number): UploadProblem {
  if (outcome.kind === 'REJECTED') return { kind: 'REJECTED', message: outcome.message, at: now };
  return { kind: outcome.kind, message: outcome.kind === 'OFFLINE' && outcome.message ? outcome.message : PROBLEM_TEXT[outcome.kind], at: now };
}

const sameOp = (a: CheckpointOp, b: CheckpointOp) => a.checkpointId === b.checkpointId && a.action === b.action && a.at === b.at;

/**
 * Sends what is queued, in batches. Stops at the first failure that a retry could fix (no network, signed out),
 * so the queue stays as it is. A batch the server refuses for good is dropped and counted, so one bad batch cannot
 * block the rest. Nothing leaves the queue before the server said OK.
 */
async function upload(deps: EngineDeps, info: RunInfo, state: RunState, now: number): Promise<RunState> {
  let s = state;
  if (s.serverClosed || s.phase === 'ARMED') return s;
  // A race start first: the server has no run to put progress in before it.
  if (s.startOp && (info.race || info.free)) {
    const outcome = info.race ? await deps.uploader.startRace({ ...info, raceId: info.race.id }, s.startOp) : await deps.uploader.startFree(info, s.startOp);
    if (outcome.kind === 'OK') {
      const { problem: _cleared, startOp: _sent, ...rest } = s;
      s = { ...rest, lastUploadAt: now };
    } else if (outcome.kind === 'REJECTED' || outcome.kind === 'SESSION_CLOSED') {
      return { ...s, serverClosed: true, problem: problem(outcome.kind === 'REJECTED' ? outcome : { kind: 'SESSION_CLOSED' }, now) };
    } else {
      return { ...s, problem: problem(outcome, now) };
    }
  }
  // Checkpoint taps first: few and small, and the Runner sees the result on the spectator page soonest.
  for (const op of [...(s.checkpointOps ?? [])]) {
    const outcome = await deps.uploader.confirmCheckpoint(info, op.checkpointId, op.action === 'CONFIRM', op.at);
    if (outcome.kind === 'OK') {
      const { problem: _cleared, ...rest } = s;
      s = { ...rest, checkpointOps: (s.checkpointOps ?? []).filter((o) => o !== op && !sameOp(o, op)), lastUploadAt: now };
      continue;
    }
    if (outcome.kind === 'SESSION_CLOSED') return { ...s, serverClosed: true, problem: problem(outcome, now) };
    if (outcome.kind === 'REJECTED') {
      // The server will never take this tap: drop it and show the checkpoint as the server has it, not as tapped.
      const confirmed = { ...(s.confirmed ?? {}) };
      if (op.action === 'CONFIRM') delete confirmed[op.checkpointId];
      s = { ...s, confirmed, checkpointOps: (s.checkpointOps ?? []).filter((o) => !sameOp(o, op)), problem: problem(outcome, now) };
      continue;
    }
    return { ...s, problem: problem(outcome, now) };
  }
  for (let i = 0; i < MAX_UPLOADS_PER_FLUSH; i++) {
    const payload = buildUpdate(s.tracker, now);
    if (!payload) break;
    const outcome = await deps.uploader.sendUpdate(info, payload);
    if (outcome.kind === 'OK') {
      const { problem: _cleared, ...rest } = s;
      s = { ...rest, tracker: markSent(s.tracker, payload.samples.length), lastUploadAt: now };
      if (s.tracker.pending.length === 0) break;
      continue;
    }
    if (outcome.kind === 'SESSION_CLOSED') return { ...s, serverClosed: true, problem: problem(outcome, now) };
    if (outcome.kind === 'REJECTED') {
      s = { ...s, tracker: markSent(s.tracker, payload.samples.length), rejectedSamples: s.rejectedSamples + payload.samples.length, problem: problem(outcome, now) };
      // Nothing was dropped when the refusal was about the status alone: stop instead of looping.
      if (payload.samples.length === 0) break;
      continue;
    }
    return { ...s, problem: problem(outcome, now) };
  }
  return s;
}

/**
 * A batch of GPS fixes from the phone (the background task calls this): match them on the device, queue the
 * progress samples, save, then try to upload. Works with no network: matching and saving never need it.
 */
export function processFixes(deps: EngineDeps, fixes: readonly GpsFix[], now: number): Promise<RunState | undefined> {
  return serialize(async () => {
    const info = await deps.store.loadInfo();
    const saved = await deps.store.loadState();
    if (!info || !saved) return undefined;
    if (saved.stoppedAt !== undefined) return saved;

    let sorted = [...fixes].sort((a, b) => a.time - b.time);
    let state: RunState = saved;
    let justStarted: number | undefined;

    // FR-063 "Sẵn sàng": fixes go to the start watch until the Runner leaves the line after the scheduled time.
    if (state.phase === 'ARMED' && info.race) {
      let watch = state.startWatch ?? createStartWatch();
      let rest: GpsFix[] = [];
      let check = state.startCheck;
      for (let i = 0; i < sorted.length; i++) {
        const r = watchFix(info.route.points, watch, sorted[i]!, { scheduledStartAt: info.race.scheduledStartAt });
        watch = r.state;
        if (r.status !== 'IGNORED_STALE') check = { status: r.status, ...(r.detail ? { detail: r.detail } : {}) };
        if (r.started) {
          justStarted = r.started.startedAt;
          // The fixes from the line on are replayed, so the start of the run is not lost.
          rest = [...r.started.fixes, ...sorted.slice(i + 1)];
          break;
        }
      }
      state = justStarted !== undefined ? goLive(state, justStarted, 'AUTO_GPS') : { ...state, startWatch: watch, ...(check ? { startCheck: check } : {}) };
      sorted = justStarted !== undefined ? rest : [];
    }

    let tracker = state.tracker;
    for (const fix of sorted) tracker = info.free ? trackFreeFix(tracker, fix) : trackFix(info.route.points, tracker, fix).state;
    state = await remindIfNeeded(deps, info, { ...state, tracker }, now);
    const due = decideScheduled(info, state, now);
    state = due.state;
    await deps.store.saveState(state); // before the network: a crash during upload loses nothing
    if (justStarted !== undefined) await deps.notifier?.raceStarted(justStarted, info.raceName).catch(() => undefined);
    await notifyMessages(deps, state, due.show);
    state = await upload(deps, info, state, now);
    return afterUpload(deps, info, state, now);
  });
}

/** Try to upload now without new fixes (a timer while the screen is on, or the Runner's "gửi ngay"). */
export function flush(deps: EngineDeps, now: number): Promise<RunState | undefined> {
  return serialize(async () => {
    const info = await deps.store.loadInfo();
    const saved = await deps.store.loadState();
    if (!info || !saved) return undefined;
    const due = decideScheduled(info, await remindIfNeeded(deps, info, saved, now), now);
    await deps.store.saveState(due.state);
    await notifyMessages(deps, due.state, due.show);
    const state = await upload(deps, info, due.state, now);
    return afterUpload(deps, info, state, now);
  });
}

/** After the uploads: messages from the server, then save, then notify. */
async function afterUpload(deps: EngineDeps, info: RunInfo, uploaded: RunState, now: number): Promise<RunState> {
  const synced = await syncMessages(deps, info, uploaded, now);
  await deps.store.saveState(synced.state);
  await notifyMessages(deps, synced.state, synced.show);
  return synced.state;
}

/** "Tắt / bật thông báo lời nhắn": messages still show on the run screen, without a notification. */
export function setMessagesMuted(deps: EngineDeps, muted: boolean): Promise<RunState | undefined> {
  return serialize(async () => {
    const saved = await deps.store.loadState();
    if (!saved) return undefined;
    const state: RunState = { ...saved, messages: { ...(saved.messages ?? emptyMessages()), muted } };
    await deps.store.saveState(state);
    return state;
  });
}

export type { FeedItem };

/** "Tạm dừng" / "Tiếp tục" of a free run. Saved at once; the moving time stops while paused. */
export function setRunPaused(deps: EngineDeps, paused: boolean, now: number): Promise<RunState | undefined> {
  return serialize(async () => {
    const info = await deps.store.loadInfo();
    const saved = await deps.store.loadState();
    if (!info?.free || !saved || saved.stoppedAt !== undefined) return saved;
    const state: RunState = { ...saved, tracker: setFreePaused(saved.tracker, paused, now) };
    await deps.store.saveState(state);
    return state;
  });
}

/** The Runner taps "Bắt đầu ngay" while "Sẵn sàng": the race starts now (MANUAL). Nothing happens if already live. */
export function startNow(deps: EngineDeps, now: number): Promise<RunState | undefined> {
  return serialize(async () => {
    const info = await deps.store.loadInfo();
    const saved = await deps.store.loadState();
    if (!info || !saved || saved.phase !== 'ARMED') return saved;
    let state = goLive(saved, now, 'MANUAL');
    await deps.store.saveState(state);
    state = await upload(deps, info, state, now);
    await deps.store.saveState(state);
    return state;
  });
}

/**
 * The Runner taps "đã qua" on a checkpoint (or undoes it). Saved at once, then sent when there is a network.
 * An undo of a tap not yet sent just cancels it: the server never hears about either. Only a tap by the Runner
 * counts as CONFIRMED; the app never confirms anything by itself.
 */
export function setCheckpointConfirmed(deps: EngineDeps, checkpointId: string, confirmed: boolean, now: number): Promise<RunState | undefined> {
  return serialize(async () => {
    const info = await deps.store.loadInfo();
    const saved = await deps.store.loadState();
    if (!info || !saved || saved.stoppedAt !== undefined || saved.phase === 'ARMED' || !info.checkpoints.some((c) => c.id === checkpointId)) return saved;
    const isConfirmed = saved.confirmed?.[checkpointId] !== undefined;
    if (isConfirmed === confirmed) return saved; // double tap: nothing to do (the first time stays)

    const confirmedMap = { ...(saved.confirmed ?? {}) };
    let ops = [...(saved.checkpointOps ?? [])];
    const pendingConfirm = ops.findIndex((o) => o.checkpointId === checkpointId && o.action === 'CONFIRM');
    if (confirmed) confirmedMap[checkpointId] = now;
    else delete confirmedMap[checkpointId];
    if (!confirmed && pendingConfirm >= 0) ops.splice(pendingConfirm, 1);
    else {
      ops = ops.filter((o) => o.checkpointId !== checkpointId);
      ops.push({ checkpointId, action: confirmed ? 'CONFIRM' : 'CLEAR', at: now });
    }
    let state: RunState = { ...saved, confirmed: confirmedMap, checkpointOps: ops };
    await deps.store.saveState(state);
    state = await upload(deps, info, state, now);
    await deps.store.saveState(state);
    return state;
  });
}

/**
 * The Runner ends the run. Tracking stops at once. Then everything queued is sent and the server is told the
 * session is over. Offline, it stays "stopped but not ended": call again when there is a network, nothing is lost.
 */
export function finishRun(deps: EngineDeps, now: number): Promise<{ state: RunState; done: boolean } | undefined> {
  return serialize(async () => {
    const info = await deps.store.loadInfo();
    const saved = await deps.store.loadState();
    if (!info || !saved) return undefined;
    // Never started ("Sẵn sàng" cancelled): nothing on the server to end.
    if (saved.phase === 'ARMED') {
      const state: RunState = { ...saved, stoppedAt: now, ended: true };
      await deps.store.saveState(state);
      return { state, done: true };
    }
    let state: RunState = saved.stoppedAt === undefined ? { ...saved, stoppedAt: now } : saved;
    if (!state.ended) {
      state = await upload(deps, info, state, now);
      const queueEmpty = state.tracker.pending.length === 0 && (state.checkpointOps ?? []).length === 0;
      if (state.serverClosed) state = { ...state, ended: true };
      // A refused batch was dropped for good, so it does not block ending; no network or no sign-in does.
      else if (queueEmpty && state.problem?.kind !== 'OFFLINE' && state.problem?.kind !== 'UNAUTHORIZED') {
        const outcome = await deps.uploader.endSession(info);
        if (outcome.kind === 'OK' || outcome.kind === 'SESSION_CLOSED') {
          const { problem: _cleared, ...rest } = state;
          state = { ...rest, ended: true };
        } else state = { ...state, problem: problem(outcome, now) };
      }
    }
    await deps.store.saveState(state);
    return { state, done: state.ended };
  });
}
