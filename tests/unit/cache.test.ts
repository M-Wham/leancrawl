import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ScrapeCache, searchCache } from '../../src/services/cache/index.js';
import type { ScrapeResponse, SearchResponse } from '../../src/types/index.js';

const makeResponse = (url: string): ScrapeResponse => ({
  url,
  content: 'test content',
  contentLength: 12,
  tokenEstimate: 3,
  cached: false,
});

describe('ScrapeCache', () => {
  let cache: ScrapeCache;

  beforeEach(() => {
    cache = new ScrapeCache();
  });

  it('returns null for missing key', () => {
    expect(cache.get('missing')).toBeNull();
  });

  it('stores and retrieves a value', () => {
    const resp = makeResponse('https://example.com');
    cache.set('key1', resp);
    expect(cache.get('key1')).toEqual(resp);
  });

  it('returns null after TTL expires', () => {
    vi.useFakeTimers();
    const resp = makeResponse('https://example.com');
    cache.set('key1', resp, 1000); // 1 second TTL
    vi.advanceTimersByTime(1001);
    expect(cache.get('key1')).toBeNull();
    vi.useRealTimers();
  });

  it('tracks size correctly', () => {
    cache.set('a', makeResponse('https://a.com'));
    cache.set('b', makeResponse('https://b.com'));
    expect(cache.size).toBe(2);
  });

  it('does not store entry when ttlMs is 0', () => {
    const resp = makeResponse('https://example.com');
    cache.set('key-zero', resp, 0);
    expect(cache.get('key-zero')).toBeNull();
    expect(cache.size).toBe(0);
  });

  it('keyFor includes schema in key when provided', () => {
    const k1 = ScrapeCache.keyFor('https://x.com');
    const k2 = ScrapeCache.keyFor('https://x.com', { type: 'object' });
    expect(k1).not.toBe(k2);
  });

  it('keyFor produces different keys for different contentFilters', () => {
    const k1 = ScrapeCache.keyFor('https://x.com', undefined, undefined, { includeTables: true });
    const k2 = ScrapeCache.keyFor('https://x.com', undefined, undefined, { includeTables: false });
    expect(k1).not.toBe(k2);
  });

  it('keyFor produces same key when contentFilters key order differs', () => {
    const k1 = ScrapeCache.keyFor('https://x.com', undefined, undefined, { includeTables: true, includeCodeBlocks: false });
    const k2 = ScrapeCache.keyFor('https://x.com', undefined, undefined, { includeCodeBlocks: false, includeTables: true });
    expect(k1).toBe(k2);
  });

  it('keyFor produces different keys for different maxContentLength', () => {
    const k1 = ScrapeCache.keyFor('https://x.com', undefined, undefined, undefined, 1000);
    const k2 = ScrapeCache.keyFor('https://x.com', undefined, undefined, undefined, 500);
    expect(k1).not.toBe(k2);
  });

  it('keyFor produces same key when contentFilters and maxContentLength are absent', () => {
    const k1 = ScrapeCache.keyFor('https://x.com');
    const k2 = ScrapeCache.keyFor('https://x.com', undefined, undefined, undefined, undefined);
    expect(k1).toBe(k2);
  });
});

describe('searchCache', () => {
  beforeEach(() => {
    searchCache.clear();
  });

  it('stores and retrieves a SearchResponse without casts', () => {
    const response: SearchResponse = {
      query: 'test',
      results: [{ title: 'T', url: 'https://x.com', snippet: 'S' }],
      tokenEstimate: 10,
      cached: false,
    };
    searchCache.set('key', response, 5000);
    const retrieved = searchCache.get('key');
    expect(retrieved).toEqual(response);
    expect(retrieved?.query).toBe('test');
  });
});
