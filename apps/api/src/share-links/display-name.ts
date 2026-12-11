export const DISPLAY_NAME_MAX_LENGTH = 40;

export type DisplayNameResult = { ok: true; name: string } | { ok: false; message: string };

/**
 * FR-051: a spectator has no account and only types a display name (kept in their browser),
 * so the Runner can tell who sent a message. Trims, collapses spaces, drops control characters.
 */
export function normalizeDisplayName(raw: string, maxLength = DISPLAY_NAME_MAX_LENGTH): DisplayNameResult {
  const name = raw
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (name.length === 0) return { ok: false, message: 'Hãy nhập tên hiển thị.' };
  if ([...name].length > maxLength) return { ok: false, message: `Tên hiển thị tối đa ${maxLength} ký tự.` };
  return { ok: true, name };
}
