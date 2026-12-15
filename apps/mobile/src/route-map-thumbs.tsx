import { Directory, File, Paths } from 'expo-file-system';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import { WEB_URL } from './route-3d-view';

/**
 * Map pictures for the run cards (owner's decision 16/12/2026): no live map per card. One hidden WebView opens the
 * page /embed/route-thumb (MapLibre + OpenFreeMap) only while there are pictures to make, draws them one after
 * another and hands each back as a PNG, kept in the app's cache folder. The first time needs a network; until a
 * picture exists (or offline) the card shows its plain line.
 */

interface Job {
  name: string;
  points: Array<[number, number]>;
  width: number;
  height: number;
}

const dir = () => new Directory(Paths.cache, 'route-thumbs');
const fileOf = (name: string) => new File(dir(), name);

const queue: Job[] = [];
/** Pictures that could not be made in this run of the app: tried again next time it opens. */
const failed = new Set<string>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

/** The saved picture, if there is one. */
export function thumbUri(name: string): string | undefined {
  try {
    const f = fileOf(name);
    return f.exists ? f.uri : undefined;
  } catch {
    return undefined;
  }
}

/** Asks for a picture (once per run of the app); listeners hear when it is saved. */
function request(job: Job): void {
  if (failed.has(job.name) || queue.some((j) => j.name === job.name) || thumbUri(job.name)) return;
  queue.push(job);
  notify();
}

/** The picture of a card's map: its file address once saved, undefined until then. */
export function useMapThumb(job: Job | undefined): string | undefined {
  const [uri, setUri] = useState(() => (job ? thumbUri(job.name) : undefined));
  const name = job?.name;
  useEffect(() => {
    if (!job) return;
    const check = () => {
      const u = thumbUri(job.name);
      if (u) setUri(u);
      return !!u;
    };
    if (check()) return;
    listeners.add(check);
    request(job);
    return () => {
      listeners.delete(check);
    };
    // The job is the same while its name is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);
  return uri;
}

function save(name: string, base64: string): boolean {
  try {
    const d = dir();
    if (!d.exists) d.create({ intermediates: true });
    const f = fileOf(name);
    if (f.exists) f.delete();
    f.create();
    f.write(base64, { encoding: 'base64' });
    return true;
  } catch {
    return false;
  }
}

/** Mounted once at the app's root: the hidden map page, open only while pictures are waiting. */
export function MapThumbMaker() {
  const web = useRef<ComponentRef<typeof WebView>>(null);
  const [busy, setBusy] = useState(queue.length > 0);
  const ready = useRef(false);
  const current = useRef<Job | undefined>(undefined);

  const next = () => {
    if (!ready.current) return;
    const job = queue[0];
    current.current = job;
    if (!job) {
      ready.current = false;
      setBusy(false);
      return;
    }
    web.current?.postMessage(JSON.stringify({ thumb: { id: job.name, points: job.points, width: job.width, height: job.height } }));
  };

  useEffect(() => {
    const wake = () => {
      if (queue.length) setBusy(true);
      if (ready.current && !current.current) next();
      return false;
    };
    listeners.add(wake);
    return () => {
      listeners.delete(wake);
    };
  }, []);

  /** The page could not be opened (offline): give up on what waits, until the app opens again. */
  const giveUp = () => {
    while (queue.length) failed.add(queue.shift()!.name);
    ready.current = false;
    current.current = undefined;
    setBusy(false);
  };

  if (!busy) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: -2000, top: 0, width: 400, height: 220, opacity: 0 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <WebView
        ref={web}
        source={{ uri: `${WEB_URL}/embed/route-thumb` }}
        style={{ width: 400, height: 220 }}
        onMessage={(e) => {
          try {
            const msg = JSON.parse(e.nativeEvent.data) as { type?: string; id?: string; base64?: string };
            if (msg.type === 'ready') {
              ready.current = true;
              if (!current.current) next();
              return;
            }
            if ((msg.type === 'thumb' || msg.type === 'thumb-error') && msg.id) {
              const i = queue.findIndex((j) => j.name === msg.id);
              if (i >= 0) queue.splice(i, 1);
              if (!(msg.type === 'thumb' && msg.base64 && save(msg.id, msg.base64))) failed.add(msg.id);
              current.current = undefined;
              notify();
              next();
            }
          } catch {
            /* not ours */
          }
        }}
        onError={giveUp}
        onHttpError={giveUp}
      />
    </View>
  );
}
