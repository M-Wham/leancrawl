import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { validateUrl } from '../services/scraper.js';
import { fetchOrRender } from '../services/fetch.js';
import { formatContent } from '../services/cleaner.js';
import { extractBySchema } from '../services/extractor.js';
import { estimateTokens } from '../utils/tokenCount.js';
import { cache, ScrapeCache } from '../services/cache/index.js';
import { validate, BatchSchema } from '../middleware/validate.js';
import type { BatchRequest, BatchResponse, ScrapeResponse, AppConfig } from '../types/index.js';

const router = Router();

router.post('/', validate(BatchSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const {
      urls, schema, format,
      timeout, maxRedirects, userAgent, render,
      contentFilters, maxContentLength,
      cacheTtl, noCache,
    } = req.body as BatchRequest;
    const config = req.app.get('config') as AppConfig | undefined;

    // Deduplicate URLs within the batch — fetch each unique URL only once
    const uniqueUrls = [...new Set(urls)];
    const resultMap = new Map<string, ScrapeResponse>();

    const CONCURRENCY = 5;
    let idx = 0;
    const worker = async (): Promise<void> => {
      while (idx < uniqueUrls.length) {
        const url = uniqueUrls[idx++];
        try {
          validateUrl(url, { allowedDomains: config?.allowedDomains, blockedDomains: config?.blockedDomains });
          const cacheKey = ScrapeCache.keyFor(url, schema, format, contentFilters, maxContentLength);
          const cached = noCache ? null : cache.get(cacheKey);
          if (cached) {
            resultMap.set(url, { ...cached, cached: true });
            continue;
          }
          const html = await fetchOrRender(url, {
            render, proxyUrl: config?.proxyUrl,
            allowedDomains: config?.allowedDomains, blockedDomains: config?.blockedDomains,
            timeout, maxRedirects, userAgent,
          });
          const content = formatContent(html, format, { contentFilters, maxContentLength });

          const result: ScrapeResponse = {
            url,
            content,
            contentLength: content.length,
            tokenEstimate: estimateTokens(content),
            cached: false,
          };

          if (schema) {
            result.extractedData = extractBySchema(content, schema);
          }

          if (!noCache) {
            const ttlMs = cacheTtl !== undefined ? cacheTtl * 1000 : undefined;
            cache.set(cacheKey, result, ttlMs);
          }
          resultMap.set(url, result);
        } catch (err) {
          resultMap.set(url, {
            url,
            content: '',
            contentLength: 0,
            tokenEstimate: 0,
            cached: false,
            error: (err as Error).message,
          });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, uniqueUrls.length) }, worker));

    // Restore original order (including any duplicate URLs) from the input
    const responses = urls.map(url => resultMap.get(url)!);

    const body: BatchResponse = {
      results: responses,
      totalTokenEstimate: responses.reduce((sum, r) => sum + r.tokenEstimate, 0),
    };

    res.json(body);
  } catch (err) {
    next(err);
  }
});

export default router;
