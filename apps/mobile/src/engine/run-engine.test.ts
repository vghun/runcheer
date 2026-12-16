import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { analyzeRoute, parseGpx, pointAtDistance, type GpsFix, type UpdatePayload } from '@runcheer/geo-core';
import { beforeEach, describe, expect, it } from 'vitest';
import { armedRunState, finishRun, flush, freeRunState, newRunState, processFixes, setCheckpointConfirmed, setMessagesMuted, setRunPaused, startNow } from './run-engine';
import type { EngineDeps, VoiceCache, FeedItem, FetchOutcome, Notifier, RemoteMessage, RunInfo, RunState, RunStore, StartOp, UploadOutcome, Uploader } from './types';

const parsed = parseGpx(new Uint8Array(readFileSync(resolve(process.cwd(), '../../packages/geo-core/fixtures/hbs_suoi_da_nam_ho_la_ban.gpx'))));
if (!parsed.ok) throw new Error('fixture rejected');
const route = analyzeRoute(parsed.route);
const T0 = 1_800_000_000_000;

const info: RunInfo = {
  sessionId: 's1',
  serverUrl: 'http://api.test',
  startedAt: T0,
  route: { points: route.points.map((p) => ({ lat: p.lat, lon: p.lon, distanceMeters: p.distanceMeters })), totalDistanceMeters: route.totalDistanceMeters },
  checkpoints: [
    { id: 'c1', name: 'Nước 1', type: 'WATER_STATION', distanceMeters: 1000, lat: 21, lon: 105, dataSource: 'ROUTE' },
    { id: 'c2', name: 'Nước 2', type: 'WATER_STATION', distanceMeters: 2000, lat: 21, lon: 105, dataSource: 'ROUTE' },
  ],
};

class MemoryStore implements RunStore {
  state: RunState | undefined = newRunState();
  info: RunInfo = info;
  saves = 0;
  async loadInfo() { return this.info; }
  async loadState() { return this.state && structuredClone(this.state); }
  async saveState(s: RunState) { this.state = structuredClone(s); this.saves++; }
}

/** A fake server that behaves like the real one: skips samples it already has, refuses going backwards. */
class FakeServer implements Uploader {
  stored: { time: number; progressMeters: number }[] = [];
  calls = 0;
  ends = 0;
  /** What the next calls do: 'ok', 'offline', 'lost-reply' (server applies, reply never arrives), a status... */
  script: Array<'ok' | 'offline' | 'lost-reply' | 'unauthorized' | 'closed' | 'rejected'> = [];
  lastPayload: UpdatePayload | undefined;
  maxBatch = 0;

