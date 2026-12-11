import { createHash, randomBytes } from 'node:crypto';

/** 256 random bits as URL-safe text (43 characters). Impossible to guess. */
export function generateToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Only this is stored, so a leaked database does not leak working links. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** The link a Runner sends to spectators. `baseUrl` is the public address of the web app. */
export function buildShareUrl(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/s/${token}`;
}

/** Pull the token back out of a link (or return the text unchanged when it is already a token). */
export function tokenFromShareUrl(urlOrToken: string): string {
  const match = /\/s\/([A-Za-z0-9_-]+)\/?(?:[?#].*)?$/.exec(urlOrToken.trim());
  return match ? match[1]! : urlOrToken.trim();
}
