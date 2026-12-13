import { describe, expect, it } from 'vitest';
import { parseOrigins, readConfig } from './config.js';

describe('config from host settings', () => {
  it('reads WEB_ORIGIN pasted with quotes, spaces or a trailing slash', () => {
    expect(parseOrigins('"https://runcheer.vercel.app"')).toEqual(['https://runcheer.vercel.app']);
    expect(parseOrigins(" https://runcheer.vercel.app/ , 'http://localhost:3000' ")).toEqual(['https://runcheer.vercel.app', 'http://localhost:3000']);
    expect(parseOrigins(undefined)).toEqual(['http://localhost:3000']);
    expect(parseOrigins('""')).toEqual(['http://localhost:3000']);
  });

  it('drops one pair of surrounding quotes from values', () => {
    const c = readConfig({ WEB_BASE_URL: '"https://runcheer.vercel.app/"', GMAIL_USER: "'a@gmail.com'" });
    expect(c.webBaseUrl).toBe('https://runcheer.vercel.app');
    expect(c.gmailUser).toBe('a@gmail.com');
  });
});
