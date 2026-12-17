import type { WishFont } from '@runcheer/geo-core';
import { Dancing_Script, Great_Vibes, Patrick_Hand } from 'next/font/google';

// Handwriting fonts for a typed wish (17/12/2026), all with Vietnamese marks. Loaded only by the cheer page's
// signing box and the award page.
const dancing = Dancing_Script({ subsets: ['latin', 'vietnamese'], weight: ['500'], display: 'swap' });
const vibes = Great_Vibes({ subsets: ['latin', 'vietnamese'], weight: ['400'], display: 'swap' });
const hand = Patrick_Hand({ subsets: ['latin', 'vietnamese'], weight: ['400'], display: 'swap' });

/** CSS font-family of each wish font. */
export const WISH_FAMILIES: Record<WishFont, string> = {
  DANCING: dancing.style.fontFamily,
  VIBES: vibes.style.fontFamily,
  HAND: hand.style.fontFamily,
};

/** Canvas font weight of each (the one weight loaded). */
export const WISH_WEIGHTS: Record<WishFont, number> = { DANCING: 500, VIBES: 400, HAND: 400 };

/** Makes sure the fonts are ready before a canvas draws with them (a canvas does not wait). */
export async function loadWishFonts(): Promise<void> {
  const sample = 'Cố lên ạ ế ở Nguyễn';
  await Promise.all(
    (Object.keys(WISH_FAMILIES) as WishFont[]).map((id) => document.fonts.load(`${WISH_WEIGHTS[id]} 40px ${WISH_FAMILIES[id]}`, sample).catch(() => [])),
  );
}