  async sendUpdate(_i: unknown, payload: UpdatePayload): Promise<UploadOutcome> {
    this.calls++;
    this.log?.push('update');
    this.maxBatch = Math.max(this.maxBatch, payload.samples.length);
    const step = this.script.shift() ?? 'ok';
    if (step === 'offline') return { kind: 'OFFLINE' };
    if (step === 'unauthorized') return { kind: 'UNAUTHORIZED' };
    if (step === 'closed') return { kind: 'SESSION_CLOSED' };
    if (step === 'rejected') return { kind: 'REJECTED', message: 'Dữ liệu bị từ chối.' };
    const last = this.stored.at(-1)?.time ?? -Infinity;
    for (const s of payload.samples) if (s.time > last) this.stored.push(s);
    this.lastPayload = payload;
    return step === 'lost-reply' ? { kind: 'OFFLINE' } : { kind: 'OK' };
  }
  /** What the server holds: checkpoint id -> confirmation time. Like the real one, the first time stays. */
  confirmedOnServer = new Map<string, number>();
  confirmCalls: Array<{ id: string; confirmed: boolean; at: number }> = [];
  async confirmCheckpoint(_i: unknown, id: string, confirmed: boolean, at: number): Promise<UploadOutcome> {
    const step = this.script.shift() ?? 'ok';
    if (step === 'offline') return { kind: 'OFFLINE' };
    if (step === 'unauthorized') return { kind: 'UNAUTHORIZED' };
    if (step === 'rejected') return { kind: 'REJECTED', message: 'Máy chủ không nhận.' };
    this.confirmCalls.push({ id, confirmed, at });
    if (confirmed) { if (!this.confirmedOnServer.has(id)) this.confirmedOnServer.set(id, at); } else this.confirmedOnServer.delete(id);
    return step === 'lost-reply' ? { kind: 'OFFLINE' } : { kind: 'OK' };
  }
  /** Order of calls, to check that a race start goes before any progress. */
  log: string[] = [];
  starts: StartOp[] = [];
  startScript: Array<'ok' | 'offline' | 'rejected'> = [];
  async startFree(_i: unknown, op: StartOp): Promise<UploadOutcome> {
    const step = this.startScript.shift() ?? 'ok';
    this.log.push(`free:${step}`);
    if (step === 'offline') return { kind: 'OFFLINE' };
    if (step === 'rejected') return { kind: 'REJECTED', message: 'Bạn đang có một buổi chạy chưa kết thúc.' };
    this.starts.push(op);
    return { kind: 'OK' };
  }
  async startRace(_i: unknown, op: StartOp): Promise<UploadOutcome> {
    const step = this.startScript.shift() ?? 'ok';
    this.log.push(`start:${step}`);
    if (step === 'offline') return { kind: 'OFFLINE' };
    if (step === 'rejected') return { kind: 'REJECTED', message: 'Race đã bắt đầu trên một thiết bị khác.' };
    this.starts.push(op);
    return { kind: 'OK' };
  }
  /** Spectators' messages held by the fake server. `messagesOffline`: the next message fetches fail. */
  raceMessages: RemoteMessage[] = [];
  instant: RemoteMessage[] = [];
  messagesOffline = false;
  instantAsks: Array<number | undefined> = [];
  async fetchRaceMessages(): Promise<FetchOutcome> {
    return this.messagesOffline ? { kind: 'OFFLINE' } : { kind: 'OK', messages: structuredClone(this.raceMessages) };
  }
  async fetchInstantMessages(_i: unknown, after: number | undefined): Promise<FetchOutcome> {
    this.instantAsks.push(after);
    if (this.messagesOffline) return { kind: 'OFFLINE' };
    return { kind: 'OK', messages: this.instant.filter((m) => !m.hidden && (after === undefined || m.createdAt > after)) };
  }
  async endSession(): Promise<UploadOutcome> {
    this.ends++;
    const step = this.script.shift() ?? 'ok';
    return step === 'offline' ? { kind: 'OFFLINE' } : { kind: 'OK' };
  }
}

function fixes(from: number, to: number, speed = 3): GpsFix[] {
  const out: GpsFix[] = [];
  for (let s = from; s <= to; s++) {
    const p = pointAtDistance(route.points, Math.min(route.totalDistanceMeters, s * speed))!;
    out.push({ lat: p.lat, lon: p.lon, time: T0 + s * 1000, accuracyMeters: 8 });
  }
  return out;
}

let store: MemoryStore;
let server: FakeServer;
let deps: EngineDeps;
beforeEach(() => {
  store = new MemoryStore();
  server = new FakeServer();
  deps = { store, uploader: server };
});

