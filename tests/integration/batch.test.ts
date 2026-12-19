import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { securityHeaders } from '../../src/middleware/securityHeaders.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { createAuthMiddleware } from '../../src/middleware/auth.js';
import batchRouter from '../../src/routes/batch.js';

let fetchCallCount = 0;

vi.mock('../../src/services/scraper.js', () => ({
  fetchPage: vi.fn().mockImplementation(async (url: string) => {
    fetchCallCount++;
    if (url.includes('fail')) throw Object.assign(new Error('fetch failed'), { statusCode: 502 });
    return `<html><body><main><p>Content for ${url}</p></main></body></html>`;
  }),
  validateUrl: vi.fn(),
}));

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use(securityHeaders);
  app.use(createAuthMiddleware('test-key'));
  app.use('/batch', batchRouter);
  app.use(errorHandler);
  return app;
}

describe('POST /batch', () => {
  let app: ReturnType<typeof buildApp>;

  beforeEach(() => {
    app = buildApp();
    fetchCallCount = 0;
  });

  it('returns 401 without auth', async () => {
    const res = await request(app).post('/batch').send({ urls: ['https://a.com'] });
    expect(res.status).toBe(401);
  });

  it('returns 400 for empty urls array', async () => {
    const res = await request(app)
      .post('/batch')
      .set('Authorization', 'Bearer test-key')
      .send({ urls: [] });
    expect(res.status).toBe(400);
  });

  it('returns 400 for more than 20 urls', async () => {
    const urls = Array.from({ length: 21 }, (_, i) => `https://example.com/${i}`);
    const res = await request(app)
      .post('/batch')
      .set('Authorization', 'Bearer test-key')
      .send({ urls });
    expect(res.status).toBe(400);
  });

  it('returns 400 for invalid URL in array', async () => {
    const res = await request(app)
      .post('/batch')
      .set('Authorization', 'Bearer test-key')
      .send({ urls: ['not-a-url'] });
    expect(res.status).toBe(400);
  });

  it('returns results for valid batch', async () => {
    const res = await request(app)
      .post('/batch')
      .set('Authorization', 'Bearer test-key')
      .send({ urls: ['https://a.com', 'https://b.com', 'https://c.com'] });
    expect(res.status).toBe(200);
    expect(res.body.results).toHaveLength(3);
    expect(res.body.totalTokenEstimate).toBeGreaterThan(0);
    res.body.results.forEach((r: { url: string; tokenEstimate: number }) => {
      expect(r.url).toBeDefined();
      expect(r.tokenEstimate).toBeGreaterThan(0);
    });
  });

  it('returns partial results when one URL fails', async () => {
    const res = await request(app)
      .post('/batch')
      .set('Authorization', 'Bearer test-key')
      .send({ urls: ['https://a.com', 'https://fail.com', 'https://b.com'] });
    expect(res.status).toBe(200);
    expect(res.body.results).toHaveLength(3);
    const failed = res.body.results.find((r: { error?: string }) => r.error);
    expect(failed).toBeDefined();
    expect(failed.error).toContain('fetch failed');
  });

  it('returns cached:true on second request for same URL', async () => {
    await request(app)
      .post('/batch')
      .set('Authorization', 'Bearer test-key')
      .send({ urls: ['https://cached.com'] });

    const res = await request(app)
      .post('/batch')
      .set('Authorization', 'Bearer test-key')
      .send({ urls: ['https://cached.com'] });

    expect(res.body.results[0].cached).toBe(true);
  });
});
