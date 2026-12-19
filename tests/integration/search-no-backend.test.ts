import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { securityHeaders } from '../../src/middleware/securityHeaders.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { createAuthMiddleware } from '../../src/middleware/auth.js';

// File-level mock — applies before the route module is loaded.
// Each test file has its own Vitest module registry, so this null backend
// is independent of the mocked backend in search.test.ts.
vi.mock('../../src/services/search/index.js', () => ({
  searchBackend: null,
}));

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

describe('POST /search — no backend configured', () => {
  it('returns 501 with actionable error when SEARCH_BACKEND is not set', async () => {
    const app = buildApp();

    const res = await request(app)
      .post('/search')
      .set('Authorization', 'Bearer test-key')
      .send({ query: 'test' });

    expect(res.status).toBe(501);
    expect(res.body.error).toBe('Search Not Configured');
    expect(res.body.message).toContain('SEARCH_BACKEND');
    expect(res.body.statusCode).toBe(501);
  });
});
