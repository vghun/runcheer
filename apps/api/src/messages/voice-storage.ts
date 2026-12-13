import { SupabaseAvatarStorage, type SupabaseStorageOptions } from '../accounts/supabase-storage.js';

/**
 * Spectators' voice recordings (FR-064). A private bucket: the phone and the browsers only ever get a signed
 * address that expires (CLAUDE.md: voice files only through signed URLs).
 * Keys: `<runnerId>/race-<raceId>/<messageId>.wav` or `<runnerId>/session-<sessionId>/<messageId>.wav`, so a race,
 * a run or an account can be cleared by prefix even after the database rows are gone (cascade).
 */
export interface VoiceStorage {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  remove(key: string): Promise<void>;
  /** Every file under `prefix` (a folder, ending in "/"). */
  removePrefix(prefix: string): Promise<void>;
  /** Signed addresses, valid `expiresInSec` seconds. Keys that fail are left out. */
  signedUrls(keys: readonly string[], expiresInSec: number): Promise<Map<string, string>>;
}

/** Local tryout and tests: files in memory; the "signed" address is a data: URL with the bytes. */
export class InMemoryVoiceStorage implements VoiceStorage {
  readonly files = new Map<string, { bytes: Uint8Array; contentType: string }>();
  async put(key: string, bytes: Uint8Array, contentType: string) {
    this.files.set(key, { bytes, contentType });
  }
  async remove(key: string) {
    this.files.delete(key);
  }
  async removePrefix(prefix: string) {
    for (const k of [...this.files.keys()]) if (k.startsWith(prefix)) this.files.delete(k);
  }
  async signedUrls(keys: readonly string[]) {
    const out = new Map<string, string>();
    for (const k of keys) {
      const f = this.files.get(k);
      if (f) out.set(k, `data:${f.contentType};base64,${Buffer.from(f.bytes).toString('base64')}`);
    }
    return out;
  }
}

/** The same Supabase Storage REST API as avatars, plus signed URLs and folder clean-up. */
export class SupabaseVoiceStorage extends SupabaseAvatarStorage implements VoiceStorage {
  private readonly root: string;
  private readonly bucketName: string;
  private readonly key: string;
  private readonly fetcher: typeof fetch;

  constructor(options: SupabaseStorageOptions) {
    super(options);
    this.root = `${options.url.replace(/\/+$/, '')}/storage/v1`;
    this.bucketName = options.bucket;
    this.key = options.serviceRoleKey;
    this.fetcher = options.fetchImpl ?? fetch;
  }

  async signedUrls(keys: readonly string[], expiresInSec: number): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (keys.length === 0) return out;
    const res = await this.fetcher(`${this.root}/object/sign/${encodeURIComponent(this.bucketName)}`, {
      method: 'POST',
      headers: { ...this.headers(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: expiresInSec, paths: keys }),
    });
    if (!res.ok) throw new Error(`Supabase Storage: tạo địa chỉ ký thất bại (${res.status}).`);
    const rows = (await res.json()) as Array<{ path?: string; signedURL?: string | null; error?: string | null }>;
    for (const r of rows) if (r.path && r.signedURL) out.set(r.path, `${this.root}${r.signedURL.startsWith('/') ? '' : '/'}${r.signedURL}`);
    return out;
  }

  async removePrefix(prefix: string): Promise<void> {
    const files = await this.listFiles(prefix.replace(/\/+$/, ''));
    for (let i = 0; i < files.length; i += 100) {
      const res = await this.fetcher(`${this.root}/object/${encodeURIComponent(this.bucketName)}`, {
        method: 'DELETE',
        headers: { ...this.headers(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: files.slice(i, i + 100) }),
      });
      if (!res.ok && res.status !== 404) throw new Error(`Supabase Storage: xoá tệp thất bại (${res.status}).`);
    }
  }

  /** All file paths under a folder, going into sub-folders (Storage lists one level at a time). */
  private async listFiles(folder: string): Promise<string[]> {
    const out: string[] = [];
    for (let offset = 0; ; offset += 1000) {
      const res = await this.fetcher(`${this.root}/object/list/${encodeURIComponent(this.bucketName)}`, {
        method: 'POST',
        headers: { ...this.headers(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefix: folder, limit: 1000, offset }),
      });
      if (!res.ok) throw new Error(`Supabase Storage: liệt kê tệp thất bại (${res.status}).`);
      const items = (await res.json()) as Array<{ name: string; id: string | null }>;
      for (const it of items) {
        const path = `${folder}/${it.name}`;
        if (it.id === null) out.push(...(await this.listFiles(path)));
        else out.push(path);
      }
      if (items.length < 1000) return out;
    }
  }

  private headers(): Record<string, string> {
    return this.key.startsWith('eyJ') ? { Authorization: `Bearer ${this.key}`, apikey: this.key } : { apikey: this.key };
  }
}

/**
 * A WAV the browser recorded (FR-064, decided 13/12/2026: no server-side conversion): PCM 16-bit mono, which
 * iPhone and Android play as is. Returns its length, or why it is refused.
 */
export function readWav(bytes: Uint8Array): { ok: true; durationMs: number } | { ok: false; message: string } {
  const bad = { ok: false, message: 'File ghi âm không hợp lệ. Hãy ghi lại.' } as const;
  if (bytes.length < 44) return bad;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return bad;
  let at = 12;
  let fmt: { channels: number; rate: number; bits: number; format: number } | undefined;
  let dataBytes: number | undefined;
  while (at + 8 <= bytes.length) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    if (id === 'fmt ' && at + 24 <= bytes.length) {
      fmt = { format: view.getUint16(at + 8, true), channels: view.getUint16(at + 10, true), rate: view.getUint32(at + 12, true), bits: view.getUint16(at + 22, true) };
    } else if (id === 'data') {
      dataBytes = Math.min(size, bytes.length - at - 8);
      break;
    }
    at += 8 + size + (size % 2);
  }
  if (!fmt || dataBytes === undefined || fmt.format !== 1 || fmt.bits !== 16 || fmt.channels !== 1 || fmt.rate < 8000 || fmt.rate > 48_000) return bad;
  return { ok: true, durationMs: Math.round((dataBytes / 2 / fmt.rate) * 1000) };
}