describe('phone run engine', () => {
  it('matches on the phone, saves, and uploads the progress samples', async () => {
    const state = (await processFixes(deps, fixes(0, 60), T0 + 61_000))!;
    expect(state.tracker.pending).toHaveLength(0);
    expect(server.stored).toHaveLength(13); // t = 0, 5 ... 60
    expect(server.stored.at(-1)!.progressMeters).toBeCloseTo(180, 0);
    expect(server.lastPayload?.match?.status).toBe('ON_ROUTE');
    expect(state.lastUploadAt).toBe(T0 + 61_000);
    expect(state.problem).toBeUndefined();
  });

  it('works with no network: fixes are matched and saved, the queue grows, nothing is lost', async () => {
    server.script = ['offline', 'offline'];
    await processFixes(deps, fixes(0, 30), T0 + 31_000);
    const state = (await processFixes(deps, fixes(31, 60), T0 + 61_000))!;
    expect(server.stored).toHaveLength(0);
    expect(state.tracker.pending).toHaveLength(13);
    expect(state.problem?.kind).toBe('OFFLINE');
    expect(state.tracker.match.progressMeters).toBeGreaterThan(150); // matching kept going
    // Network is back: the whole queue goes out, in order.
    const after = (await flush(deps, T0 + 70_000))!;
    expect(after.tracker.pending).toHaveLength(0);
    expect(after.problem).toBeUndefined();
    expect(server.stored.map((s) => s.time)).toEqual([...server.stored.map((s) => s.time)].sort((a, b) => a - b));
    expect(server.stored).toHaveLength(13);
  });

  it('a reply lost after the server stored the data: the retry does not duplicate or break anything', async () => {
    server.script = ['lost-reply'];
    await processFixes(deps, fixes(0, 30), T0 + 31_000);
    expect(server.stored).toHaveLength(7);
    const state = (await processFixes(deps, fixes(31, 60), T0 + 61_000))!;
    expect(state.tracker.pending).toHaveLength(0);
    expect(server.stored).toHaveLength(13);
    expect(new Set(server.stored.map((s) => s.time)).size).toBe(13);
  });

  it('a long offline backlog goes out in batches of at most 500', async () => {
    store.state = { ...newRunState(), tracker: { ...newRunState().tracker, pending: Array.from({ length: 1300 }, (_, i) => ({ time: T0 + i * 5000, progressMeters: i })) } };
    await flush(deps, T0 + 10_000_000);
    expect(server.stored).toHaveLength(1300);
    expect(server.maxBatch).toBeLessThanOrEqual(500);
    expect(server.calls).toBe(3);
  });

  it('an expired sign-in keeps the queue and says so; after signing in again it goes out', async () => {
    server.script = ['unauthorized'];
    const state = (await processFixes(deps, fixes(0, 30), T0 + 31_000))!;
    expect(state.problem?.kind).toBe('UNAUTHORIZED');
    expect(state.tracker.pending).toHaveLength(7);
    const after = (await flush(deps, T0 + 40_000))!;
    expect(after.tracker.pending).toHaveLength(0);
    expect(server.stored).toHaveLength(7);
  });

  it('a batch the server refuses for good is dropped and counted; the next data still goes out', async () => {
    server.script = ['rejected'];
    const first = (await processFixes(deps, fixes(0, 30), T0 + 31_000))!;
    expect(first.rejectedSamples).toBe(7);
    expect(first.tracker.pending).toHaveLength(0);
    const second = (await processFixes(deps, fixes(31, 60), T0 + 61_000))!;
    expect(second.problem).toBeUndefined();
    expect(server.stored).toHaveLength(6);
  });

  it('when the server says the session is closed, uploads stop but the phone does not crash', async () => {
    server.script = ['closed'];
    const state = (await processFixes(deps, fixes(0, 30), T0 + 31_000))!;
    expect(state.serverClosed).toBe(true);
    await processFixes(deps, fixes(31, 60), T0 + 61_000);
    expect(server.calls).toBe(1);
  });

  it('ending: tracking stops, everything is sent, then the server is told; fixes after the end are ignored', async () => {
    await processFixes(deps, fixes(0, 30), T0 + 31_000);
    const done = (await finishRun(deps, T0 + 40_000))!;
    expect(done.done).toBe(true);
    expect(server.ends).toBe(1);
    const after = (await processFixes(deps, fixes(41, 90), T0 + 91_000))!;
    expect(after.tracker.pending).toHaveLength(0);
    expect(after.tracker.match.progressMeters).toBe(done.state.tracker.match.progressMeters);
  });

  it('ending with no network: stopped but not ended, nothing lost; ending again later finishes it once', async () => {
    server.script = ['offline'];
    await processFixes(deps, fixes(0, 30), T0 + 31_000); // this upload fails: 7 samples queued
    server.script = ['offline'];
    const first = (await finishRun(deps, T0 + 40_000))!;
    expect(first.done).toBe(false);
    expect(first.state.stoppedAt).toBe(T0 + 40_000);
    expect(first.state.tracker.pending).toHaveLength(7);
    expect(server.ends).toBe(0);
    const second = (await finishRun(deps, T0 + 100_000))!;
    expect(second.done).toBe(true);
    expect(second.state.stoppedAt).toBe(T0 + 40_000); // the end time stays the moment the Runner pressed it
    expect(server.stored).toHaveLength(7);
    expect(server.ends).toBe(1);
    expect((await finishRun(deps, T0 + 200_000))!.done).toBe(true);
    expect(server.ends).toBe(1);
  });

  it('calls arriving together are applied one after another: no fix is lost', async () => {
    await Promise.all([processFixes(deps, fixes(0, 20), T0 + 21_000), processFixes(deps, fixes(21, 40), T0 + 41_000), processFixes(deps, fixes(41, 60), T0 + 61_000)]);
    expect(server.stored).toHaveLength(13);
    expect(store.state!.tracker.match.progressMeters).toBeGreaterThan(160);
  });

  it('does nothing when there is no active run (background task fires after the run was cleared)', async () => {
    store.state = undefined;
    expect(await processFixes(deps, fixes(0, 10), T0)).toBeUndefined();
    expect(server.calls).toBe(0);
  });

  it('state saved before the upload: a crash during upload keeps the matched data', async () => {
    const crashing: Uploader = {
      sendUpdate: async () => { throw new Error('app killed'); },
      confirmCheckpoint: async () => ({ kind: 'OK' }),
      endSession: async () => ({ kind: 'OK' }),
      startRace: async () => ({ kind: 'OK' }),
      startFree: async () => ({ kind: 'OK' }),
      fetchRaceMessages: async () => ({ kind: 'OK', messages: [] }),
      fetchInstantMessages: async () => ({ kind: 'OK', messages: [] }),
    };
    await expect(processFixes({ store, uploader: crashing }, fixes(0, 30), T0 + 31_000)).rejects.toThrow('app killed');
    expect(store.state!.tracker.pending).toHaveLength(7);
  });
});

