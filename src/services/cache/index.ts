import type { ScrapeResponse, SearchResponse, ContentFormat, ContentFilters } from '../../types/index.js';
import { MemoryCache } from './memory.js';

export type { CacheBackend } from './backend.js';

// Recursively sort object keys so cache keys are stable regardless of insertion order.
// JSON.stringify(obj, arrayReplacer) is NOT suitable here — an array replacer acts as
// a key whitelist applied at every level, which causes nested keys to be dropped.
function stableJSON(val: unknown): string {
  if (typeof val !== 'object' || val === null || Array.isArray(val)) {
    return JSON.stringify(val);
  }
  const keys = Object.keys(val as Record<string, unknown>).sort();
  const pairs = keys.map(k => `${JSON.stringify(k)}:${stableJSON((val as Record<string, unknown>)[k])}`);
  return `{${pairs.join(',')}}`;
}

function keyFor(
  url: string,
  schema?: Record<string, unknown>,
  format?: ContentFormat,
  contentFilters?: ContentFilters,
  maxContentLength?: number,
): string {
  const parts = [url];
  if (schema) parts.push(stableJSON(schema));
  if (format && format !== 'markdown') parts.push(format);
  if (contentFilters && Object.keys(contentFilters).length > 0) {
    parts.push(stableJSON(contentFilters));
  }
  if (maxContentLength !== undefined) parts.push(`max=${maxContentLength}`);
  return parts.join('::');
}

export class ScrapeCache {
  private backend = new MemoryCache<ScrapeResponse>();

  static keyFor = keyFor;

  get(key: string): ScrapeResponse | null {
    return this.backend.get(key);
  }

  set(key: string, value: ScrapeResponse, ttlMs?: number): void {
    this.backend.set(key, value, ttlMs);
  }

  clear(): void {
    this.backend.clear();
  }

  get size(): number {
    return this.backend.size;
  }
}

export const cache = new ScrapeCache();
export const searchCache = new MemoryCache<SearchResponse>();
