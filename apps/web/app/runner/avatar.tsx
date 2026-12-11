'use client';

import { useEffect, useState } from 'react';
import { api } from './api';
import { useRunner } from './runner-shell';

/** The Runner's own avatar. The file is private, so it is fetched with the sign-in token and shown from memory. */
export function Avatar({ size = 30, version = 0 }: { size?: number; version?: number }) {
  const { profile, token } = useRunner();
  const [url, setUrl] = useState<string>();

  useEffect(() => {
    let revoked: string | undefined;
    let stopped = false;
    setUrl(undefined);
    if (profile.hasAvatar) {
      api<Blob>('/me/avatar', { token, blob: true })
        .then((blob) => {
          if (stopped) return;
          revoked = URL.createObjectURL(blob);
          setUrl(revoked);
        })
        .catch(() => undefined);
    }
    return () => {
      stopped = true;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [profile, token, version]);

  const style = { width: size, height: size, fontSize: size * 0.42 };
  // Without a photo the first letter of the real display name is shown, nothing invented.
  if (!url) return <span className="rn-avatar" style={style} aria-hidden>{[...profile.displayName][0]?.toUpperCase() ?? '?'}</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="rn-avatar" style={style} src={url} alt="Ảnh đại diện" />;
}