describe('checkpoint confirmation on the phone (CONFIRMED)', () => {
  it('FR-050: a tap is saved and sent with the time the Runner tapped', async () => {
    const st = (await setCheckpointConfirmed(deps, 'c1', true, T0 + 5000))!;
    expect(st.confirmed).toEqual({ c1: T0 + 5000 });
    expect(st.checkpointOps).toEqual([]);
    expect(server.confirmedOnServer.get('c1')).toBe(T0 + 5000);
  });

  it('offline: the tap stays on the phone, shows as confirmed, and is sent later with the original time', async () => {
    server.script = ['offline'];
    const st = (await setCheckpointConfirmed(deps, 'c1', true, T0 + 5000))!;
    expect(st.confirmed).toEqual({ c1: T0 + 5000 });
    expect(st.checkpointOps).toHaveLength(1);
    expect(st.problem?.kind).toBe('OFFLINE');
    await flush(deps, T0 + 90_000);
    expect(server.confirmedOnServer.get('c1')).toBe(T0 + 5000);
    expect((store.state!.checkpointOps ?? [])).toHaveLength(0);
  });

  it('a lost reply then a retry leaves one confirmation with the first time', async () => {
    server.script = ['lost-reply'];
    await setCheckpointConfirmed(deps, 'c1', true, T0 + 5000);
    await flush(deps, T0 + 20_000);
    expect(server.confirmedOnServer.get('c1')).toBe(T0 + 5000);
    expect(store.state!.checkpointOps).toHaveLength(0);
  });

  it('undoing a tap that was not sent yet cancels it: the server never hears of it', async () => {
    server.script = ['offline'];
    await setCheckpointConfirmed(deps, 'c1', true, T0 + 5000);
    const st = (await setCheckpointConfirmed(deps, 'c1', false, T0 + 6000))!;
    expect(st.confirmed).toEqual({});
    expect(st.checkpointOps).toEqual([]);
    await flush(deps, T0 + 7000);
    expect(server.confirmCalls).toHaveLength(0);
  });

  it('undoing a confirmed one sends the undo; tapping twice does nothing the second time', async () => {
    await setCheckpointConfirmed(deps, 'c1', true, T0 + 5000);
    await setCheckpointConfirmed(deps, 'c1', true, T0 + 5500);
    expect(server.confirmCalls).toHaveLength(1);
    await setCheckpointConfirmed(deps, 'c1', false, T0 + 6000);
    expect(server.confirmedOnServer.has('c1')).toBe(false);
    expect(store.state!.confirmed).toEqual({});
  });

  it('a tap the server refuses is dropped and the checkpoint is shown unconfirmed again', async () => {
    server.script = ['rejected'];
    const st = (await setCheckpointConfirmed(deps, 'c1', true, T0 + 5000))!;
    expect(st.confirmed).toEqual({});
    expect(st.checkpointOps).toEqual([]);
    expect(st.problem?.kind).toBe('REJECTED');
  });

  it('ignores an unknown checkpoint and taps after the Runner stopped', async () => {
    expect((await setCheckpointConfirmed(deps, 'zz', true, T0))!.confirmed).toBeUndefined();
    await finishRun(deps, T0 + 1000);
    expect((await setCheckpointConfirmed(deps, 'c1', true, T0 + 2000))!.confirmed).toBeUndefined();
  });

  it('finishing waits for unsent taps: offline it is not "ended", online it sends them first', async () => {
    server.script = ['offline'];
    await setCheckpointConfirmed(deps, 'c1', true, T0 + 5000);
    server.script = ['offline'];
    const offline = (await finishRun(deps, T0 + 10_000))!;
    expect(offline.done).toBe(false);
    expect(server.ends).toBe(0);
    const online = (await finishRun(deps, T0 + 20_000))!;
    expect(online.done).toBe(true);
    expect(server.confirmedOnServer.get('c1')).toBe(T0 + 5000);
  });
});

