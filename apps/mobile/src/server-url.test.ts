import { describe, expect, it } from 'vitest';
import { currentServerUrl } from './server-url';

const NEW = 'https://runcheer-api.vercel.app';

describe('currentServerUrl', () => {
  it('moves a phone saved on the old Render host to the current API', () => {
    expect(currentServerUrl('https://runcheer-api.onrender.com', NEW)).toBe(NEW);
    expect(currentServerUrl('https://runcheer-api.onrender.com/', NEW)).toBe(NEW);
  });
  it('keeps any other saved server (a computer on the Wi-Fi)', () => {
    expect(currentServerUrl('http://192.168.1.20:3001', NEW)).toBe('http://192.168.1.20:3001');
  });
  it('uses the current API when nothing is saved', () => {
    expect(currentServerUrl(null, NEW)).toBe(NEW);
    expect(currentServerUrl('', NEW)).toBe(NEW);
  });
});
