/**
 * E2E tests — no mocks, real middleware chain.
 *
 * These tests exercise the full Express application (security headers,
 * auth, rate limiting, validation, error handling) without mocking any
 * internal services. The scraping endpoints are tested only at the
 * validation layer so no external network calls are made.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import express from 'express';
import request from 'supertest';

// Set API_KEY before importing app so loadConfig() succeeds
process.env['API_KEY'] = 'e2e-test-key';

const { default: app } = await import('../../src/index.js');

describe('E2E — health endpoint', () => {
  it('GET /health returns 200 with no auth required', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('GET /health includes uptime', async () => {
    const res = await request(app).get('/health');
    expect(typeof res.body.uptime).toBe('number');
    expect(res.body.uptime).toBeGreaterThanOrEqual(0);
  });
});

describe('E2E — security headers', () => {
  it('all responses include security headers', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBeDefined();
    expect(res.headers['content-security-policy']).toBeDefined();
  });

  it('does not expose Express server header', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('E2E — authentication', () => {
  it('POST /scrape returns 401 without auth header', async () => {
    const res = await request(app)
      .post('/scrape')
      .send({ url: 'https://example.com' });
    expect(res.status).toBe(401);
  });

  it('POST /scrape returns 401 with wrong key', async () => {
    const res = await request(app)
      .post('/scrape')
      .set('Authorization', 'Bearer wrong-key')
      .send({ url: 'https://example.com' });
    expect(res.status).toBe(401);
  });

  it('POST /batch returns 401 without auth', async () => {
    const res = await request(app)
      .post('/batch')
      .send({ urls: ['https://example.com'] });
    expect(res.status).toBe(401);
  });

  it('POST /crawl returns 401 without auth', async () => {
    const res = await request(app)
      .post('/crawl')
      .send({ url: 'https://example.com' });
    expect(res.status).toBe(401);
  });
});

describe('E2E — input validation (authenticated)', () => {
  const auth = { Authorization: 'Bearer e2e-test-key' };

  it('POST /scrape returns 400 for missing url', async () => {
    const res = await request(app).post('/scrape').set(auth).send({});
    expect(res.status).toBe(400);
    expect(res.body.message).toBeDefined();
  });

  it('POST /scrape returns 400 for invalid url format', async () => {
    const res = await request(app).post('/scrape').set(auth).send({ url: 'not-a-url' });
    expect(res.status).toBe(400);
  });

  it('POST /batch returns 400 for empty urls array', async () => {
    const res = await request(app).post('/batch').set(auth).send({ urls: [] });
    expect(res.status).toBe(400);
  });

  it('POST /crawl returns 400 for depth > 5', async () => {
    const res = await request(app)
      .post('/crawl')
      .set(auth)
      .send({ url: 'https://example.com', depth: 10 });
    expect(res.status).toBe(400);
  });

  it('POST /scrape returns 400 for SSRF attempt (localhost)', async () => {
    const res = await request(app)
      .post('/scrape')
      .set(auth)
      .send({ url: 'http://localhost/secret' });
    expect(res.status).toBe(400);
  });

  it('POST /scrape returns 400 for SSRF attempt (private IP)', async () => {
    const res = await request(app)
      .post('/scrape')
      .set(auth)
      .send({ url: 'http://192.168.1.1/admin' });
    expect(res.status).toBe(400);
  });
});

describe('E2E — 404 handling', () => {
  it('unknown authenticated routes return 404', async () => {
    const res = await request(app)
      .get('/nonexistent')
      .set('Authorization', 'Bearer e2e-test-key');
    expect(res.status).toBe(404);
  });

  it('unknown unauthenticated routes return 401 (auth runs before routing)', async () => {
    const res = await request(app).get('/nonexistent');
    expect(res.status).toBe(401);
  });
});