describe('FR-063 race on the phone: "Sẵn sàng" and auto start', () => {
  const GUN = T0 + 10 * 60_000;
  /** A fix `d` m along the route at time `t`. */
  const at = (d: number, t: number): GpsFix => {
    const p = pointAtDistance(route.points, d)!;
    return { lat: p.lat, lon: p.lon, time: t, accuracyMeters: 8 };
  };
  const standing = (from: number, to: number) => Array.from({ length: Math.floor((to - from) / 2000) + 1 }, (_, i) => at(0, from + i * 2000));
  const runningFrom = (t0: number, meters: number) => Array.from({ length: Math.floor(meters / 6) + 1 }, (_, i) => at(i * 6, t0 + i * 2000));

  class Notes implements Notifier {
    started: number[] = [];
    reminders = 0;
    async raceStarted(at: number) { this.started.push(at); }
    async manualStartReminder() { this.reminders++; }
    async message() {}
  }
  let notes: Notes;

  beforeEach(() => {
    notes = new Notes();
    store.info = { ...info, sessionId: '0b9f5f3c-1c1e-4f63-9a51-0f7a6d1c2b3e', race: { id: 'race1', scheduledStartAt: GUN } };
    store.state = armedRunState();
    deps = { store, uploader: server, notifier: notes };
  });

  it('waiting at the line sends nothing; leaving after the gun starts the race, sends the start first, then progress from the line', async () => {
    const waiting = (await processFixes(deps, standing(GUN - 5 * 60_000, GUN + 20_000), GUN + 20_000))!;
    expect(waiting.phase).toBe('ARMED');
    expect(server.log).toEqual([]);

    const st = (await processFixes(deps, runningFrom(GUN + 22_000, 120), GUN + 70_000))!;
    expect(st.phase).toBe('LIVE');
    expect(st.startedBy).toBe('AUTO_GPS');
    expect(st.startedAt).toBeGreaterThanOrEqual(GUN + 20_000);
    expect(st.startedAt).toBeLessThanOrEqual(GUN + 26_000);
    expect(notes.started).toEqual([st.startedAt]);
    expect(server.starts).toEqual([{ startedAt: st.startedAt, startedBy: 'AUTO_GPS' }]);
    expect(server.log[0]).toBe('start:ok');
    expect(server.log.slice(1).every((c) => c === 'update')).toBe(true);
    // Progress was matched from the line: the first sample is near km 0, nothing before the start was sent.
    expect(server.stored[0]!.time).toBeGreaterThanOrEqual(st.startedAt!);
    expect(server.stored[0]!.progressMeters).toBeLessThan(20);
    expect(st.startOp).toBeUndefined();
  });

  it('offline at the start: matching goes on, the start and the samples wait, then go out in that order', async () => {
    await processFixes(deps, standing(GUN - 60_000, GUN + 10_000), GUN + 10_000);
    server.startScript = ['offline'];
    const offline = (await processFixes(deps, runningFrom(GUN + 12_000, 150), GUN + 70_000))!;
    expect(offline.phase).toBe('LIVE');
    expect(offline.startOp).toBeDefined();
    expect(offline.problem?.kind).toBe('OFFLINE');
    expect(server.calls).toBe(0);
    expect(offline.tracker.pending.length).toBeGreaterThan(0);

    const back = (await flush(deps, GUN + 120_000))!;
    expect(back.startOp).toBeUndefined();
    expect(back.tracker.pending).toHaveLength(0);
    expect(server.log).toEqual(['start:offline', 'start:ok', 'update']);
  });

  it('"Bắt đầu ngay" starts by hand, at the tap', async () => {
    await processFixes(deps, standing(GUN - 60_000, GUN), GUN);
    const st = (await startNow(deps, GUN + 5000))!;
    expect(st).toMatchObject({ phase: 'LIVE', startedAt: GUN + 5000, startedBy: 'MANUAL' });
    expect(server.starts).toEqual([{ startedAt: GUN + 5000, startedBy: 'MANUAL' }]);
    expect(notes.started).toEqual([]);
    // Already live: a second tap changes nothing.
    expect((await startNow(deps, GUN + 9000))!.startedAt).toBe(GUN + 5000);
  });

  it('the server refuses the start for good (started on another phone): uploads stop and the Runner is told why', async () => {
    await processFixes(deps, standing(GUN - 60_000, GUN), GUN);
    server.startScript = ['rejected'];
    const st = (await startNow(deps, GUN + 1000))!;
    expect(st.serverClosed).toBe(true);
    expect(st.problem?.message).toBe('Race đã bắt đầu trên một thiết bị khác.');
    await processFixes(deps, runningFrom(GUN + 3000, 60), GUN + 30_000);
    expect(server.calls).toBe(0);
  });

  it('reminds once to start by hand 15 minutes after the scheduled time', async () => {
    await processFixes(deps, standing(GUN - 60_000, GUN), GUN);
    await flush(deps, GUN + 14 * 60_000);
    expect(notes.reminders).toBe(0);
    await flush(deps, GUN + 16 * 60_000);
    await flush(deps, GUN + 17 * 60_000);
    expect(notes.reminders).toBe(1);
  });

  it('cancelling "Sẵn sàng" before the start ends locally, with nothing sent', async () => {
    const res = (await finishRun(deps, GUN - 60_000))!;
    expect(res.done).toBe(true);
    expect(server.log).toEqual([]);
    expect(server.ends).toBe(0);
  });

  it('checkpoint taps are ignored before the start', async () => {
    expect((await setCheckpointConfirmed(deps, 'c1', true, GUN - 1000))!.confirmed).toBeUndefined();
  });
});


