import type { AvatarStorage } from './types.js';

export interface SupabaseStorageOptions {
  /** Project URL, e.g. https://abcd.supabase.co */
  url: string;
  /** The service_role key. It bypasses all access rules: it must stay on the server and never reach a browser. */
  serviceRoleKey: string;
  /** A private bucket (not public). */
  bucket: string;
  fetchImpl?: typeof fetch;
}

/**
 * Avatar files in a private Supabase Storage bucket, through its REST API. Only the API reads them,
 * with the service key; the browser gets bytes from `GET /me/avatar`, never a storage address.
 */
export class SupabaseAvatarStorage implements AvatarStorage {
  private readonly base: string;
  private readonly doFetch: typeof fetch;

  constructor(private readonly options: SupabaseStorageOptions) {
    this.base = `${options.url.replace(/\/+$/, '')}/storage/v1`;
    this.doFetch = options.fetchImpl ?? fetch;
  }

  async put(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    const res = await this.doFetch(this.objectUrl(key), {
      method: 'POST',
      headers: { ...this.auth(), 'Content-Type': contentType, 'x-upsert': 'true' },
      body: Buffer.from(bytes),
    });
    if (!res.ok) throw new Error(`Supabase Storage: lưu tệp thất bại (${res.status}).`);
  }

  async get(key: string): Promise<{ bytes: Uint8Array; contentType: string } | undefined> {
    const res = await this.doFetch(this.objectUrl(key), { headers: this.auth() });
    if (res.status === 404 || res.status === 400) return undefined;
    if (!res.ok) throw new Error(`Supabase Storage: đọc tệp thất bại (${res.status}).`);
    return { bytes: new Uint8Array(await res.arrayBuffer()), contentType: res.headers.get('content-type') ?? 'application/octet-stream' };
  }

  async remove(key: string): Promise<void> {
    const res = await this.doFetch(this.objectUrl(key), { method: 'DELETE', headers: this.auth() });
    if (!res.ok && res.status !== 404) throw new Error(`Supabase Storage: xoá tệp thất bại (${res.status}).`);
  }

  /** Creates the private bucket if it is missing. Safe to call again. */
  async ensureBucket(): Promise<'created' | 'exists'> {
    const res = await this.doFetch(`${this.base}/bucket`, {
      method: 'POST',
      headers: { ...this.auth(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: this.options.bucket, name: this.options.bucket, public: false }),
    });
    if (res.ok) return 'created';
    const text = await res.text();
    if (res.status === 409 || /already exists/i.test(text)) return 'exists';
    throw new Error(`Supabase Storage: tạo bucket thất bại (${res.status}).`);
  }

  private objectUrl(key: string): string {
    const path = key.split('/').map(encodeURIComponent).join('/');
    return `${this.base}/object/${encodeURIComponent(this.options.bucket)}/${path}`;
  }

  /**
   * Legacy `service_role` keys are JWTs and go in both headers. The newer `sb_secret_...` keys are not JWTs:
   * they go in `apikey` only, and the gateway adds the right authorization itself.
   */
  private auth(): Record<string, string> {
    const key = this.options.serviceRoleKey;
    return key.startsWith('eyJ') ? { Authorization: `Bearer ${key}`, apikey: key } : { apikey: key };
  }
}
