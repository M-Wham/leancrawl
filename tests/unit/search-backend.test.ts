import { describe, it, expect, vi, afterEach } from 'vitest';

// vi.mock is hoisted — use vi.hoisted so mockHttpGet exists when the factory runs
const { mockHttpGet } = vi.hoisted(() => ({ mockHttpGet: vi.fn() }));
vi.mock('node:http', () => ({ default: { get: mockHttpGet } }));
vi.mock('node:https', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:https')>();
  return { default: { ...actual, get: vi.fn() } };
});

import { SearXNGBackend } from '../../src/services/search/searxng.js';

/** Build a fake Node response: emits data + end when 'end' handler is registered */
function makeMockResponse(statusCode: number, body: string) {
  const handlers: Record<string, ((arg?: unknown) => void)[]> = {};
  return {
    statusCode,
    resume: vi.fn(),
    setEncoding: vi.fn(),
    on: vi.fn((event: string, handler: (arg?: unknown) => void) => {
      handlers[event] = [...(handlers[event] ?? []), handler];
      if (event === 'end') {
        handlers['data']?.forEach(h => h(body));
        handler();
      }
    }),
  };
}

function setupHttpGet(statusCode: number, body: string) {
  const mockRes = makeMockResponse(statusCode, body);
  const mockReq = { on: vi.fn() };
  mockHttpGet.mockImplementationOnce(
    (_url: unknown, _opts: unknown, cb: (res: typeof mockRes) => void) => {
      cb(mockRes);
      return mockReq;
    },
  );
}

afterEach(() => {
  vi.clearAllMocks();
});

// ─── SearXNG ─────────────────────────────────────────────────────────────────

describe('SearXNGBackend', () => {
  const backend = new SearXNGBackend('http://searxng.local');

  it('maps results to SearchResult shape', async () => {
    setupHttpGet(200, JSON.stringify({
      results: [
        { title: 'Page A', url: 'https://a.com', content: 'Snippet A' },
        { title: 'Page B', url: 'https://b.com', content: 'Snippet B' },
      ],
    }));

    const results = await backend.search('test query', { maxResults: 5 });

    expect(results).toHaveLength(2);
    expect(results[0]).toEqual({ title: 'Page A', url: 'https://a.com', snippet: 'Snippet A' });
    expect(results[1]).toEqual({ title: 'Page B', url: 'https://b.com', snippet: 'Snippet B' });
  });

  it('uses correct URL and query params', async () => {
    setupHttpGet(200, JSON.stringify({ results: [] }));

    await backend.search('hello world', { maxResults: 3, language: 'en' });

    const calledUrl = mockHttpGet.mock.calls[0][0] as string;
    expect(calledUrl).toContain('http://searxng.local/search');
    expect(calledUrl).toContain('q=hello+world');
    expect(calledUrl).toContain('format=json');
    expect(calledUrl).toContain('language=en');
  });

  it('slices to maxResults', async () => {
    setupHttpGet(200, JSON.stringify({
      results: Array.from({ length: 10 }, (_, i) => ({
        title: `Title ${i}`, url: `https://example.com/${i}`, content: `Snippet ${i}`,
      })),
    }));

    const results = await backend.search('query', { maxResults: 3 });
    expect(results).toHaveLength(3);
  });

  it('filters out results missing url or title', async () => {
    setupHttpGet(200, JSON.stringify({
      results: [
        { title: 'Good', url: 'https://good.com', content: 'ok' },
        { url: 'https://no-title.com', content: 'missing title' },
        { title: 'No URL', content: 'missing url' },
      ],
    }));

    const results = await backend.search('query', {});
    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('Good');
  });

  it('throws on non-200 response', async () => {
    setupHttpGet(503, '');

    await expect(backend.search('query', {})).rejects.toThrow('SearXNG returned 503');
  });

  it('returns empty snippet when content is absent', async () => {
    setupHttpGet(200, JSON.stringify({
      results: [{ title: 'No Snippet', url: 'https://example.com' }],
    }));

    const results = await backend.search('query', {});
    expect(results[0].snippet).toBe('');
  });
});
