import { describe, expect, it } from 'vitest';
import { base64ToBytes, bytesToBase64 } from './base64';

describe('base64ToBytes', () => {
  it('decodes with and without padding, ignoring line breaks', () => {
    expect([...base64ToBytes('iVBORw0KGgo=')]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect([...base64ToBytes('/9j/')]).toEqual([0xff, 0xd8, 0xff]);
    expect([...base64ToBytes('aGk=')]).toEqual([0x68, 0x69]);
    expect([...base64ToBytes('aG\nk')]).toEqual([0x68, 0x69]);
    expect(base64ToBytes('')).toHaveLength(0);
  });
});

describe('bytesToBase64', () => {
  it('encodes with padding and round-trips', () => {
    expect(bytesToBase64(new Uint8Array([0x68, 0x69]))).toBe('aGk=');
    expect(bytesToBase64(new Uint8Array([0xff, 0xd8, 0xff]))).toBe('/9j/');
    expect(bytesToBase64(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('iVBORw0KGgo=');
    expect(bytesToBase64(new Uint8Array([]))).toBe('');
    const bytes = new Uint8Array(1000).map((_, i) => (i * 37) % 256);
    expect([...base64ToBytes(bytesToBase64(bytes))]).toEqual([...bytes]);
  });
});
