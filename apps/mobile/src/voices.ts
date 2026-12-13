import { createAudioPlayer, setAudioModeAsync, setIsAudioActiveAsync } from 'expo-audio';
import { Directory, File, Paths } from 'expo-file-system';
import type { RemoteMessage, VoiceCache } from './engine/types';

/**
 * Spectators' voice recordings on the phone (FR-064): downloaded before the start from a signed address, so they
 * play with no network (CLAUDE.md rule 6). WAV files, played as they are.
 */
const dir = () => new Directory(Paths.document, 'voices');
const fileOf = (id: string) => new File(dir(), `${id.replace(/[^A-Za-z0-9-]/g, '')}.wav`);

export function hasVoice(id: string): boolean {
  try {
    return fileOf(id).exists;
  } catch {
    return false;
  }
}

/** The local file of a message's recording, if downloaded. */
export function voiceUri(id: string): string | undefined {
  return hasVoice(id) ? fileOf(id).uri : undefined;
}

async function download(m: RemoteMessage): Promise<boolean> {
  const url = m.audio?.url;
  if (!url) return false;
  const target = fileOf(m.id);
  const part = new File(dir(), `${target.name}.part`);
  try {
    if (part.exists) part.delete();
    if (url.startsWith('data:')) {
      // Local tryout (API without Supabase): the address carries the bytes.
      const b64 = url.slice(url.indexOf(',') + 1);
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      part.create();
      part.write(bytes);
    } else {
      await File.downloadFileAsync(url, part);
    }
    // Only a complete download takes the real name: a half file is never played.
    part.move(target);
    return true;
  } catch {
    try {
      if (part.exists) part.delete();
    } catch {
      /* nothing to clean */
    }
    return false;
  }
}

/** What the run engine uses: download what is missing, say how many of the voice messages are on the phone. */
export const fileVoiceCache: VoiceCache = {
  async ensure(messages) {
    const voiced = messages.filter((m) => m.audio && !m.hidden);
    if (voiced.length === 0) return { have: 0, total: 0 };
    const d = dir();
    if (!d.exists) d.create({ intermediates: true, idempotent: true });
    let have = 0;
    for (const m of voiced) if (hasVoice(m.id) || (await download(m))) have += 1;
    return { have, total: voiced.length };
  },
};

let queue: Promise<void> = Promise.resolve();

/** Plays one recording after the ones already queued: never two at once (SRS: "không đọc chồng"). */
export function playVoice(id: string, durationMs = 20_000): Promise<void> {
  const uri = voiceUri(id);
  if (!uri) return Promise.resolve();
  queue = queue.then(() => playNow(uri, durationMs)).catch(() => undefined);
  return queue;
}

async function playNow(uri: string, durationMs: number): Promise<void> {
  // Plays with the screen locked and in silent mode; music from another app gets quieter meanwhile.
  await setIsAudioActiveAsync(true).catch(() => undefined);
  await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'duckOthers', allowsRecording: false, shouldRouteThroughEarpiece: false });
  const player = createAudioPlayer({ uri });
  await new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(guard);
      sub.remove();
      resolve();
    };
    const guard = setTimeout(done, durationMs + 5000);
    const sub = player.addListener('playbackStatusUpdate', (s) => {
      if (s.didJustFinish) done();
    });
    player.play();
  });
  player.remove();
  // Let the music come back to full volume.
  await setIsAudioActiveAsync(false).catch(() => undefined);
}
