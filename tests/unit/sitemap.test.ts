import { describe, it, expect, vi } from 'vitest';
import { fetchSitemapUrls, discoverSitemapUrls } from '../../src/utils/sitemap.js';

vi.mock('../../src/services/scraper.js', () => ({
  fetchPage: vi.fn(),
}));

import { fetchPage } from '../../src/services/scraper.js';
const mockedFetchPage = vi.mocked(fetchPage);

const ORIGIN = 'https://example.com';

describe('fetchSitemapUrls', () => {
  it('parses a standard urlset sitemap', async () => {
    mockedFetchPage.mockResolvedValue(`<?xml version="1.0"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.com/page1</loc></url>
  <url><loc>https://example.com/page2</loc></url>
  <url><loc>https://other.com/external</loc></url>
</urlset>`);

    const urls = await fetchSitemapUrls('https://example.com/sitemap.xml', ORIGIN);
    expect(urls).toContain('https://example.com/page1');
    expect(urls).toContain('https://example.com/page2');
    expect(urls).not.toContain('https://other.com/external');
  });

  it('handles sitemapindex with nested sitemaps (one level)', async () => {
    mockedFetchPage
      .mockResolvedValueOnce(`<?xml version="1.0"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>https://example.com/sitemap-posts.xml</loc></sitemap>
</sitemapindex>`)
      .mockResolvedValueOnce(`<?xml version="1.0"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.com/post/1</loc></url>
</urlset>`);

    const urls = await fetchSitemapUrls('https://example.com/sitemap.xml', ORIGIN);
    expect(urls).toContain('https://example.com/post/1');
  });

  it('returns empty array if fetch fails', async () => {
    mockedFetchPage.mockRejectedValue(new Error('not found'));
    const urls = await fetchSitemapUrls('https://example.com/sitemap.xml', ORIGIN);
    expect(urls).toEqual([]);
  });

  it('caps nested sitemaps at 20 and logs a warning', async () => {
    vi.clearAllMocks();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    // Build a sitemapindex with 25 child entries
    const childLocs = Array.from({ length: 25 }, (_, i) =>
      `<sitemap><loc>https://example.com/sitemap-${i}.xml</loc></sitemap>`,
    ).join('\n');

    // First call returns the large sitemapindex; child calls return empty urlsets to terminate recursion
    mockedFetchPage
      .mockResolvedValueOnce(`<?xml version="1.0"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  ${childLocs}
</sitemapindex>`)
      .mockResolvedValue(`<?xml version="1.0"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>`);

    await fetchSitemapUrls('https://example.com/sitemap.xml', ORIGIN);

    // 1 call for the root + at most 20 for children = 21 total
    expect(mockedFetchPage).toHaveBeenCalledTimes(21);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('truncating'));

    warnSpy.mockRestore();
  });
});

describe('discoverSitemapUrls', () => {
  it('uses robots sitemap URLs when provided', async () => {
    mockedFetchPage.mockResolvedValue(`<?xml version="1.0"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.com/from-robots</loc></url>
</urlset>`);

    const urls = await discoverSitemapUrls(ORIGIN, ['https://example.com/custom-sitemap.xml']);
    expect(urls).toContain('https://example.com/from-robots');
  });

  it('falls back to /sitemap.xml when no robots sitemaps', async () => {
    mockedFetchPage.mockResolvedValue(`<?xml version="1.0"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.com/fallback</loc></url>
</urlset>`);

    const urls = await discoverSitemapUrls(ORIGIN, []);
    expect(urls).toContain('https://example.com/fallback');
    expect(mockedFetchPage).toHaveBeenCalledWith('https://example.com/sitemap.xml', expect.anything());
  });

  it('deduplicates URLs from multiple sitemaps', async () => {
    mockedFetchPage.mockResolvedValue(`<?xml version="1.0"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.com/page</loc></url>
</urlset>`);

    const urls = await discoverSitemapUrls(ORIGIN, [
      'https://example.com/sitemap1.xml',
      'https://example.com/sitemap2.xml',
    ]);
    expect(urls.filter(u => u === 'https://example.com/page').length).toBe(1);
  });
});
