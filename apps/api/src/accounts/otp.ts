import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { OtpPurpose, OtpRecord } from './types.js';

/** A code of `digits` digits, uniformly random (leading zeros kept). */
export function generateCode(digits: number): string {
  return String(randomInt(0, 10 ** digits)).padStart(digits, '0');
}

/** HMAC with a server secret: a leaked table does not give the codes, even though 6 digits are few. */
export function hashCode(secret: string, email: string, purpose: OtpPurpose, code: string): string {
  return createHmac('sha256', secret).update(`${purpose}\n${email}\n${code}`).digest('hex');
}

export function hashIp(secret: string, ip: string): string {
  return createHmac('sha256', secret).update(`ip\n${ip}`).digest('hex');
}

export type CodeCheck = 'OK' | 'WRONG' | 'EXPIRED' | 'USED' | 'TOO_MANY';

/**
 * Pure check of one entered code against the newest stored one. The caller saves `record` afterwards:
 * a wrong code adds a try (and burns the code at the limit), a right one marks it used.
 */
export function checkCode(
  record: OtpRecord | undefined,
  entered: string,
  enteredHash: string,
  now: number,
  maxAttempts: number,
): { result: CodeCheck; record?: OtpRecord } {
  if (!record) return { result: 'USED' };
  if (record.usedAt !== undefined) return { result: record.attempts >= maxAttempts ? 'TOO_MANY' : 'USED' };
  if (record.expiresAt <= now) return { result: 'EXPIRED' };
  if (record.attempts >= maxAttempts) return { result: 'TOO_MANY' };
  const a = Buffer.from(record.codeHash, 'hex');
  const b = Buffer.from(enteredHash, 'hex');
  const right = /^\d+$/.test(entered) && a.length === b.length && timingSafeEqual(a, b);
  if (right) return { result: 'OK', record: { ...record, usedAt: now } };
  const attempts = record.attempts + 1;
  const updated: OtpRecord = { ...record, attempts };
  if (attempts >= maxAttempts) updated.usedAt = now;
  return { result: 'WRONG', record: updated };
}
