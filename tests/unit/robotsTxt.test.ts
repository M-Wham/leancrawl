import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/services/scraper.js', () => ({
  fetchPage: vi.fn(),
}));

import { fetchPage } from '../../src/services/scraper.js';
import { fetchRobotsChecker } from '../../src/utils/robotsTxt.js';

const mockedFetch = vi.mocked(fetchPage);

describe('fetchRobotsChecker', () => {
  it('allows all URLs when robots.txt is unreachable', async () => {
    mockedFetch.mockRejectedValueOnce(new Error('not found'));
    const checker = await fetchRobotsChecker('https://example.com');
    expect(checker.isAllowed('https://example.com/anything')).toBe(true);
  });

  it('blocks disallowed paths', async () => {
    mockedFetch.mockResolvedValueOnce('User-agent: *\nDisallow: /private\n');
    const checker = await fetchRobotsChecker('https://example.com');
    expect(checker.isAllowed('https://example.com/private/page')).toBe(false);
    expect(checker.isAllowed('https://example.com/public')).toBe(true);
  });

  it('Allow overrides Disallow for more specific path', async () => {
    mockedFetch.mockResolvedValueOnce(
      'User-agent: *\nDisallow: /private\nAllow: /private/public\n'
    );
    const checker = await fetchRobotsChecker('https://example.com');
    expect(checker.isAllowed('https://example.com/private/secret')).toBe(false);
    expect(checker.isAllowed('https://example.com/private/public')).toBe(true);
  });

  it('longer Allow rule takes precedence over shorter Disallow', async () => {
    mockedFetch.mockResolvedValueOnce(
      'User-agent: *\nDisallow: /\nAllow: /open\n'
    );
    const checker = await fetchRobotsChecker('https://example.com');
    expect(checker.isAllowed('https://example.com/open')).toBe(true);
    expect(checker.isAllowed('https://example.com/closed')).toBe(false);
  });

  it('extracts sitemap URLs', async () => {
    mockedFetch.mockResolvedValueOnce(
      'User-agent: *\nDisallow:\nSitemap: https://example.com/sitemap.xml\n'
    );
    const checker = await fetchRobotsChecker('https://example.com');
    expect(checker.sitemapUrls).toContain('https://example.com/sitemap.xml');
  });
});
