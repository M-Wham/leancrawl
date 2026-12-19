import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import { validate, ScrapeSchema, BatchSchema, CrawlSchema } from '../../src/middleware/validate.js';

function buildApp<T>(schema: Parameters<typeof validate<T>>[0]) {
  const app = express();
  app.use(express.json());
  app.post('/test', validate(schema), (_req, res) => res.json({ ok: true }));
  return app;
}

describe('ScrapeSchema validation', () => {
  const app = buildApp(ScrapeSchema);

  it('accepts valid url', async () => {
    const res = await request(app).post('/test').send({ url: 'https://example.com' });
    expect(res.status).toBe(200);
  });

  it('rejects missing url', async () => {
    const res = await request(app).post('/test').send({});
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('url');
  });

  it('rejects invalid url format', async () => {
    const res = await request(app).post('/test').send({ url: 'not-a-url' });
    expect(res.status).toBe(400);
  });

  it('rejects schema over 10KB', async () => {
    const bigSchema = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [String(i), 'x'.repeat(20)]));
    const res = await request(app).post('/test').send({ url: 'https://example.com', schema: bigSchema });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('10KB');
  });
});

describe('BatchSchema validation', () => {
  const app = buildApp(BatchSchema);

  it('accepts valid urls array', async () => {
    const res = await request(app).post('/test').send({ urls: ['https://a.com', 'https://b.com'] });
    expect(res.status).toBe(200);
  });

  it('rejects empty array', async () => {
    const res = await request(app).post('/test').send({ urls: [] });
    expect(res.status).toBe(400);
  });

  it('rejects more than 20 urls', async () => {
    const urls = Array.from({ length: 21 }, (_, i) => `https://example.com/${i}`);
    const res = await request(app).post('/test').send({ urls });
    expect(res.status).toBe(400);
  });
});

describe('CrawlSchema validation', () => {
  const app = buildApp(CrawlSchema);

  it('accepts valid crawl request', async () => {
    const res = await request(app).post('/test').send({ url: 'https://example.com', depth: 2, maxPages: 5 });
    expect(res.status).toBe(200);
  });

  it('rejects depth > 5', async () => {
    const res = await request(app).post('/test').send({ url: 'https://example.com', depth: 6 });
    expect(res.status).toBe(400);
  });

  it('rejects maxPages > 50', async () => {
    const res = await request(app).post('/test').send({ url: 'https://example.com', maxPages: 51 });
    expect(res.status).toBe(400);
  });
});
