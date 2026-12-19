import * as cheerio from 'cheerio';
import { validateUrl } from './scraper.js';
import { fetchOrRender } from './fetch.js';
import { formatContent } from './cleaner.js';
import { extractBySchema } from './extractor.js';
import { estimateTokens } from '../utils/tokenCount.js';
import { fetchRobotsChecker } from '../utils/robotsTxt.js';
import { discoverSitemapUrls } from '../utils/sitemap.js';
import { cache, ScrapeCache } from './cache/index.js';
import type { ScrapeResponse, ContentFormat, ContentFilters } from '../types/index.js';

export interface CrawlOptions {
  depth?: number;
  maxPages?: number;
  schema?: Record<string, unknown>;
  /** Milliseconds to wait between page fetches (default: 200) */
  crawlDelay?: number;
  /** Number of pages to fetch in parallel (default: 1) */
  concurrency?: number;
  /** Optional proxy URL forwarded to every curl request, e.g. socks5://host:1080 */
  proxyUrl?: string;
  /** If set, only these domains may be fetched */
  allowedDomains?: string[];
  /** Domains that are always blocked */
  blockedDomains?: string[];
  /** Output format — defaults to markdown */
  format?: ContentFormat;
  /** Scraper timeout in seconds (default: 15) */
  timeout?: number;
  /** Max redirects (default: 5) */
  maxRedirects?: number;
  /** Custom user-agent */
  userAgent?: string;
  /** Use headless browser rendering instead of plain HTTP fetch */
  render?: boolean;
  /** Content filters for cleaner */
  contentFilters?: ContentFilters;
  /** Truncate output at this many chars */
  maxContentLength?: number;
  /** Per-request cache TTL in seconds */
  cacheTtl?: number;
  /** Skip cache for all pages in this crawl */
  noCache?: boolean;
  /** When true, robots.txt Disallow rules are enforced. Default: false */
  honorRobotsTxt?: boolean;
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Normalize a URL for deduplication: strip fragment and query params */
function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    u.search = ''; // strip query params to avoid crawling same page with different params
    return u.href;
  } catch {
    return url;
  }
}

export async function crawlSite(
  rootUrl: string,
  options: CrawlOptions = {},
): Promise<ScrapeResponse[]> {
  const maxDepth = Math.min(options.depth ?? 2, 5);
  const maxPages = Math.min(options.maxPages ?? 10, 50);
  const crawlDelayMs = options.crawlDelay ?? 200;
  const concurrency = Math.min(options.concurrency ?? 1, 20);
  const fetchOpts = {
    proxyUrl: options.proxyUrl,
    allowedDomains: options.allowedDomains,
    blockedDomains: options.blockedDomains,
    timeout: options.timeout,
    maxRedirects: options.maxRedirects,
    userAgent: options.userAgent,
  };
  const cleanOpts = {
    contentFilters: options.contentFilters,
    maxContentLength: options.maxContentLength,
  };
  const ttlMs = options.cacheTtl !== undefined ? options.cacheTtl * 1000 : undefined;
  const rootOrigin = new URL(rootUrl).origin;
  let pagesFetched = 0;

  const robots = await fetchRobotsChecker(rootOrigin, fetchOpts.proxyUrl);
  const honorRobotsTxt = options.honorRobotsTxt ?? false;

  const visited = new Set<string>();
  const results: ScrapeResponse[] = [];

  // BFS queue: [url, depth]
  const queue: Array<[string, number]> = [];

  function enqueueLinks(html: string, fromUrl: string, depth: number): void {
    if (depth >= maxDepth) return;
    const $ = cheerio.load(html);
    $('a[href]').each((_i, el) => {
      const href = $(el).attr('href');
      if (!href) return;
      try {
        const resolved = normalizeUrl(new URL(href, fromUrl).href);
        if (
          new URL(resolved).origin === rootOrigin &&
          !visited.has(resolved) &&
          (!honorRobotsTxt || robots.isAllowed(resolved))
        ) {
          visited.add(resolved);
          queue.push([resolved, depth + 1]);
        }
      } catch {
        // ignore invalid hrefs
      }
    });
  }

  async function processUrl(url: string): Promise<{ html: string | null; content: string }> {
    // Validate before cache lookup — ensures policy changes apply even for cached URLs
    try {
      validateUrl(url, { allowedDomains: options.allowedDomains, blockedDomains: options.blockedDomains });
    } catch (err) {
      const errorEntry: ScrapeResponse = {
        url,
        content: '',
        contentLength: 0,
        tokenEstimate: 0,
        cached: false,
        error: (err as Error).message,
      };
      results.push(errorEntry);

      return { html: null, content: '' };
    }

    const cacheKey = ScrapeCache.keyFor(url, options.schema, options.format, options.contentFilters, options.maxContentLength);
    const cachedResult = options.noCache ? null : cache.get(cacheKey);
    if (cachedResult) {
      const r = { ...cachedResult, cached: true };
      results.push(r);

      return { html: null, content: cachedResult.content };
    }

    // Polite crawl delay — skip on first page
    if (pagesFetched > 0) await sleep(crawlDelayMs);
    pagesFetched++;

    let html: string;
    try {
      html = await fetchOrRender(url, { render: options.render, ...fetchOpts });
    } catch (err) {
      const errorEntry: ScrapeResponse = {
        url,
        content: '',
        contentLength: 0,
        tokenEstimate: 0,
        cached: false,
        error: (err as Error).message,
      };
      results.push(errorEntry);

      return { html: null, content: '' };
    }

    const content = formatContent(html, options.format, cleanOpts);
    const result: ScrapeResponse = {
      url,
      content,
      contentLength: content.length,
      tokenEstimate: estimateTokens(content),
      cached: false,
    };

    if (options.schema) {
      result.extractedData = extractBySchema(content, options.schema);
    }

    if (!options.noCache) cache.set(cacheKey, result, ttlMs);
    results.push(result);

    return { html, content };
  }

  // Seed queue with root (always crawl root — it's the user's explicit request)
  const normalizedRoot = normalizeUrl(rootUrl);
  visited.add(normalizedRoot);
  queue.push([normalizedRoot, 0]);

  // Discover additional URLs from sitemap.xml before link-following
  const sitemapUrls = await discoverSitemapUrls(rootOrigin, robots.sitemapUrls, fetchOpts);
  for (const sitemapUrl of sitemapUrls) {
    const normalized = normalizeUrl(sitemapUrl);
    if (!visited.has(normalized) && (!honorRobotsTxt || robots.isAllowed(normalized))) {
      visited.add(normalized);
      queue.push([normalized, 1]); // treat sitemap URLs as depth 1
    }
  }

  // BFS with bounded concurrency
  while (queue.length > 0 && results.length < maxPages) {
    const remaining = maxPages - results.length;
    const batch = queue.splice(0, Math.min(concurrency, remaining));
    const batchResults = await Promise.all(
      batch.map(async ([url, depth]) => {
        const { html } = await processUrl(url);
        return { html, url, depth };
      }),
    );

    for (const { html, url, depth } of batchResults) {
      if (html && results.length < maxPages) {
        enqueueLinks(html, url, depth);
      }
    }
  }

  return results;
}
