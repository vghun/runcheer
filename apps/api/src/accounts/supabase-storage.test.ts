import { describe, expect, it } from 'vitest';
import { readConfig } from '../config.js';
import { SupabaseAvatarStorage } from './supabase-storage.js';

type Call = { url: string; init: RequestInit };

function stub(responses: Array<Response | Error>) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error('unexpected call');
    if (next instanceof Error) throw next;
    return next;
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const make = (responses: Array<Response | Error>, key = 'eyJSERVICE') => {
  const s = stub(responses);
  return { ...s, storage: new SupabaseAvatarStorage({ url: 'https://abc.supabase.co/', serviceRoleKey: key, bucket: 'avatars', fetchImpl: s.fetchImpl }) };
};

describe('Supabase Storage adapter (private bucket, service key)', () => {
  it('uploads with the key in headers, never in the address', async () => {
    const { storage, calls } = make([new Response('{}', { status: 200 })]);
    await storage.put('avatars/u1/tok', new Uint8Array([1, 2]), 'image/png');
    expect(calls[0]?.url).toBe('https://abc.supabase.co/storage/v1/object/avatars/avatars/u1/tok');
    expect(calls[0]?.url).not.toContain('eyJSERVICE');
    expect(calls[0]?.init.method).toBe('POST');
    expect(calls[0]?.init.headers).toMatchObject({ Authorization: 'Bearer eyJSERVICE', 'Content-Type': 'image/png', 'x-upsert': 'true' });
  });

  it('a new-style sb_secret_ key goes in apikey only, never as a Bearer token', async () => {
    const { storage, calls } = make([new Response('{}', { status: 200 })], 'sb_secret_abc');
    await storage.remove('k');
    expect(calls[0]?.init.headers).toEqual({ apikey: 'sb_secret_abc' });
  });

  it('downloads bytes and type; a missing file is undefined', async () => {
    const { storage } = make([new Response(new Uint8Array([9, 8]), { status: 200, headers: { 'content-type': 'image/webp' } }), new Response('{}', { status: 404 })]);
    const got = await storage.get('k');
    expect(got?.contentType).toBe('image/webp');
    expect([...(got?.bytes ?? [])]).toEqual([9, 8]);
    expect(await storage.get('k')).toBeUndefined();
  });

  it('removes a file; removing a missing one is fine; a server error is reported', async () => {
    const { storage } = make([new Response('{}', { status: 200 }), new Response('{}', { status: 404 }), new Response('{}', { status: 500 })]);
    await storage.remove('a');
    await storage.remove('b');
    await expect(storage.remove('c')).rejects.toThrow('500');
  });

  it('a failed upload throws, so the account is not left pointing at a missing file', async () => {
    const { storage } = make([new Response('{}', { status: 403 })]);
    await expect(storage.put('k', new Uint8Array([1]), 'image/png')).rejects.toThrow('403');
  });

  it('creates the bucket private, and treats "already exists" as fine', async () => {
    const { storage, calls } = make([new Response('{}', { status: 200 }), new Response('{"error":"Duplicate","message":"The resource already exists"}', { status: 409 })]);
    expect(await storage.ensureBucket()).toBe('created');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ id: 'avatars', name: 'avatars', public: false });
    expect(await storage.ensureBucket()).toBe('exists');
  });
});

describe('config', () => {
  it('reads the environment and ignores blanks', () => {
    const c = readConfig({ DATABASE_URL: ' postgresql://x ', SUPABASE_URL: '', GMAIL_USER: ' me@gmail.com ', GMAIL_APP_PASSWORD: 'abcd efgh ijkl mnop', OTP_SECRET: '', WEB_BASE_URL: '' });
    expect(c).toMatchObject({ databaseUrl: 'postgresql://x', gmailUser: 'me@gmail.com', gmailAppPassword: 'abcdefghijklmnop', webBaseUrl: 'http://localhost:3000', avatarBucket: 'avatars' });
    expect(c.otpSecret).toBeUndefined();
    expect(c.supabaseUrl).toBeUndefined();
  });
});
