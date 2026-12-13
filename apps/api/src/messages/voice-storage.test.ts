import { describe, expect, it } from 'vitest';
import { SupabaseVoiceStorage } from './voice-storage.js';

/** A fake Storage REST API: one folder with a file and a sub-folder. */
function fakeFetch(calls: Array<{ url: string; method: string; body: unknown }>): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method: init?.method ?? 'GET', body });
    const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.endsWith('/object/sign/voices')) return json(body.paths.map((p: string) => ({ path: p, signedURL: `/object/sign/voices/${p}?token=t`, error: null })));
    if (url.endsWith('/object/list/voices')) {
      if (body.prefix === 'r1') return json([{ name: 'race-a', id: null }, { name: 'x.wav', id: '1' }]);
      if (body.prefix === 'r1/race-a') return json([{ name: 'm.wav', id: '2' }]);
      return json([]);
    }
    return json({});
  }) as typeof fetch;
}

describe('Supabase voice storage (REST, faked)', () => {
  it('signs many files at once and returns full addresses', async () => {
    const calls: Array<{ url: string; method: string; body: unknown }> = [];
    const s = new SupabaseVoiceStorage({ url: 'https://p.supabase.co/', serviceRoleKey: 'sb_secret_x', bucket: 'voices', fetchImpl: fakeFetch(calls) });
    const urls = await s.signedUrls(['r1/race-a/m.wav'], 3600);
    expect(urls.get('r1/race-a/m.wav')).toBe('https://p.supabase.co/storage/v1/object/sign/voices/r1/race-a/m.wav?token=t');
    expect(calls[0]?.body).toEqual({ expiresIn: 3600, paths: ['r1/race-a/m.wav'] });
  });

  it('removes a folder with its sub-folders', async () => {
    const calls: Array<{ url: string; method: string; body: unknown }> = [];
    const s = new SupabaseVoiceStorage({ url: 'https://p.supabase.co', serviceRoleKey: 'sb_secret_x', bucket: 'voices', fetchImpl: fakeFetch(calls) });
    await s.removePrefix('r1/');
    const del = calls.find((c) => c.method === 'DELETE');
    expect(del?.body).toEqual({ prefixes: ['r1/race-a/m.wav', 'r1/x.wav'] });
  });
});
