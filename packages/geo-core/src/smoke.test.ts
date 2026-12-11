import { describe, expect, it } from 'vitest';
import type { DataSource } from './index';

describe('geo-core scaffold', () => {
  it('runs vitest and resolves @runcheer/shared-types', () => {
    const source: DataSource = 'ROUTE';
    expect(source).toBe('ROUTE');
  });
});