describe('FR-064 to FR-066 spectators\' messages on the phone (text, no voice)', () => {
  const GUN = T0;
  const scheduled = (id: string, trigger: RemoteMessage['trigger'], extra: Partial<RemoteMessage> = {}): RemoteMessage => ({ id, kind: 'SCHEDULED', text: `lời ${id}`, trigger, hidden: false, createdAt: T0 - 86_400_000, ...extra });
  class Notes implements Notifier {
    shown: FeedItem[] = [];
    async raceStarted() {}
    async manualStartReminder() {}
    async message(item: FeedItem) { this.shown.push(item); }
  }
  let notes: Notes;

  beforeEach(() => {
    notes = new Notes();
    store.info = { ...info, race: { id: 'race1', scheduledStartAt: GUN } };
    store.state = armedRunState();
    deps = { store, uploader: server, notifier: notes };
    server.raceMessages = [
      scheduled('km0.1', { kind: 'KM', meters: 100 }),
      scheduled('cp1', { kind: 'CHECKPOINT', checkpointId: 'c1' }),
      scheduled('hid', { kind: 'KM', meters: 50 }, { hidden: true }),
      scheduled('t1', { kind: 'ELAPSED', ms: 60_000 }),
    ];
  });

  it('downloads scheduled messages while "Sẵn sàng" (hidden ones left out), then shows them offline at the marks, once', async () => {
    const armed = (await flush(deps, GUN - 60_000))!;
    expect(armed.messages?.scheduled.map((m) => m.id)).toEqual(['km0.1', 'cp1', 't1']);
    expect(armed.messages?.syncedAt).toBe(GUN - 60_000);
    await startNow(deps, GUN);

    server.messagesOffline = true; // no network from here on: the marks still work
    const s1 = (await processFixes(deps, fixes(0, 40), GUN + 41_000))!; // ~120 m
    expect(notes.shown.map((x) => [x.id, x.outcome, x.mark])).toEqual([['km0.1', 'SHOW', 'Tại km 0,1']]);
    const s2 = (await processFixes(deps, fixes(41, 80), GUN + 81_000))!; // ~240 m, 81 s
    expect(notes.shown.map((x) => x.id)).toEqual(['km0.1', 't1']);
    expect(s2.messages?.feed.map((x) => x.id)).toEqual(['km0.1', 't1']);
    expect(s1.messages?.syncProblem).toBeUndefined();
    const s3 = (await flush(deps, GUN + 6 * 60_000))!;
    expect(s3.messages?.syncProblem).toBeDefined(); // the 5-minute refresh failed: noted, the downloaded list stays
    expect(s3.messages?.scheduled).toHaveLength(3);
    expect(notes.shown).toHaveLength(2); // never twice
  });

  it('a jump past a mark by more than 2 km goes to the inbox, not on screen', async () => {
    await flush(deps, GUN - 60_000);
    await startNow(deps, GUN);
    server.raceMessages = [];
    const st = (await processFixes(deps, fixes(0, 400, 7), GUN + 401_000))!; // one batch ending ~2.8 km: c1 at 1 km is 1.8 km late
    const byId = Object.fromEntries((st.messages?.feed ?? []).map((x) => [x.id, x.outcome]));
    expect(byId['cp1']).toBe('SHOW_LATE');
    expect(byId['km0.1']).toBe('INBOX');
    expect(notes.shown.map((x) => x.id)).not.toContain('km0.1');
  });

  it('instant messages: fetched after the start is accepted, newest 3 shown, old ones to the inbox, cursor moves on', async () => {
    store.state = newRunState();
    store.info = info; // a free run
    server.instant = [1, 2, 3, 4].map((i) => ({ id: `i${i}`, kind: 'INSTANT', text: `cố lên ${i}`, hidden: false, createdAt: T0 + i * 1000 }));
    server.instant.push({ id: 'old', kind: 'INSTANT', text: 'cũ', hidden: false, createdAt: T0 - 10 * 60_000 });
    const st = (await flush(deps, T0 + 10_000))!;
    expect(notes.shown.map((x) => x.id)).toEqual(['i2', 'i3', 'i4']);
    expect(Object.fromEntries(st.messages!.feed.map((x) => [x.id, x.outcome]))).toMatchObject({ i1: 'INBOX', old: 'INBOX' });
    expect(st.messages?.instantAfter).toBe(T0 + 4000);

    await flush(deps, T0 + 15_000); // under 10 s: not asked again
    expect(server.instantAsks).toEqual([undefined]);
    server.instant.push({ id: 'i5', kind: 'INSTANT', text: 'nữa', hidden: false, createdAt: T0 + 18_000 });
    await setMessagesMuted(deps, true);
    const later = (await flush(deps, T0 + 21_000))!;
    expect(server.instantAsks).toEqual([undefined, T0 + 4000]);
    expect(later.messages?.feed.at(-1)).toMatchObject({ id: 'i5', outcome: 'SHOW' });
    expect(notes.shown).toHaveLength(3); // muted: listed, no notification
  });

  it('no instant fetch before the race start reaches the server', async () => {
    await flush(deps, GUN - 60_000);
    server.startScript = ['offline', 'offline'];
    await startNow(deps, GUN);
    await flush(deps, GUN + 20_000);
    expect(server.instantAsks).toEqual([]);
  });
});

