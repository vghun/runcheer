import { describe, expect, it } from 'vitest';
import { base64ToBytes } from './base64';

describe('base64ToBytes', () => {
  it('decodes with and without padding, ignoring line breaks', () => {
    expect([...base64ToBytes('iVBORw0KGgo=')]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect([...base64ToBytes('/9j/')]).toEqual([0xff, 0xd8, 0xff]);
    expect([...base64ToBytes('aGk=')]).toEqual([0x68, 0x69]);
    expect([...base64ToBytes('aG\nk')]).toEqual([0x68, 0x69]);
    expect(base64ToBytes('')).toHaveLength(0);
  });
});
