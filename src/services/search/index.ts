// Search backend factory — reads SEARCH_BACKEND env var at module load time.
//
// Env vars:
//   SEARCH_BACKEND       — 'searxng' | 'brave' | 'tavily' | 'none'
//                          Unset = search disabled (/search returns 501 with instructions)
//   SEARCH_SEARXNG_URL   — SearXNG base URL (required for searxng backend)
//                          Default: http://localhost:8080
//   SEARCH_PROXY_URL     — Optional proxy for SearXNG requests only
//   BRAVE_API_KEY        — Required for brave backend
//   TAVILY_API_KEY       — Required for tavily backend

export type { SearchBackend, SearchResult, SearchOptions } from './backend.js';

import type { SearchBackend } from './backend.js';
import { SearXNGBackend } from './searxng.js';
import { BraveBackend } from './brave.js';
import { TavilyBackend } from './tavily.js';

function createSearchBackend(): SearchBackend | null {
  const backend = process.env['SEARCH_BACKEND'];

  if (!backend || backend === 'none') {
    return null; // search disabled — /search returns 501 with instructions
  }

  if (backend === 'searxng') {
    const url = process.env['SEARCH_SEARXNG_URL'] ?? 'http://localhost:8080';
    const proxyUrl = process.env['SEARCH_PROXY_URL'];

    if (proxyUrl) {
      process.stderr.write(`[leancrawl] SEARCH: routing via proxy ${proxyUrl}\n`);
    }

    return new SearXNGBackend(url, proxyUrl);
  }

  if (backend === 'brave') {
    const apiKey = process.env['BRAVE_API_KEY'];
    if (!apiKey) {
      process.stderr.write('[leancrawl] SEARCH: SEARCH_BACKEND=brave but BRAVE_API_KEY not set — search disabled.\n');
      return null;
    }
    return new BraveBackend(apiKey);
  }

  if (backend === 'tavily') {
    const apiKey = process.env['TAVILY_API_KEY'];
    if (!apiKey) {
      process.stderr.write('[leancrawl] SEARCH: SEARCH_BACKEND=tavily but TAVILY_API_KEY not set — search disabled.\n');
      return null;
    }
    return new TavilyBackend(apiKey);
  }

  process.stderr.write(`[leancrawl] SEARCH: unknown SEARCH_BACKEND value '${backend}' — search disabled.\n`);
  return null;
}

export const searchBackend = createSearchBackend();
