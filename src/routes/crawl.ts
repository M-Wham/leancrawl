import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { validate, CrawlSchema } from '../middleware/validate.js';
import { crawlSite } from '../services/crawler.js';
import type { CrawlRequest, CrawlResponse, AppConfig } from '../types/index.js';

const router = Router();

router.post('/', validate(CrawlSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const {
      url, depth, maxPages, schema, format,
      timeout, maxRedirects, userAgent, render,
      concurrency, crawlDelay,
      contentFilters, maxContentLength,
      cacheTtl, noCache,
      honorRobotsTxt,
    } = req.body as CrawlRequest;
    const config = req.app.get('config') as AppConfig | undefined;

    const crawlOptions = {
      depth,
      maxPages,
      schema,
      format,
      proxyUrl: config?.proxyUrl,
      allowedDomains: config?.allowedDomains,
      blockedDomains: config?.blockedDomains,
      timeout,
      maxRedirects,
      userAgent,
      render,
      concurrency,
      crawlDelay,
      contentFilters,
      maxContentLength,
      cacheTtl,
      noCache,
      honorRobotsTxt,
    };

    const pages = await crawlSite(url, crawlOptions);

    const body: CrawlResponse = {
      rootUrl: url,
      pages,
      totalTokenEstimate: pages.reduce((sum, p) => sum + p.tokenEstimate, 0),
    };

    res.json(body);
  } catch (err) {
    next(err);
  }
});

export default router;
