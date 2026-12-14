'use client';

import { useEffect, useState } from 'react';
import { api } from './api';
import { useRunner } from './runner-shell';

/**
 * A private photo (avatar or cover) fetched with the sign-in token and shown from memory: `/me/avatar`, or
 * `/people/:id/avatar` for someone the Runner follows. Undefined while there is none or it is loading.
 */
export function usePrivateImage(path: string, has: boolean, version: unknown = 0): string | undefined {
  const { token } = useRunner();
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let made: string | undefined;
    let stopped = false;
    setUrl(undefined);
    if (has) {
      api<Blob>(path, { token, blob: true })
        .then((blob) => {
          if (stopped) return;
          made = URL.createObjectURL(blob);
          setUrl(made);
        })
        .catch(() => undefined);
    }
    return () => {
      stopped = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [path, has, token, version]);
  return url;
}

/** An avatar from `path`, or the first letter of the real display name (nothing invented). */
export function PersonAvatar({ path, has, name, size = 30, version = 0 }: { path: string; has: boolean; name: string; size?: number; version?: unknown }) {
  const url = usePrivateImage(path, has, version);
  const style = { width: size, height: size, fontSize: size * 0.42 };
  if (!url) return <span className="rn-avatar" style={style} aria-hidden>{[...name][0]?.toUpperCase() ?? '?'}</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="rn-avatar" style={style} src={url} alt={`Ảnh đại diện của ${name}`} />;
}

/** The Runner's own avatar. */
export function Avatar({ size = 30, version = 0 }: { size?: number; version?: number }) {
  const { profile } = useRunner();
  return <PersonAvatar path="/me/avatar" has={profile.hasAvatar} name={profile.displayName} size={size} version={`${version}:${String(profile.hasAvatar)}`} />;
}
