import { currentServerUrl } from './server-url';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import type { RunInfo, RunState, RunStore } from './engine/types';

const AUTH_KEY = 'runcheer.auth';
const SERVER_KEY = 'runcheer.serverUrl';
const RUN_INFO_KEY = 'runcheer.run.info';
const RUN_STATE_KEY = 'runcheer.run.state';

export interface StoredAuth {
  token: string;
  /** Epoch ms. The server enforces it too. */
  expiresAt: number;
  displayName: string;
}

/**
 * The sign-in token goes in the system keychain. `AFTER_FIRST_UNLOCK` matters: the background task runs while
 * the phone is locked, and the default (only when unlocked) would make the upload fail there.
 */
export async function saveAuth(auth: StoredAuth): Promise<void> {
  await SecureStore.setItemAsync(AUTH_KEY, JSON.stringify(auth), { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
}

export async function readAuth(): Promise<StoredAuth | undefined> {
  const raw = await SecureStore.getItemAsync(AUTH_KEY);
  if (!raw) return undefined;
  try {
    const auth = JSON.parse(raw) as StoredAuth;
    return typeof auth.token === 'string' && typeof auth.expiresAt === 'number' && auth.expiresAt > Date.now() ? auth : undefined;
  } catch {
    return undefined;
  }
}

/** The token even if its time is up: the server answers 401 and the Runner is told to sign in again. */
export async function readToken(): Promise<string | undefined> {
  const raw = await SecureStore.getItemAsync(AUTH_KEY);
  if (!raw) return undefined;
  try {
    return (JSON.parse(raw) as StoredAuth).token;
  } catch {
    return undefined;
  }
}

export async function clearAuth(): Promise<void> {
  await SecureStore.deleteItemAsync(AUTH_KEY);
}

/**
 * The hosted API (Vercel, Seoul, since 13/12/2026). Sign-in and sign-up use it unless the Runner opens
 * "Máy chủ khác" (e.g. http://192.168.1.20:3001 to test against a computer on the same Wi-Fi).
 * EXPO_PUBLIC_API_URL overrides it at build time; dot access is required for Expo to inline it.
 */
export const DEFAULT_SERVER_URL = process.env.EXPO_PUBLIC_API_URL ?? 'https://runcheer-api.vercel.app';

/** The address saved at the last sign-in; runs and share links keep using it. A saved old host is moved to the current one. */
export async function readServerUrl(): Promise<string> {
  return currentServerUrl(await AsyncStorage.getItem(SERVER_KEY), DEFAULT_SERVER_URL);
}

export async function saveServerUrl(url: string): Promise<void> {
  await AsyncStorage.setItem(SERVER_KEY, url.trim().replace(/\/+$/, ''));
}

/** The active run lives on disk, so the background task and the screens (separate JS contexts) share it. */
export const runStore: RunStore = {
  async loadInfo() {
    const raw = await AsyncStorage.getItem(RUN_INFO_KEY);
    return raw ? (JSON.parse(raw) as RunInfo) : undefined;
  },
  async loadState() {
    const raw = await AsyncStorage.getItem(RUN_STATE_KEY);
    return raw ? (JSON.parse(raw) as RunState) : undefined;
  },
  async saveState(state) {
    await AsyncStorage.setItem(RUN_STATE_KEY, JSON.stringify(state));
  },
};

export async function saveNewRun(info: RunInfo, state: RunState): Promise<void> {
  await AsyncStorage.multiSet([
    [RUN_INFO_KEY, JSON.stringify(info)],
    [RUN_STATE_KEY, JSON.stringify(state)],
  ]);
}

export async function clearRun(): Promise<void> {
  await AsyncStorage.multiRemove([RUN_INFO_KEY, RUN_STATE_KEY]);
}
