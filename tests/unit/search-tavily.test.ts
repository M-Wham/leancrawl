import { describe, it, expect, vi, afterEach } from 'vitest';
import { TavilyBackend } from '../../src/services/search/tavily.js';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

afterEach(() => {
  vi.clearAllMocks();
});

describe('TavilyBackend', () => {
  const backend = new TavilyBackend('test-tavily-key');

  it('maps results to SearchResult shape', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        results: [
          { title: 'Tav A', url: 'https://tav-a.com', content: 'Content A' },
        ],
      }),
    });

    const results = await backend.search('test', { maxResults: 5 });
    expect(results).toHaveLength(1);
    expect(results[0]).toEqual({ title: 'Tav A', url: 'https://tav-a.com', snippet: 'Content A' });
  });

  it('sends api_key and max_results in POST body', async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ results: [] }) });

    await backend.search('hello', { maxResults: 4 });

    const [, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body['api_key']).toBe('test-tavily-key');
    expect(body['max_results']).toBe(4);
  });

  it('returns empty array when results is absent', async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });

    const results = await backend.search('query', {});
    expect(results).toEqual([]);
  });

  it('throws on non-200 response', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 401 });

    await expect(backend.search('query', {})).rejects.toThrow('Tavily returned 401');
  });
});
