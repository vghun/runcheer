import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useState, type ReactNode } from 'react';
import { Image, View, type StyleProp, type ViewStyle } from 'react-native';
import { base64ToBytes } from './base64';
import { PhotoCredit, PhotoShade, PHOTOS } from './photos';

/** The default cover when the Runner has not chosen one (Unsplash License, credited on the photo). Same as the web. */
export const DEFAULT_COVER = PHOTOS.roadSilhouettes;

/** Longest side and JPEG quality of an uploaded cover (proposed, same as the web): a few hundred KB. */
export const COVER_MAX_SIDE = 1600;
export const COVER_QUALITY = 0.8;

/** Shrinks the picked photo on the phone before upload: longest side ≤ 1600 px, JPEG. */
export async function shrinkCover(uri: string, width: number, height: number): Promise<Uint8Array> {
  const ctx = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > COVER_MAX_SIDE) ctx.resize(width >= height ? { width: COVER_MAX_SIDE } : { height: COVER_MAX_SIDE });
  const ref = await ctx.renderAsync();
  const out = await ref.saveAsync({ format: SaveFormat.JPEG, compress: COVER_QUALITY, base64: true });
  if (!out.base64) throw new Error('Không xử lý được ảnh này.');
  return base64ToBytes(out.base64);
}

/**
 * Full-bleed cover at the top of a screen: the Runner's own photo (private, loaded with the sign-in header) or the
 * default one with its credit. The bottom darkens so white text reads on any photo, or, with `fadeToPage`, melts into
 * the paper page so ink text sits on it (home screen, redesign 15/12/2026).
 */
export function CoverPhoto({
  source,
  height,
  rounded = 0,
  pending = false,
  fadeToPage = false,
  creditStyle,
  children,
}: {
  /** Fade the bottom into the page colour instead of darkening it. */
  fadeToPage?: boolean;
  /** Where the photo credit sits (default: bottom right). */
  creditStyle?: StyleProp<ViewStyle>;
  /** Still asking whether there is an own cover: show neither photo yet (no flash of the default one). */
  pending?: boolean;
  /** The own cover; undefined: the default photo. */
  source?: { uri: string; headers: Record<string, string> } | undefined;
  height: number;
  rounded?: number;
  children?: ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  const own = source && !failed;
  return (
    <View style={{ height, overflow: 'hidden', backgroundColor: '#111', borderBottomLeftRadius: rounded, borderBottomRightRadius: rounded }}>
      {pending ? null : <Image
        key={own ? source.uri : 'default'}
        source={own ? source : DEFAULT_COVER.source}
        style={{ width: '100%', height: '100%' }}
        resizeMode="cover"
        accessibilityIgnoresInvertColors
        onError={() => setFailed(true)}
      />}
      {fadeToPage ? (
        <PhotoShade height={height} top={0.3} fadeFrom={0.38} bands={48} ease={0.6} />
      ) : (
        <PhotoShade height={height} top={0.4} fadeFrom={0.4} to="#000" maxFade={0.72} />
      )}
      {children}
      {!own && !pending ? <PhotoCredit photo={DEFAULT_COVER} style={creditStyle ?? { right: 12, bottom: 10 }} /> : null}
    </View>
  );
}
