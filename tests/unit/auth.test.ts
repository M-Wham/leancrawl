import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createAuthMiddleware } from '../../src/middleware/auth.js';

function buildApp(key = 'secret-key') {
  const app = express();
  app.use(createAuthMiddleware(key));
  app.get('/ok', (_req, res) => res.json({ ok: true }));
  return app;
}

describe('createAuthMiddleware', () => {
  it('rejects missing header', async () => {
    const res = await request(buildApp()).get('/ok');
    expect(res.status).toBe(401);
  });

  it('rejects wrong key', async () => {
    const res = await request(buildApp()).get('/ok').set('Authorization', 'Bearer wrong-key');
    expect(res.status).toBe(401);
  });

  it('accepts correct key with Bearer prefix', async () => {
    const res = await request(buildApp()).get('/ok').set('Authorization', 'Bearer secret-key');
    expect(res.status).toBe(200);
  });

  it('accepts correct key case-insensitive bearer', async () => {
    const res = await request(buildApp()).get('/ok').set('Authorization', 'BEARER secret-key');
    expect(res.status).toBe(200);
  });

  it('accepts correct key without Bearer prefix (raw header)', async () => {
    const res = await request(buildApp()).get('/ok').set('Authorization', 'secret-key');
    expect(res.status).toBe(200);
  });

  it('rejects key of different length (timing safe)', async () => {
    const res = await request(buildApp()).get('/ok').set('Authorization', 'Bearer short');
    expect(res.status).toBe(401);
  });
});
