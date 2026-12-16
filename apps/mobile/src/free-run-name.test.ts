import { describe, expect, it } from 'vitest';
import { freeRunName } from './free-run-name';

describe('free run name', () => {
  it('names the run by the hour in Vietnam', () => {
    // 23:30 UTC is 06:30 the next morning in Vietnam.
    expect(freeRunName(Date.UTC(2026, 11, 15, 23, 30))).toBe('Chạy buổi sáng');
    expect(freeRunName(Date.UTC(2026, 11, 16, 5, 0))).toBe('Chạy buổi trưa');
    expect(freeRunName(Date.UTC(2026, 11, 16, 9, 0))).toBe('Chạy buổi chiều');
    expect(freeRunName(Date.UTC(2026, 11, 16, 13, 0))).toBe('Chạy buổi tối');
    expect(freeRunName(Date.UTC(2026, 11, 16, 20, 0))).toBe('Chạy buổi tối');
  });
});