describe('FR-064 voice messages on the phone', () => {
  class Notes implements Notifier {
    shown: FeedItem[] = [];
    async raceStarted() {}
    async manualStartReminder() {}
    async message(item: FeedItem) { this.shown.push(item); }
  }
  /** Files "downloaded" by id; `failing` ids never download. */
  class FakeVoices implements VoiceCache {
    files = new Set<string>();
    failing = new Set<string>();
    async ensure(ms: readonly RemoteMessage[]) {
      const voiced = ms.filter((m) => m.audio && !m.hidden);
      for (const m of voiced) if (!this.failing.has(m.id)) this.files.add(m.id);
      return { have: voiced.filter((m) => this.files.has(m.id)).length, total: voiced.length };
    }
  }
  let notes: Notes;
  let voices: FakeVoices;
  const voiceMsg = (id: string, meters: number): RemoteMessage => ({ id, kind: 'SCHEDULED', text: '', trigger: { kind: 'KM', meters }, audio: { durationMs: 4000, url: 'https://x/sig' }, hidden: false, createdAt: T0 - 1 });

  beforeEach(() => {
    notes = new Notes();
    voices = new FakeVoices();
    store.info = { ...info, race: { id: 'race1', scheduledStartAt: T0 } };
    store.state = armedRunState();
    deps = { store, uploader: server, notifier: notes, voices };
  });

  it('downloads recordings while waiting, counts them ("giọng X/Y"), and shows them with their length at the mark', async () => {
    server.raceMessages = [voiceMsg('v1', 100), voiceMsg('v2', 150)];
    voices.failing.add('v2');
    const armed = (await flush(deps, T0 - 60_000))!;
    expect(armed.messages?.voices).toEqual({ have: 1, total: 2 });
    voices.failing.clear();
    const retried = (await flush(deps, T0 - 60_000 + 25_000))!; // a missing file is tried again sooner than the minute
    expect(retried.messages?.voices).toEqual({ have: 2, total: 2 });
    await startNow(deps, T0);
    server.messagesOffline = true;
    await processFixes(deps, fixes(0, 60), T0 + 61_000);
    expect(notes.shown.map((x) => [x.id, x.voiceMs])).toEqual([['v1', 4000], ['v2', 4000]]);
  });

  it('instant recordings are downloaded before they show', async () => {
    store.state = newRunState();
    store.info = info;
    server.instant = [{ id: 'i1', kind: 'INSTANT', text: '', audio: { durationMs: 3000, url: 'https://x/sig' }, hidden: false, createdAt: T0 + 1000 }];
    await flush(deps, T0 + 5000);
    expect(voices.files.has('i1')).toBe(true);
    expect(notes.shown).toMatchObject([{ id: 'i1', voiceMs: 3000 }]);
  });
});

