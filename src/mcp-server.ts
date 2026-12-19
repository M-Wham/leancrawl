/**
 * LeanCrawl MCP Server
 *
 * Exposes LeanCrawl's scrape / batch / crawl endpoints as MCP tools
 * so any MCP-compatible client (Cursor, Windsurf, Continue, Cline, and others)
 * can call them directly.
 *
 * Usage:
 *   LEANCRAWL_URL=http://localhost:3000 \
 *   LEANCRAWL_API_KEY=your-key \
 *   node dist/mcp-server.js
 */

import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import dotenv from 'dotenv';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';

// Resolve project root from dist/mcp-server.js → parent directory
const __mcpDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(__mcpDir, '..');

// Load .env from project root if present — lets LEANCRAWL_API_KEY be omitted
// from MCP config when .env already contains API_KEY
dotenv.config({ path: join(projectRoot, '.env') });

const BASE_URL = process.env['LEANCRAWL_URL'] ?? 'http://localhost:3000';
// LEANCRAWL_API_KEY takes priority; fall back to API_KEY from .env
const API_KEY = process.env['LEANCRAWL_API_KEY'] ?? process.env['API_KEY'] ?? '';

export async function callLeanCrawl(path: string, body: unknown): Promise<unknown> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${API_KEY}`,
    },
    body: JSON.stringify(body),
  });

  const data = await res.json() as unknown;

  if (!res.ok) {
    const msg = (data as { message?: string }).message ?? res.statusText;
    throw new Error(`LeanCrawl error ${res.status}: ${msg}`);
  }

  return data;
}

/** Builds an MCP server with leancrawl's tools registered. One per HTTP request in stateless mode. */
export function createServer(): Server {
  const server = new Server(
    { name: 'leancrawl', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: 'scrape',
        description:
          'Fetch a single web page and return clean, token-efficient markdown text. ' +
          'Use this instead of raw HTML fetching — content is pre-processed to remove ' +
          'nav, ads, scripts, and boilerplate (output was 86-94% smaller than raw HTML on 3 test pages).',
        inputSchema: {
          type: 'object' as const,
          properties: {
            url: {
              type: 'string',
              description: 'The URL to scrape (must be http or https)',
            },
            schema: {
              type: 'object',
              description:
                'Optional JSON schema for structured extraction. If provided, returns extractedData field with values mapped from the page.',
              additionalProperties: true,
            },
            format: {
              type: 'string',
              enum: ['markdown', 'text', 'html', 'raw'],
              description: 'Output format: markdown (default), text (plain, lowest tokens), html (cleaned HTML), raw (original HTML)',
            },
            timeout: {
              type: 'number',
              description: 'Request timeout in seconds (default: 15, max: 120)',
              minimum: 1,
              maximum: 120,
            },
            maxRedirects: {
              type: 'number',
              description: 'Maximum redirects to follow (default: 5)',
              minimum: 0,
              maximum: 20,
            },
            userAgent: {
              type: 'string',
              description: 'Custom User-Agent header string',
            },
            render: {
              type: 'boolean',
              description: 'Use headless Chromium to render JavaScript before extracting content (requires Playwright)',
            },
            contentFilters: {
              type: 'object',
              description: 'Control which content types to include',
              properties: {
                includeTables: { type: 'boolean', description: 'Include tables in output (default: true)' },
                includeCodeBlocks: { type: 'boolean', description: 'Include code blocks in output (default: true)' },
              },
            },
            maxContentLength: {
              type: 'number',
              description: 'Truncate output at this many characters',
              minimum: 1,
            },
            cacheTtl: {
              type: 'number',
              description: 'Cache TTL in seconds (0 to disable caching for this request, default: 600)',
              minimum: 0,
            },
            noCache: {
              type: 'boolean',
              description: 'Skip cache lookup and storage for this request',
            },
          },
          required: ['url'],
        },
      },
      {
        name: 'batch_scrape',
        description:
          'Fetch multiple web pages in parallel and return clean content for each. ' +
          'Accepts 1-20 URLs. Failed URLs return an error field instead of crashing the whole batch.',
        inputSchema: {
          type: 'object' as const,
          properties: {
            urls: {
              type: 'array',
              items: { type: 'string' },
              description: 'Array of URLs to scrape (1–20)',
              minItems: 1,
              maxItems: 20,
            },
            schema: {
              type: 'object',
              description: 'Optional extraction schema applied to every page',
              additionalProperties: true,
            },
            format: {
              type: 'string',
              enum: ['markdown', 'text', 'html', 'raw'],
              description: 'Output format: markdown (default), text (plain, lowest tokens), html (cleaned HTML), raw (original HTML)',
            },
            timeout: { type: 'number', description: 'Request timeout in seconds (default: 15)', minimum: 1, maximum: 120 },
            maxRedirects: { type: 'number', description: 'Maximum redirects (default: 5)', minimum: 0, maximum: 20 },
            userAgent: { type: 'string', description: 'Custom User-Agent header string' },
            render: { type: 'boolean', description: 'Use headless Chromium to render JavaScript (requires Playwright)' },
            contentFilters: {
              type: 'object',
              properties: {
                includeTables: { type: 'boolean' },
                includeCodeBlocks: { type: 'boolean' },
              },
            },
            maxContentLength: { type: 'number', description: 'Truncate output at this many characters', minimum: 1 },
            cacheTtl: { type: 'number', description: 'Cache TTL in seconds (0 to disable)', minimum: 0 },
            noCache: { type: 'boolean', description: 'Skip cache for this request' },
          },
          required: ['urls'],
        },
      },
      {
        name: 'crawl',
        description:
          'Crawl an entire site starting from a root URL. Follows links within the same origin, ' +
          'respects robots.txt, and returns clean content for every page visited. ' +
          'Use for comprehensive site research.',
        inputSchema: {
          type: 'object' as const,
          properties: {
            url: {
              type: 'string',
              description: 'Root URL to start crawling from',
            },
            depth: {
              type: 'number',
              description: 'Maximum link-following depth (1–5, default 2)',
              minimum: 1,
              maximum: 5,
            },
            maxPages: {
              type: 'number',
              description: 'Maximum number of pages to crawl (1–50, default 10)',
              minimum: 1,
              maximum: 50,
            },
            format: {
              type: 'string',
              enum: ['markdown', 'text', 'html', 'raw'],
              description: 'Output format: markdown (default), text (plain, lowest tokens), html (cleaned HTML), raw (original HTML)',
            },
            concurrency: {
              type: 'number',
              description: 'Pages to fetch in parallel (default: 1, max: 20). Higher = faster but less polite.',
              minimum: 1,
              maximum: 20,
            },
            crawlDelay: {
              type: 'number',
              description: 'Milliseconds to wait between page fetches (default: 200)',
              minimum: 0,
            },
            timeout: { type: 'number', description: 'Request timeout per page in seconds (default: 15)', minimum: 1, maximum: 120 },
            maxRedirects: { type: 'number', description: 'Maximum redirects (default: 5)', minimum: 0, maximum: 20 },
            userAgent: { type: 'string', description: 'Custom User-Agent header string' },
            render: { type: 'boolean', description: 'Use headless Chromium to render JavaScript (requires Playwright)' },
            contentFilters: {
              type: 'object',
              properties: {
                includeTables: { type: 'boolean' },
                includeCodeBlocks: { type: 'boolean' },
              },
            },
            maxContentLength: { type: 'number', description: 'Truncate output at this many characters per page', minimum: 1 },
            cacheTtl: { type: 'number', description: 'Cache TTL in seconds per page (0 to disable)', minimum: 0 },
            noCache: { type: 'boolean', description: 'Skip cache for all pages in this crawl' },
          },
          required: ['url'],
        },
      },
      {
        name: 'search',
        description:
          'Search the web and return clean, token-efficient results. ' +
          'By default returns only titles, URLs, and snippets (~50-100 tokens per result). ' +
          'Set scrapeResults=true to also fetch and clean each result page in one call. ' +
          'Requires SEARCH_BACKEND set on the LeanCrawl server (searxng, brave, or tavily).',
        inputSchema: {
          type: 'object' as const,
          properties: {
            query: {
              type: 'string',
              description: 'The search query',
            },
            maxResults: {
              type: 'number',
              description: 'Number of results to return (default: 5, max: 20)',
              minimum: 1,
              maximum: 20,
            },
            language: {
              type: 'string',
              description: 'BCP-47 language code for results, e.g. "en"',
            },
            region: {
              type: 'string',
              description: 'Country code for regional results, e.g. "US"',
            },
            scrapeResults: {
              type: 'boolean',
              description: 'Also scrape and clean each result page — higher tokens but complete content in one call',
            },
            format: {
              type: 'string',
              enum: ['markdown', 'text', 'html', 'raw'],
              description: 'Output format for scraped content (only used with scrapeResults=true, default: markdown)',
            },
            timeout: { type: 'number', description: 'Timeout per page in seconds (default: 15)', minimum: 1, maximum: 120 },
            render: { type: 'boolean', description: 'Use headless Chromium to render JavaScript (requires Playwright)' },
            maxContentLength: { type: 'number', description: 'Truncate scraped content at this many characters', minimum: 1 },
            noCache: { type: 'boolean', description: 'Skip cache for this request' },
          },
          required: ['query'],
        },
      },
    ],
  }));

  const TOOL_PATHS: Record<string, string> = {
    scrape: '/scrape',
    batch_scrape: '/batch',
    crawl: '/crawl',
    search: '/search',
  };

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    try {
      const path = TOOL_PATHS[name];
      if (!path) {
        return {
          content: [{ type: 'text' as const, text: `Unknown tool: ${name}` }],
          isError: true,
        };
      }
      const result = await callLeanCrawl(path, args);

      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: (err as Error).message }],
        isError: true,
      };
    }
  });

  return server;
}

const server = createServer();

export { server };

// Auto-connect when run directly (not imported by tests)
const scriptPath = process.argv[1] ?? '';
if (scriptPath.includes('mcp-server')) {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
