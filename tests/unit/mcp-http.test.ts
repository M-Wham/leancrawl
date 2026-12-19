import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';

// Mock fetch before importing so callLeanCrawl never reaches a real server
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

const { createMcpHttpApp } = await import('../../src/mcp-http.js');

const TOKEN = 'test-token';
const app = createMcpHttpApp({ token: TOKEN });

function rpc(body: unknown, token: string | null = TOKEN) {
  const req = request(app)
    .post('/mcp')
    .set('Host', '127.0.0.1')
    .set('Accept', 'application/json, text/event-stream')
    .set('Content-Type', 'application/json');
  if (token !== null) req.set('Authorization', `Bearer ${token}`);
  return req.send(body);
}

const initialize = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'test', version: '1.0.0' },
  },
};

describe('MCP HTTP transport', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ content: 'ok', tokenCount: 10, cached: false }),
    });
  });

  it('refuses to build without a token', () => {
    expect(() => createMcpHttpApp({ token: '' })).toThrow(/MCP_AUTH_TOKEN/);
  });

  it('rejects requests with no token', async () => {
    const res = await rpc(initialize, null);
    expect(res.status).toBe(401);
  });

  it('rejects requests with a wrong token', async () => {
    const res = await rpc(initialize, 'wrong');
    expect(res.status).toBe(401);
  });

  it('rejects a foreign Host header (DNS rebinding protection)', async () => {
    const res = await request(app)
      .post('/mcp')
      .set('Host', 'evil.example.com')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send(initialize);
    expect(res.status).toBe(403);
  });

  it('answers initialize', async () => {
    const res = await rpc(initialize);
    expect(res.status).toBe(200);
    expect(res.body.result.serverInfo.name).toBe('leancrawl');
  });

  it('lists the tools without a session', async () => {
    const res = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
    expect(res.status).toBe(200);
    const names = res.body.result.tools.map((t: { name: string }) => t.name);
    expect(names).toEqual(['scrape', 'batch_scrape', 'crawl', 'search']);
  });

  it('calls a tool through to leancrawl', async () => {
    const res = await rpc({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'scrape', arguments: { url: 'https://example.com' } },
    });
    expect(res.status).toBe(200);
    expect(res.body.result.isError).toBeFalsy();
    expect(mockFetch).toHaveBeenCalledOnce();
    expect(mockFetch.mock.calls[0][0]).toMatch(/\/scrape$/);
  });

  it('returns 405 for GET', async () => {
    const res = await request(app)
      .get('/mcp')
      .set('Host', '127.0.0.1')
      .set('Authorization', `Bearer ${TOKEN}`);
    expect(res.status).toBe(405);
  });
});
