import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { securityHeaders } from '../../src/middleware/securityHeaders.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { createAuthMiddleware } from '../../src/middleware/auth.js';
import scrapeRouter from '../../src/routes/scrape.js';
import healthRouter from '../../src/routes/health.js';
import { cache } from '../../src/services/cache/index.js';

vi.mock('../../src/services/scraper.js', () => ({
  fetchPage: vi.fn().mockResolvedValue(
    '<html><head><title>Test</title></head><body><main><h1>Hello</h1><p>World content here for testing.</p></main></body></html>',
  ),
  validateUrl: vi.fn(),
}));

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use(securityHeaders);
  app.use('/health', healthRouter);
  app.use(createAuthMiddleware('test-key'));
  app.use('/scrape', scrapeRouter);
  app.use(errorHandler);
  return app;
}

describe('GET /health', () => {
  it('returns 200 without auth', async () => {
    const res = await request(buildApp()).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(typeof res.body.uptime).toBe('number');
  });
});

describe('POST /scrape', () => {
  let app: ReturnType<typeof buildApp>;

  beforeEach(() => {
    app = buildApp();
    cache.clear();
    vi.clearAllMocks();
  });

  it('returns 401 without API key', async () => {
    const res = await request(app).post('/scrape').send({ url: 'https://example.com' });
    expect(res.status).toBe(401);
  });

  it('returns 400 for missing url', async () => {
    const res = await request(app)
      .post('/scrape')
      .set('Authorization', 'Bearer test-key')
      .send({});
    expect(res.status).toBe(400);
  });

  it('returns 400 for invalid url', async () => {
    const res = await request(app)
      .post('/scrape')
      .set('Authorization', 'Bearer test-key')
      .send({ url: 'not-a-url' });
    expect(res.status).toBe(400);
  });

  it('returns clean content with token estimate', async () => {
    const res = await request(app)
      .post('/scrape')
      .set('Authorization', 'Bearer test-key')
      .send({ url: 'https://example.com' });
    expect(res.status).toBe(200);
    expect(res.body.url).toBe('https://example.com');
    expect(res.body.content).toContain('Hello');
    expect(res.body.tokenEstimate).toBeGreaterThan(0);
    expect(res.body.cached).toBe(false);
  });

  it('returns cached:true on second identical request', async () => {
    await request(app)
      .post('/scrape')
      .set('Authorization', 'Bearer test-key')
      .send({ url: 'https://example.com' });

    const res = await request(app)
      .post('/scrape')
      .set('Authorization', 'Bearer test-key')
      .send({ url: 'https://example.com' });
    expect(res.body.cached).toBe(true);
  });

  it('validates URL before serving from cache', async () => {
    const { validateUrl } = await import('../../src/services/scraper.js');

    // Prime the cache
    await request(app)
      .post('/scrape')
      .set('Authorization', 'Bearer test-key')
      .send({ url: 'https://example.com' });

    // Simulate the domain becoming blocked after the cache was populated
    vi.mocked(validateUrl).mockImplementationOnce(() => {
      const err = Object.assign(new Error('SSRF: blocked domain'), { statusCode: 403 });
      throw err;
    });

    // Same URL — validation must run before cache lookup
    const res = await request(app)
      .post('/scrape')
      .set('Authorization', 'Bearer test-key')
      .send({ url: 'https://example.com' });

    expect(res.status).not.toBe(200);
    expect(res.body.cached).toBeUndefined();
  });

  it('sets security headers', async () => {
    const res = await request(app)
      .post('/scrape')
      .set('Authorization', 'Bearer test-key')
      .send({ url: 'https://example.com' });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
  });
});