describe('free run ("Chạy ngay", no route)', () => {
  const freeInfo: RunInfo = { sessionId: 'f1', serverUrl: 'http://api.test', startedAt: T0, free: true, route: { points: [], totalDistanceMeters: 0 }, checkpoints: [] };
  /** North at 3 m/s, one fix every 2 s, from `fromS` seconds after T0. */
  const north = (fromS: number, seconds: number, fromM: number): GpsFix[] =>
    Array.from({ length: seconds / 2 }, (_, i) => ({ lat: 21 + (fromM + i * 6) / 111_195, lon: 105, time: T0 + (fromS + i * 2) * 1000, accuracyMeters: 5 }));

  let store: MemoryStore;
  let server: FakeServer;
  let deps: EngineDeps;
  beforeEach(() => {
    store = new MemoryStore();
    store.info = freeInfo;
    store.state = freeRunState(T0);
    server = new FakeServer();
    deps = { store, uploader: server };
  });

  it('starts offline, measures by GPS, then tells the server it started before sending the path', async () => {
    server.startScript = ['offline'];
    await processFixes(deps, north(0, 60, 0), T0 + 60_000);
    expect(store.state!.startOp).toBeDefined();
    expect(server.calls).toBe(0);
    expect(store.state!.tracker.free!.distanceMeters).toBeGreaterThan(160);
    await processFixes(deps, north(60, 60, 180), T0 + 120_000);
    expect(server.log.slice(0, 3)).toEqual(['free:offline', 'free:ok', 'update']);
    expect(store.state!.startOp).toBeUndefined();
    expect(server.lastPayload!.moving!.distanceMeters).toBeGreaterThan(330);
    expect(server.lastPayload!.samples.every((x) => x.lat !== undefined && x.lon !== undefined)).toBe(true);
  });

  it('"Tạm dừng" stops the moving time and the distance until "Tiếp tục"', async () => {
    await processFixes(deps, north(0, 60, 0), T0 + 60_000);
    await setRunPaused(deps, true, T0 + 61_000);
    const at = store.state!.tracker.free!;
    await processFixes(deps, north(62, 60, 180), T0 + 122_000);
    expect(store.state!.tracker.free!.distanceMeters).toBe(at.distanceMeters);
    await setRunPaused(deps, false, T0 + 123_000);
    await processFixes(deps, north(124, 60, 360), T0 + 184_000);
    const f = store.state!.tracker.free!;
    expect(f.distanceMeters).toBeGreaterThan(320);
    expect(f.distanceMeters).toBeLessThan(370);
    expect(f.movingMs / 1000).toBeLessThan(125);
  });
});
