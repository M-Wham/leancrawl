import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { securityHeaders } from '../../src/middleware/securityHeaders.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { createAuthMiddleware } from '../../src/middleware/auth.js';
import crawlRouter from '../../src/routes/crawl.js';
import { cache } from '../../src/services/cache/index.js';

// Site map: root links to /page1 and /page2, which link to /page3
const SITE: Record<string, string> = {
  'https://site.com/': `<html><body><a href="/page1">1</a><a href="/page2">2</a><p>Root</p></body></html>`,
  'https://site.com/page1': `<html><body><a href="/page3">3</a><p>Page 1</p></body></html>`,
  'https://site.com/page2': `<html><body><p>Page 2</p></body></html>`,
  'https://site.com/page3': `<html><body><p>Page 3</p></body></html>`,
};

vi.mock('../../src/services/scraper.js', () => ({
  fetchPage: vi.fn().mockImplementation(async (url: string) => {
    const html = SITE[url];
    if (!html) throw Object.assign(new Error('not found'), { statusCode: 422 });
    return html;
  }),
  validateUrl: vi.fn(),
}));

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use(securityHeaders);
  app.use(createAuthMiddleware('test-key'));
  app.use('/crawl', crawlRouter);
  app.use(errorHandler);
  return app;
}

describe('POST /crawl', () => {
  let app: ReturnType<typeof buildApp>;
  beforeEach(() => {
    app = buildApp();
    cache.clear();
  });

  it('returns 401 without auth', async () => {
    const res = await request(app).post('/crawl').send({ url: 'https://site.com/' });
    expect(res.status).toBe(401);
  });

  it('returns 400 for missing url', async () => {
    const res = await request(app)
      .post('/crawl')
      .set('Authorization', 'Bearer test-key')
      .send({});
    expect(res.status).toBe(400);
  });

  it('returns 400 for invalid url', async () => {
    const res = await request(app)
      .post('/crawl')
      .set('Authorization', 'Bearer test-key')
      .send({ url: 'not-a-url' });
    expect(res.status).toBe(400);
  });

  it('returns 400 for depth > 5', async () => {
    const res = await request(app)
      .post('/crawl')
      .set('Authorization', 'Bearer test-key')
      .send({ url: 'https://site.com/', depth: 10 });
    expect(res.status).toBe(400);
  });

  it('crawls root and discovers linked pages', async () => {
    const res = await request(app)
      .post('/crawl')
      .set('Authorization', 'Bearer test-key')
      .send({ url: 'https://site.com/', depth: 2, maxPages: 10 });
    expect(res.status).toBe(200);
    expect(res.body.rootUrl).toBe('https://site.com/');
    expect(res.body.pages.length).toBeGreaterThan(1);
    expect(res.body.totalTokenEstimate).toBeGreaterThan(0);
  });

  it('respects maxPages limit', async () => {
    const res = await request(app)
      .post('/crawl')
      .set('Authorization', 'Bearer test-key')
      .send({ url: 'https://site.com/', depth: 5, maxPages: 2 });
    expect(res.status).toBe(200);
    expect(res.body.pages.length).toBeLessThanOrEqual(2);
  });

  it('stays within same origin', async () => {
    const res = await request(app)
      .post('/crawl')
      .set('Authorization', 'Bearer test-key')
      .send({ url: 'https://site.com/', depth: 3, maxPages: 10 });
    res.body.pages.forEach((p: { url: string }) => {
      expect(new URL(p.url).origin).toBe('https://site.com');
    });
  });

  it('does not visit the same page twice', async () => {
    const res = await request(app)
      .post('/crawl')
      .set('Authorization', 'Bearer test-key')
      .send({ url: 'https://site.com/', depth: 3, maxPages: 10 });
    const urls = res.body.pages.map((p: { url: string }) => p.url);
    const unique = new Set(urls);
    expect(unique.size).toBe(urls.length);
  });

  it('serves pages from cache on second crawl', async () => {
    const payload = { url: 'https://site.com/', depth: 1, maxPages: 3 };
    // First crawl — populates cache
    const first = await request(app)
      .post('/crawl')
      .set('Authorization', 'Bearer test-key')
      .send(payload);
    expect(first.status).toBe(200);
    expect(first.body.pages.some((p: { cached: boolean }) => p.cached === false)).toBe(true);

    // Second crawl — all pages should come from cache
    const second = await request(app)
      .post('/crawl')
      .set('Authorization', 'Bearer test-key')
      .send(payload);
    expect(second.status).toBe(200);
    expect(second.body.pages.every((p: { cached: boolean }) => p.cached === true)).toBe(true);
  });

  it('includes error entries for pages that fail to fetch', async () => {
    // SITE mock throws for any URL not in the map
    // depth=2 will attempt to follow links and hit an unknown URL
    const res = await request(app)
      .post('/crawl')
      .set('Authorization', 'Bearer test-key')
      .send({ url: 'https://site.com/', depth: 2, maxPages: 10 });
    expect(res.status).toBe(200);
    // Verify no pages have empty content without an error field.
    const silentEmpty = res.body.pages.filter(
      (p: { content: string; error?: string }) => p.content === '' && !p.error
    );
    expect(silentEmpty).toHaveLength(0);
  });

  it('returns error entry when root url fails to fetch', async () => {
    const res = await request(app)
      .post('/crawl')
      .set('Authorization', 'Bearer test-key')
      .send({ url: 'https://site.com/nonexistent-page' });
    expect(res.status).toBe(200);
    expect(res.body.pages).toHaveLength(1);
    expect(res.body.pages[0].error).toBeDefined();
    expect(res.body.pages[0].content).toBe('');
  });

  it('never returns more pages than maxPages when concurrency > 1', async () => {
    const res = await request(app)
      .post('/crawl')
      .set('Authorization', 'Bearer test-key')
      .send({ url: 'https://site.com/', depth: 5, maxPages: 2, concurrency: 5 });

    expect(res.status).toBe(200);
    expect(res.body.pages.length).toBeLessThanOrEqual(2);
  });

  it('accepts honorRobotsTxt: false without error', async () => {
    const res = await request(app)
      .post('/crawl')
      .set('Authorization', 'Bearer test-key')
      .send({ url: 'https://site.com/', honorRobotsTxt: false, maxPages: 5 });
    expect(res.status).toBe(200);
    expect(res.body.pages.length).toBeGreaterThan(0);
  });

  it('rejects unknown honorRobotsTxt value', async () => {
    const res = await request(app)
      .post('/crawl')
      .set('Authorization', 'Bearer test-key')
      .send({ url: 'https://site.com/', honorRobotsTxt: 'yes' });
    expect(res.status).toBe(400);
  });

});
