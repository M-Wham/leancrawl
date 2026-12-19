export interface CacheBackend<T> {
  get(key: string): T | null;
  set(key: string, value: T, ttlMs?: number): void;
  clear(): void;
  readonly size: number;
}
