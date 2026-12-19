import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { validateUrl } from '../services/scraper.js';
import { fetchOrRender } from '../services/fetch.js';
import { formatContent } from '../services/cleaner.js';
import { extractBySchema } from '../services/extractor.js';
import { estimateTokens } from '../utils/tokenCount.js';
import { cache, ScrapeCache } from '../services/cache/index.js';
import { validate, ScrapeSchema } from '../middleware/validate.js';
import type { ScrapeRequest, ScrapeResponse, AppConfig } from '../types/index.js';

const router = Router();

router.post('/', validate(ScrapeSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const {
      url, schema, format,
      timeout, maxRedirects, userAgent, render,
      contentFilters, maxContentLength,
      cacheTtl, noCache,
    } = req.body as ScrapeRequest;
    const config = (req.app.get('config') as AppConfig | undefined);

    validateUrl(url, { allowedDomains: config?.allowedDomains, blockedDomains: config?.blockedDomains });
    const cacheKey = ScrapeCache.keyFor(url, schema, format, contentFilters, maxContentLength);
    const cached = noCache ? null : cache.get(cacheKey);
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }
    const html = await fetchOrRender(url, {
      render, proxyUrl: config?.proxyUrl,
      allowedDomains: config?.allowedDomains, blockedDomains: config?.blockedDomains,
      timeout, maxRedirects, userAgent,
    });
    const content = formatContent(html, format, { contentFilters, maxContentLength });

    const body: ScrapeResponse = {
      url,
      content,
      contentLength: content.length,
      tokenEstimate: estimateTokens(content),
      cached: false,
    };

    if (schema) {
      body.extractedData = extractBySchema(content, schema);
    }

    if (!noCache) {
      const ttlMs = cacheTtl !== undefined ? cacheTtl * 1000 : undefined;
      cache.set(cacheKey, body, ttlMs);
    }
    res.json(body);
  } catch (err) {
    next(err);
  }
});

export default router;
