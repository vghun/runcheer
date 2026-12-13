import type { GpsFix } from '@runcheer/geo-core';
import type { LocationObject } from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { httpUploader } from '../api';
import { processFixes } from '../engine/run-engine';
import { localNotifier } from '../notifications';
import { fileVoiceCache } from '../voices';
import { runStore } from '../storage';

export const LOCATION_TASK = 'runcheer-location-task';

interface LocationTaskData {
  locations: LocationObject[];
}

export function toFix(l: LocationObject): GpsFix {
  return {
    lat: l.coords.latitude,
    lon: l.coords.longitude,
    // iOS gives a fraction of a millisecond; the server stores whole milliseconds.
    time: Math.round(l.timestamp),
    ...(l.coords.accuracy !== null && l.coords.accuracy !== undefined ? { accuracyMeters: l.coords.accuracy } : {}),
  };
}

/**
 * Runs in the background, even with the screen off. Defined at the top level of the app (index.ts imports this file),
 * as the task manager requires. All the work is in the run engine: match on the phone, save, upload when possible.
 */
TaskManager.defineTask<LocationTaskData>(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data?.locations?.length) return;
  try {
    await processFixes({ store: runStore, uploader: httpUploader, notifier: localNotifier, voices: fileVoiceCache }, data.locations.map(toFix), Date.now());
  } catch {
    // The state is saved before any upload, so a failure here loses no fix.
  }
});
