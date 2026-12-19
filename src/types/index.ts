// Shared TypeScript types and interfaces for LeanCrawl

export type ContentFormat = 'markdown' | 'text' | 'html' | 'raw';

export interface ContentFilters {
  includeTables?: boolean;
  includeCodeBlocks?: boolean;
}

export interface ScrapeRequest {
  url: string;
  schema?: Record<string, unknown>;
  format?: ContentFormat;
  // Scraper options
  timeout?: number;
  maxRedirects?: number;
  userAgent?: string;
  render?: boolean;
  // Cleaner options
  contentFilters?: ContentFilters;
  maxContentLength?: number;
  // Cache options
  cacheTtl?: number;
  noCache?: boolean;
}

export interface ScrapeResponse {
  url: string;
  content: string;
  contentLength: number;
  tokenEstimate: number;
  cached: boolean;
  extractedData?: Record<string, unknown>;
  error?: string; // present on failed batch/crawl items
}

export interface BatchRequest {
  urls: string[];
  schema?: Record<string, unknown>;
  format?: ContentFormat;
  // Scraper options
  timeout?: number;
  maxRedirects?: number;
  userAgent?: string;
  render?: boolean;
  // Cleaner options
  contentFilters?: ContentFilters;
  maxContentLength?: number;
  // Cache options
  cacheTtl?: number;
  noCache?: boolean;
}

export interface BatchResponse {
  results: ScrapeResponse[];
  totalTokenEstimate: number;
}

export interface CrawlRequest {
  url: string;
  depth?: number;
  maxPages?: number;
  schema?: Record<string, unknown>;
  format?: ContentFormat;
  // Scraper options
  timeout?: number;
  maxRedirects?: number;
  userAgent?: string;
  render?: boolean;
  // Crawler options
  concurrency?: number;
  crawlDelay?: number;
  // Cleaner options
  contentFilters?: ContentFilters;
  maxContentLength?: number;
  // Cache options
  cacheTtl?: number;
  noCache?: boolean;
  /** When true, disallow rules in robots.txt are enforced. Default: false */
  honorRobotsTxt?: boolean;
}

export interface CrawlResponse {
  rootUrl: string;
  pages: ScrapeResponse[];
  totalTokenEstimate: number;
}

export interface SearchRequest {
  query: string;
  maxResults?: number;
  language?: string;
  region?: string;
  scrapeResults?: boolean;
  // Scrape controls (used when scrapeResults=true)
  format?: ContentFormat;
  timeout?: number;
  maxRedirects?: number;
  userAgent?: string;
  render?: boolean;
  contentFilters?: ContentFilters;
  maxContentLength?: number;
  cacheTtl?: number;
  noCache?: boolean;
}

export interface SearchResultItem {
  title: string;
  url: string;
  snippet: string;
  // Present only when scrapeResults=true
  content?: string;
  contentLength?: number;
  tokenEstimate?: number;
  error?: string;
}

export interface SearchResponse {
  query: string;
  results: SearchResultItem[];
  tokenEstimate: number;
  cached: boolean;
}

export interface HealthResponse {
  status: 'ok';
  uptime: number;
  version: string;
  proxyConfigured: boolean;
}

export interface AppConfig {
  port: number;
  apiKey: string;
  /** Optional proxy URL for all outbound scrape requests, e.g. socks5://host:1080 */
  proxyUrl?: string;
  /** If set, only these domains may be fetched (comma-separated in env) */
  allowedDomains?: string[];
  /** Domains that are always blocked (comma-separated in env) */
  blockedDomains?: string[];
}

export interface ErrorResponse {
  error: string;
  message: string;
  statusCode: number;
}
