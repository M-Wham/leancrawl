import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { securityHeaders } from '../../src/middleware/securityHeaders.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { createAuthMiddleware } from '../../src/middleware/auth.js';
import { cache, searchCache } from '../../src/services/cache/index.js';

const MOCK_RESULTS = [
  { title: 'Result One', url: 'https://one.example.com', snippet: 'Snippet one' },
  { title: 'Result Two', url: 'https://two.example.com', snippet: 'Snippet two' },
];

// Mock the search backend module before importing the route
vi.mock('../../src/services/search/index.js', () => ({
  searchBackend: {
    name: 'mock',
    search: vi.fn().mockResolvedValue(MOCK_RESULTS),
  },
}));

// Mock scraper — preserve real validateUrl so SSRF tests use the actual guard
vi.mock('../../src/services/scraper.js', async (importActual) => {
  const actual = await importActual<typeof import('../../src/services/scraper.js')>();
  return {
    ...actual,
    fetchPage: vi.fn().mockResolvedValue('<html><body><p>Mock page content</p></body></html>'),
  };
});

// Mock renderer to prevent Playwright from running in tests
vi.mock('../../src/services/renderer.js', () => ({
  renderPage: vi.fn().mockResolvedValue('<html><body><p>Rendered content</p></body></html>'),
}));

// Import after mocks are set up
const { default: searchRouter } = await import('../../src/routes/search.js');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use(securityHeaders);
  app.use(createAuthMiddleware('test-key'));
  app.use('/search', searchRouter);
  app.use(errorHandler);
  return app;
}

describe('POST /search', () => {
  let app: ReturnType<typeof buildApp>;

  beforeEach(() => {
    app = buildApp();
    cache.clear();
    searchCache.clear();
    vi.clearAllMocks();
  });

  it('returns 401 without auth', async () => {
    const res = await request(app).post('/search').send({ query: 'test' });
    expect(res.status).toBe(401);
  });

  it('returns 400 for missing query', async () => {
    const res = await request(app)
      .post('/search')
      .set('Authorization', 'Bearer test-key')
      .send({});
    expect(res.status).toBe(400);
  });

  it('returns 400 for empty query', async () => {
    const res = await request(app)
      .post('/search')
      .set('Authorization', 'Bearer test-key')
      .send({ query: '' });
    expect(res.status).toBe(400);
  });

  it('returns 400 for maxResults out of range', async () => {
    const res = await request(app)
      .post('/search')
      .set('Authorization', 'Bearer test-key')
      .send({ query: 'test', maxResults: 25 });
    expect(res.status).toBe(400);
  });

  it('returns metadata-only results by default', async () => {
    const res = await request(app)
      .post('/search')
      .set('Authorization', 'Bearer test-key')
      .send({ query: 'typescript web scraping' });

    expect(res.status).toBe(200);
    expect(res.body.query).toBe('typescript web scraping');
    expect(res.body.results).toHaveLength(2);
    expect(res.body.results[0].title).toBe('Result One');
    expect(res.body.results[0].url).toBe('https://one.example.com');
    expect(res.body.results[0].snippet).toBe('Snippet one');
    // Metadata-only mode: no content field
    expect(res.body.results[0].content).toBeUndefined();
    expect(res.body.tokenEstimate).toBeGreaterThan(0);
    expect(res.body.cached).toBe(false);
  });

  it('returns scraped content when scrapeResults=true', async () => {
    const res = await request(app)
      .post('/search')
      .set('Authorization', 'Bearer test-key')
      .send({ query: 'test', scrapeResults: true });

    expect(res.status).toBe(200);
    expect(res.body.results[0].content).toBeDefined();
    expect(res.body.results[0].contentLength).toBeGreaterThan(0);
    expect(res.body.results[0].tokenEstimate).toBeGreaterThan(0);
  });

  it('returns cached=true on second identical request', async () => {
    await request(app)
      .post('/search')
      .set('Authorization', 'Bearer test-key')
      .send({ query: 'cache test' });

    const res = await request(app)
      .post('/search')
      .set('Authorization', 'Bearer test-key')
      .send({ query: 'cache test' });

    expect(res.status).toBe(200);
    expect(res.body.cached).toBe(true);
  });

  it('returns error entry for SSRF URL when render=true — not passed to renderPage', async () => {
    const { searchBackend } = await import('../../src/services/search/index.js');
    vi.mocked(searchBackend!.search).mockResolvedValueOnce([
      { title: 'Internal', url: 'http://192.168.1.1/', snippet: 'private ip' },
      { title: 'Normal', url: 'https://one.example.com', snippet: 'public' },
    ]);

    const res = await request(app)
      .post('/search')
      .set('Authorization', 'Bearer test-key')
      .send({ query: 'test', scrapeResults: true, render: true });

    expect(res.status).toBe(200);

    const internal = res.body.results.find((r: { url: string }) => r.url === 'http://192.168.1.1/');
    expect(internal.error).toBeDefined();

    const normal = res.body.results.find((r: { url: string }) => r.url === 'https://one.example.com');
    expect(normal.error).toBeUndefined();
    expect(normal.content).toBeDefined();
  });

  it('bypasses cache when noCache=true', async () => {
    // Prime the cache
    await request(app)
      .post('/search')
      .set('Authorization', 'Bearer test-key')
      .send({ query: 'no-cache test' });

    // Second request with noCache=true should not be cached
    const res = await request(app)
      .post('/search')
      .set('Authorization', 'Bearer test-key')
      .send({ query: 'no-cache test', noCache: true });

    expect(res.status).toBe(200);
    expect(res.body.cached).toBe(false);
  });
});
