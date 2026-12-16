import { freeRunState } from './engine/run-engine';
import type { RunInfo } from './engine/types';
import { freeRunName } from './free-run-name';
import { newRunId } from './races';
import { readServerUrl, saveNewRun } from './storage';

/**
 * "Chạy ngay" (owner's decision 16/12/2026): a run with no route, saved on the phone at once. The server hears of it
 * with the first upload (it may start with no network). The caller asks for location and starts GPS.
 */
export async function startFreeRun(now = Date.now()): Promise<RunInfo> {
  const info: RunInfo = {
    sessionId: newRunId(),
    serverUrl: await readServerUrl(),
    raceName: freeRunName(now),
    startedAt: now,
    free: true,
    route: { points: [], totalDistanceMeters: 0 },
    checkpoints: [],
  };
  await saveNewRun(info, freeRunState(now));
  return info;
}
