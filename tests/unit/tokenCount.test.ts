import { describe, it, expect } from 'vitest';
import { estimateTokens } from '../../src/utils/tokenCount.js';

describe('estimateTokens', () => {
  it('returns 0 for empty string', () => {
    expect(estimateTokens('')).toBe(0);
  });

  it('estimates ~1 token per 4 chars', () => {
    expect(estimateTokens('1234')).toBe(1);
    expect(estimateTokens('12345678')).toBe(2);
  });

  it('rounds up', () => {
    expect(estimateTokens('123')).toBe(1);
  });
});
