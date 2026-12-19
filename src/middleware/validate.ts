import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';

const SchemaField = z.record(z.string(), z.unknown()).refine(
  s => JSON.stringify(s).length <= 10_000,
  { message: 'schema must not exceed 10KB serialized' },
).optional();

const FormatField = z.enum(['markdown', 'text', 'html', 'raw']).optional();

const ContentFiltersField = z.object({
  includeTables: z.boolean().optional(),
  includeCodeBlocks: z.boolean().optional(),
}).optional();

// Shared optional control fields applied to scrape, batch, and crawl
const ScrapeControls = {
  format: FormatField,
  timeout: z.number().int().min(1).max(120).optional(),
  maxRedirects: z.number().int().min(0).max(20).optional(),
  userAgent: z.string().max(256).optional(),
  render: z.boolean().optional(),
  contentFilters: ContentFiltersField,
  maxContentLength: z.number().int().min(1).optional(),
  cacheTtl: z.number().int().min(0).optional(),
  noCache: z.boolean().optional(),
};

export const ScrapeSchema = z.object({
  url: z.string().url(),
  schema: SchemaField,
  ...ScrapeControls,
});

export const BatchSchema = z.object({
  urls: z.array(z.string().url()).min(1).max(20),
  schema: SchemaField,
  ...ScrapeControls,
});

export const CrawlSchema = z.object({
  url: z.string().url(),
  depth: z.number().int().min(1).max(5).optional(),
  maxPages: z.number().int().min(1).max(50).optional(),
  schema: SchemaField,
  concurrency: z.number().int().min(1).max(20).optional(),
  crawlDelay: z.number().int().min(0).optional(),
  honorRobotsTxt: z.boolean().optional(),
  ...ScrapeControls,
});

export const SearchSchema = z.object({
  query: z.string().min(1).max(500),
  maxResults: z.number().int().min(1).max(20).optional(),
  language: z.string().max(10).optional(),
  region: z.string().max(5).optional(),
  scrapeResults: z.boolean().optional(),
  ...ScrapeControls,
});

export function validate<T>(schema: z.ZodSchema<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      res.status(400).json({
        error: 'Validation Error',
        message: result.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; '),
        statusCode: 400,
      });
      return;
    }
    req.body = result.data;
    next();
  };
}
