'use client';

import { type ReactNode } from 'react';
import { PHOTOS } from '../photos';
import { usePrivateImage } from './avatar';
import { useRunner } from './runner-shell';

/** The default cover when the Runner has not chosen one (Unsplash License, credited on the photo). */
export const DEFAULT_COVER = PHOTOS.roadSilhouettes;

/** Longest side of an uploaded cover, and its JPEG quality: enough for a wide screen, a few hundred KB. Proposed. */
export const COVER_MAX_SIDE = 1600;
export const COVER_QUALITY = 0.82;

/**
 * Cover photo with whatever is laid over it: the Runner's own (`/me/cover`) or, with `person`, the cover of someone
 * the Runner follows. The default photo carries its credit; an own photo none. While a photo loads, the dark
 * background shows (no flash of the default photo).
 */
export function Cover({ children, className = '', person }: { children?: ReactNode; className?: string; person?: { id: string; hasCover: boolean; coverUpdatedAt?: number } }) {
  const { profile } = useRunner();
  const has = person ? person.hasCover : Boolean(profile.hasCover);
  const path = person ? `/people/${encodeURIComponent(person.id)}/cover` : '/me/cover';
  const own = usePrivateImage(path, has, person ? person.coverUpdatedAt : profile.coverUpdatedAt);
  const showDefault = !has;
  return (
    <div className={`cv ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {own ? <img className="cv-img" src={own} alt="Ảnh bìa" /> : null}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {showDefault ? <img className="cv-img" src={DEFAULT_COVER.src} width={DEFAULT_COVER.width} height={DEFAULT_COVER.height} alt={DEFAULT_COVER.alt} /> : null}
      <div className="cv-shade" aria-hidden />
      {children}
      {showDefault ? (
        <a className="ph-credit cv-credit" href={DEFAULT_COVER.page} target="_blank" rel="noopener noreferrer">
          Ảnh: {DEFAULT_COVER.by} / Unsplash
        </a>
      ) : null}
    </div>
  );
}

/**
 * Shrinks a photo on the device before upload: longest side ≤ 1600 px, JPEG. The orientation the camera wrote
 * is applied, so an iPhone portrait photo is not turned sideways.
 */
export async function shrinkForCover(file: File): Promise<Uint8Array> {
  let source: ImageBitmap | HTMLImageElement;
  try {
    source = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    source = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Không đọc được ảnh này.'));
      img.src = URL.createObjectURL(file);
    });
  }
  const w = source.width;
  const h = source.height;
  if (!w || !h) throw new Error('Không đọc được ảnh này.');
  const scale = Math.min(1, COVER_MAX_SIDE / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Trình duyệt không xử lý được ảnh.');
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  if ('close' in source) source.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', COVER_QUALITY));
  if (!blob) throw new Error('Không xử lý được ảnh này.');
  return new Uint8Array(await blob.arrayBuffer());
}
