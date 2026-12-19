import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock fetch before importing the MCP server so callLeanCrawl uses the mock
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

// Import after stubbing so the module-level fetch reference is mocked
const { server, callLeanCrawl } = await import('../../src/mcp-server.js');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const handlers = (server as any)._requestHandlers as Map<string, (req: unknown) => Promise<unknown>>;

function listToolsHandler() {
  const h = handlers.get('tools/list');
  if (!h) throw new Error('tools/list handler not registered');
  return h({ method: 'tools/list' });
}

function callToolHandler(name: string, args: Record<string, unknown>) {
  const h = handlers.get('tools/call');
  if (!h) throw new Error('tools/call handler not registered');
  return h({ method: 'tools/call', params: { name, arguments: args } });
}

describe('MCP server', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ content: 'ok', tokenCount: 10, cached: false }),
    });
  });

  // ── tool listing ──────────────────────────────────────────────────────────

  it('registers exactly 4 tools', async () => {
    const result = await listToolsHandler() as { tools: { name: string }[] };
    expect(result.tools).toHaveLength(4);
    const names = result.tools.map(t => t.name);
    expect(names).toEqual(
      expect.arrayContaining(['scrape', 'batch_scrape', 'crawl', 'search'])
    );
  });

  // ── endpoint routing ──────────────────────────────────────────────────────

  it('scrape calls POST /scrape', async () => {
    await callToolHandler('scrape', { url: 'https://example.com' });
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/scrape'),
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('batch_scrape calls POST /batch', async () => {
    await callToolHandler('batch_scrape', { urls: ['https://example.com'] });
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/batch'),
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('crawl calls POST /crawl', async () => {
    await callToolHandler('crawl', { url: 'https://example.com' });
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/crawl'),
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('search calls POST /search', async () => {
    await callToolHandler('search', { query: 'test' });
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/search'),
      expect.objectContaining({ method: 'POST' })
    );
  });

  // ── error handling ────────────────────────────────────────────────────────

  it('unknown tool returns isError: true', async () => {
    const result = await callToolHandler('nonexistent', {}) as { isError: boolean; content: { text: string }[] };
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('nonexistent');
  });

  it('API error response propagates as isError: true', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 422,
      statusText: 'Unprocessable Entity',
      json: async () => ({ message: 'invalid url' }),
    });
    const result = await callToolHandler('scrape', { url: 'bad' }) as { isError: boolean; content: { text: string }[] };
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('invalid url');
  });
});
