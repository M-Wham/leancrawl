import { describe, it, expect, vi, afterEach } from 'vitest';
import { BraveBackend } from '../../src/services/search/brave.js';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

afterEach(() => {
  vi.clearAllMocks();
});

describe('BraveBackend', () => {
  const backend = new BraveBackend('test-brave-key');

  it('maps results to SearchResult shape', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        web: {
          results: [
            { title: 'Result A', url: 'https://a.com', description: 'Desc A' },
            { title: 'Result B', url: 'https://b.com', description: 'Desc B' },
          ],
        },
      }),
    });

    const results = await backend.search('test', { maxResults: 5 });
    expect(results).toHaveLength(2);
    expect(results[0]).toEqual({ title: 'Result A', url: 'https://a.com', snippet: 'Desc A' });
  });

  it('sends correct Authorization header', async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ web: { results: [] } }) });

    await backend.search('hello', {});

    const [, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)['X-Subscription-Token']).toBe('test-brave-key');
  });

  it('includes count param in URL', async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ web: { results: [] } }) });

    await backend.search('hello', { maxResults: 7 });

    const [url] = mockFetch.mock.calls[0] as [string];
    expect(url).toContain('count=7');
  });

  it('returns empty array when web.results is absent', async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({}) });

    const results = await backend.search('query', {});
    expect(results).toEqual([]);
  });

  it('throws on non-200 response', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 429 });

    await expect(backend.search('query', {})).rejects.toThrow('Brave returned 429');
  });
});
