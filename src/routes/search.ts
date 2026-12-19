import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { validateUrl } from '../services/scraper.js';
import { fetchOrRender } from '../services/fetch.js';
import { formatContent } from '../services/cleaner.js';
import { estimateTokens } from '../utils/tokenCount.js';
import { searchCache } from '../services/cache/index.js';
import { validate, SearchSchema } from '../middleware/validate.js';
import { searchBackend } from '../services/search/index.js';
import type { SearchRequest, SearchResponse, SearchResultItem, AppConfig } from '../types/index.js';

const router = Router();

const DEFAULT_SEARCH_TTL_MS = 60 * 60 * 1000; // 1 hour — search results change less often than page content

function buildCacheKey(req: SearchRequest): string {
  const parts = ['search', req.query];
  if (req.maxResults) parts.push(`n=${req.maxResults}`);
  if (req.language) parts.push(`lang=${req.language}`);
  if (req.region) parts.push(`reg=${req.region}`);
  if (req.scrapeResults) parts.push('scrape=1');
  if (req.format && req.format !== 'markdown') parts.push(req.format);
  if (req.contentFilters && Object.keys(req.contentFilters).length > 0) {
    parts.push(JSON.stringify(req.contentFilters, Object.keys(req.contentFilters).sort()));
  }
  if (req.maxContentLength !== undefined) parts.push(`max=${req.maxContentLength}`);
  return parts.join('::');
}

router.post('/', validate(SearchSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = req.body as SearchRequest;
    const {
      query,
      maxResults = 5,
      language,
      region,
      scrapeResults,
      format,
      timeout,
      maxRedirects,
      userAgent,
      render,
      contentFilters,
      maxContentLength,
      cacheTtl,
      noCache,
    } = body;
    const config = req.app.get('config') as AppConfig | undefined;

    if (!searchBackend) {
      res.status(501).json({
        error: 'Search Not Configured',
        message: 'Set SEARCH_BACKEND in .env to enable search. ' +
          'Options: searxng (self-hosted), brave (BRAVE_API_KEY), tavily (TAVILY_API_KEY). ' +
          'See docs/SETUP.md for configuration instructions.',
        statusCode: 501,
      });
      return;
    }

    // Cache lookup
    const cacheKey = buildCacheKey({ ...body, maxResults });
    const cachedResult = noCache ? null : searchCache.get(cacheKey);
    if (cachedResult) {
      res.json({ ...cachedResult, cached: true });
      return;
    }

    // Execute search
    const rawResults = await searchBackend.search(query, { maxResults, language, region });

    let results: SearchResultItem[];

    if (scrapeResults) {
      const CONCURRENCY = 5;
      const settled: PromiseSettledResult<SearchResultItem>[] = new Array(rawResults.length);
      let idx = 0;
      const worker = async (): Promise<void> => {
        while (idx < rawResults.length) {
          const i = idx++;
          const r = rawResults[i];
          try {
            validateUrl(r.url, { allowedDomains: config?.allowedDomains, blockedDomains: config?.blockedDomains });
            const html = await fetchOrRender(r.url, {
              render, proxyUrl: config?.proxyUrl,
              allowedDomains: config?.allowedDomains, blockedDomains: config?.blockedDomains,
              timeout, maxRedirects, userAgent,
            });
            const content = formatContent(html, format, { contentFilters, maxContentLength });
            settled[i] = { status: 'fulfilled', value: { title: r.title, url: r.url, snippet: r.snippet, content, contentLength: content.length, tokenEstimate: estimateTokens(content) } };
          } catch (reason) {
            settled[i] = { status: 'rejected', reason };
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, rawResults.length) }, worker));

      results = settled.map((outcome, i): SearchResultItem => {
        if (outcome.status === 'fulfilled') return outcome.value;
        return {
          title: rawResults[i].title,
          url: rawResults[i].url,
          snippet: rawResults[i].snippet,
          error: (outcome.reason as Error).message,
        };
      });
    } else {
      results = rawResults.map(r => ({
        title: r.title,
        url: r.url,
        snippet: r.snippet,
      }));
    }

    const totalTokens = results.reduce(
      (sum, r) => sum + (r.tokenEstimate ?? estimateTokens(`${r.title} ${r.snippet}`)),
      0,
    );

    const response: SearchResponse = {
      query,
      results,
      tokenEstimate: totalTokens,
      cached: false,
    };

    if (!noCache) {
      const ttlMs = cacheTtl !== undefined ? cacheTtl * 1000 : DEFAULT_SEARCH_TTL_MS;
      searchCache.set(cacheKey, response, ttlMs);
    }

    res.json(response);
  } catch (err) {
    next(err);
  }
});

export default router;
