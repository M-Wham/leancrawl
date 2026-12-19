import * as cheerio from 'cheerio';
import { fetchPage } from '../services/scraper.js';
import type { FetchOptions } from '../services/scraper.js';

/**
 * Fetch and parse a sitemap URL, returning all page URLs found.
 * Handles sitemapindex nesting one level deep.
 */
export async function fetchSitemapUrls(
  sitemapUrl: string,
  origin: string,
  fetchOpts: FetchOptions = {},
): Promise<string[]> {
  let xml: string;
  try {
    xml = await fetchPage(sitemapUrl, fetchOpts);
  } catch {
    return [];
  }

  const $ = cheerio.load(xml, { xml: true });
  const urls: string[] = [];

  // sitemapindex: each <sitemap><loc> is a nested sitemap URL
  if ($('sitemapindex').length > 0) {
    const MAX_SITEMAP_CHILDREN = 20;
    const nestedUrls: string[] = [];
    $('sitemap > loc').each((_i, el) => {
      const loc = $(el).text().trim();
      if (loc) nestedUrls.push(loc);
    });

    if (nestedUrls.length > MAX_SITEMAP_CHILDREN) {
      console.warn(
        `sitemap: truncating ${nestedUrls.length} child sitemaps to ${MAX_SITEMAP_CHILDREN} (${sitemapUrl})`,
      );
    }

    const nestedResults = await Promise.all(
      nestedUrls.slice(0, MAX_SITEMAP_CHILDREN).map(url => fetchSitemapUrls(url, origin, fetchOpts)),
    );
    return nestedResults.flat();
  }

  // urlset: each <url><loc> is a page URL
  $('url > loc').each((_i, el) => {
    const loc = $(el).text().trim();
    if (!loc) return;
    try {
      if (new URL(loc).origin === origin) {
        urls.push(loc);
      }
    } catch {
      // ignore invalid URLs
    }
  });

  return urls;
}

/**
 * Discover sitemap URLs for an origin.
 * Checks /sitemap.xml as fallback if no Sitemap: directives found in robots.txt.
 */
export async function discoverSitemapUrls(
  origin: string,
  robotsSitemapUrls: string[],
  fetchOpts: FetchOptions = {},
): Promise<string[]> {
  const sources = robotsSitemapUrls.length > 0
    ? robotsSitemapUrls
    : [`${origin}/sitemap.xml`];

  const results = await Promise.all(
    sources.map(url => fetchSitemapUrls(url, origin, fetchOpts)),
  );

  // Deduplicate
  return [...new Set(results.flat())];
}
