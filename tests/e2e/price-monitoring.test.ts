/**
 * Live E2E tests — Price / Stock Monitoring use case.
 *
 * Tests two real sites:
 *   1. books.toscrape.com — designed for scraping, has explicit "Price:" labels.
 *      Demonstrates the happy path and surfaces which fields actually work.
 *   2. Shopify hydrogen demo — JS-rendered prices, no key:value labels in static HTML.
 *      Demonstrates the failure case documented in predicted-gaps.md.
 *
 * Skipped by default. Run with:
 *   LEANCRAWL_LIVE=true npx vitest run tests/e2e/price-monitoring.test.ts
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { estimateTokens } from '../../src/utils/tokenCount.js';
import { cache } from '../../src/services/cache/index.js';

const LIVE = process.env['LEANCRAWL_LIVE'] === 'true';
const it_live = LIVE ? it : it.skip;

process.env['API_KEY'] = 'live-test-key';
process.env['PORT'] = '3001'; // avoid collision with server.test.ts on 3000

// Import app after setting API_KEY so loadConfig() succeeds
const { default: app } = await import('../../src/index.js');

const AUTH = { Authorization: 'Bearer live-test-key' };

// Correct schema format — flat string shorthands lose type info (see predicted-gaps.md Gap 2)
const PRODUCT_SCHEMA = {
  properties: {
    price:   { type: 'string' },
    inStock: { type: 'boolean' },
    title:   { type: 'string' },
  },
};

// books.toscrape.com table row emits "Availability: In stock" so we need the alias
const BOOKS_SCHEMA = {
  properties: {
    price:        { type: 'string' },
    availability: { type: 'string', description: 'availability' },
    title:        { type: 'string' },
  },
};

beforeAll(() => { cache.clear(); });
afterAll(()  => { cache.clear(); });

// ---------------------------------------------------------------------------
// Site 1 — books.toscrape.com (happy path)
// ---------------------------------------------------------------------------
describe('Price/Stock — books.toscrape.com (happy path)', () => {
  const URL = 'https://books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html';

  it_live('price field populated from table row "Price (excl. tax): £X.XX"', async () => {
    const res = await request(app)
      .post('/scrape')
      .set(AUTH)
      .send({ url: URL, schema: BOOKS_SCHEMA, noCache: true });

    expect(res.status).toBe(200);
    expect(res.body.extractedData).toBeDefined();
    // price works because cleaner converts the product table to "Price (excl. tax): £51.77"
    expect(res.body.extractedData.price).not.toBeNull();
    expect(res.body.extractedData.price).toMatch(/[£$€]?\d/);
  }, 20_000);

  it_live('availability field populated when schema description matches table label', async () => {
    const res = await request(app)
      .post('/scrape')
      .set(AUTH)
      .send({ url: URL, schema: BOOKS_SCHEMA, noCache: true });

    expect(res.status).toBe(200);
    // availability works because the table emits "Availability: In stock"
    // NOTE: key "inStock" alone would return null — see predicted-gaps.md Gap 4
    expect(res.body.extractedData.availability).not.toBeNull();
  }, 20_000);

  it_live('"inStock" key returns null without description alias (Gap 4)', async () => {
    const res = await request(app)
      .post('/scrape')
      .set(AUTH)
      .send({ url: URL, schema: PRODUCT_SCHEMA, noCache: true });

    expect(res.status).toBe(200);
    // "instock" substring is not present in "Availability: In stock"
    // This is the gap — documents expected behaviour, not a bug to hide
    expect(res.body.extractedData.inStock).toBeNull();
  }, 20_000);

  it_live('tokenEstimate is significantly less than raw HTML (check reduction)', async () => {
    // Fetch once without schema to inspect token reduction
    const res = await request(app)
      .post('/scrape')
      .set(AUTH)
      .send({ url: URL, noCache: true });

    expect(res.status).toBe(200);
    expect(res.body.tokenEstimate).toBeGreaterThan(0);
    // books.toscrape.com book page is ~12KB raw HTML → ~3000 raw tokens
    // Cleaned content should be well under 600 tokens
    expect(res.body.tokenEstimate).toBeLessThan(600);
    // Sanity: cleaned char count much smaller than typical raw HTML
    expect(res.body.contentLength).toBeLessThan(3000);
  }, 20_000);

  it_live('second identical request returns cached:true', async () => {
    const body = { url: URL, schema: BOOKS_SCHEMA };
    // Prime: no noCache so the response IS written to cache
    await request(app).post('/scrape').set(AUTH).send(body);
    // Second request — should hit cache
    const res = await request(app).post('/scrape').set(AUTH).send(body);

    expect(res.status).toBe(200);
    expect(res.body.cached).toBe(true);
  }, 30_000);

  it_live('different schema on same URL is a cache miss', async () => {
    // BOOKS_SCHEMA entry may already be in cache from the previous test — that's fine.
    // The point is: a different schema must not hit that entry.
    const differentSchemaRes = await request(app)
      .post('/scrape')
      .set(AUTH)
      .send({ url: URL, schema: { properties: { author: { type: 'string' } } } });

    expect(differentSchemaRes.status).toBe(200);
    // Cache key includes the schema JSON — different schema = miss
    expect(differentSchemaRes.body.cached).toBe(false);
  }, 30_000);
});

// ---------------------------------------------------------------------------
// Site 2 — Shopify hydrogen demo (expected failure / real-world baseline)
// ---------------------------------------------------------------------------
describe('Price/Stock — Allbirds / Shopify (JS-rendered, expected failure)', () => {
  // Allbirds runs on Shopify. Prices are JS-rendered — not in static HTML.
  const URL = 'https://www.allbirds.com/products/mens-tree-runners';

  it_live('returns 200 with some content (static shell is fetchable)', async () => {
    const res = await request(app)
      .post('/scrape')
      .set(AUTH)
      .send({ url: URL, noCache: true });

    expect(res.status).toBe(200);
    expect(res.body.tokenEstimate).toBeGreaterThan(0);
  }, 20_000);

  it_live('price is null without render:true — JS-rendered content not in static HTML', async () => {
    const res = await request(app)
      .post('/scrape')
      .set(AUTH)
      .send({ url: URL, schema: PRODUCT_SCHEMA, noCache: true });

    expect(res.status).toBe(200);
    // Gap 1 from predicted-gaps.md: extractor finds no "price: value" pattern in static HTML
    expect(res.body.extractedData.price).toBeNull();
  }, 20_000);

  it_live('inStock is null without render:true', async () => {
    const res = await request(app)
      .post('/scrape')
      .set(AUTH)
      .send({ url: URL, schema: PRODUCT_SCHEMA, noCache: true });

    expect(res.status).toBe(200);
    expect(res.body.extractedData.inStock).toBeNull();
  }, 20_000);

  it_live('cache still works even when extraction returns all nulls', async () => {
    const body = { url: URL, schema: PRODUCT_SCHEMA };
    // Prime without noCache so the response is written to cache
    await request(app).post('/scrape').set(AUTH).send(body);
    const res = await request(app).post('/scrape').set(AUTH).send(body);

    expect(res.status).toBe(200);
    expect(res.body.cached).toBe(true);
    // extractedData still present — all nulls are cached too
    expect(res.body.extractedData).toBeDefined();
  }, 30_000);
});

// ---------------------------------------------------------------------------
// Token reduction — no network needed, uses estimateTokens directly.
// Gap 3 workaround: response only returns cleaned tokenEstimate, not raw baseline.
// Only way to assert reduction ratio is to supply the raw HTML ourselves.
// ---------------------------------------------------------------------------
describe('Token reduction — controlled HTML baseline (no network)', () => {
  const mockRawHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Test Book</title>
      <script>window.__INIT__={"cart":[],"user":null};</script>
      <style>.nav{display:flex}.footer{color:#999}</style>
      <link rel="stylesheet" href="/assets/main.css">
      <meta name="description" content="A great book">
    </head>
    <body>
      <nav class="navbar"><a href="/">Home</a><a href="/books">Books</a><a href="/about">About</a></nav>
      <header class="header"><div class="logo">BookStore</div></header>
      <main>
        <article>
          <h1>A Light in the Attic</h1>
          <table>
            <tr><th>Price (excl. tax)</th><td>£51.77</td></tr>
            <tr><th>Availability</th><td>In stock</td></tr>
            <tr><th>Product Type</th><td>Books</td></tr>
          </table>
        </article>
      </main>
      <footer class="footer">
        <p>Copyright 2024. All rights reserved.</p>
        <nav><a href="/privacy">Privacy</a><a href="/terms">Terms</a></nav>
      </footer>
      <script src="/assets/analytics.js"></script>
      <script src="/assets/cart.js"></script>
      <noscript><img src="//tracker.example.com/px.gif"></noscript>
    </body>
    </html>
  `;

  it('raw HTML token count is measurably higher than stripped version', () => {
    const rawTokens = estimateTokens(mockRawHtml);
    const strippedTokens = estimateTokens(
      mockRawHtml
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<nav[\s\S]*?<\/nav>/gi, '')
        .replace(/<footer[\s\S]*?<\/footer>/gi, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' '),
    );
    expect(rawTokens).toBeGreaterThan(200);
    expect(strippedTokens).toBeLessThan(rawTokens * 0.5);
  });

  it_live('live response tokenEstimate reflects cleaned content (not raw)', async () => {
    const res = await request(app)
      .post('/scrape')
      .set(AUTH)
      .send({
        url: 'https://books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html',
        noCache: true,
      });
    expect(res.status).toBe(200);
    // Raw books.toscrape.com product page is ~12KB → ~3000 raw tokens.
    // Cleaned output should be under 600 tokens.
    expect(res.body.tokenEstimate).toBeGreaterThan(0);
    expect(res.body.tokenEstimate).toBeLessThan(600);
  }, 20_000);
});
