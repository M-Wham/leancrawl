# LeanCrawl

> **Archived. No support.** This was a personal learning project. It is not maintained,
> issues and pull requests are not monitored, and no fixes (security or otherwise) will be
> released. It is published as-is under the MIT license for anyone who wants to read or
> fork it.

A small self-hosted web scraper that turns web pages into clean markdown for AI agents.
You send it a URL; it fetches the page with curl, strips navigation, ads, scripts and other
boilerplate with Cheerio, and returns markdown plus a rough token estimate. It exposes a
REST API and an MCP server.

[Jina Reader](https://jina.ai/reader/) (`https://r.jina.ai/<url>`) does
the core job of this project for free, with no setup. If you just need a web page as
markdown, use that. LeanCrawl is only interesting if you want to self-host, keep the URLs
you fetch off third-party servers, or read a small TypeScript codebase that does the same
thing.

---

## What it does

- `POST /scrape`: one URL to clean markdown, text, HTML or raw HTML
- `POST /batch`: up to 20 URLs in parallel
- `POST /crawl`: same-origin breadth-first crawl (up to depth 5, 50 pages), seeded from `sitemap.xml`
- `POST /search`: web search through SearXNG, Brave or Tavily, optionally scraping each result
- `GET /health`: liveness check, no auth
- MCP server exposing `scrape`, `batch_scrape`, `crawl` and `search` tools
- In-memory cache, SSRF guard (with [known gaps](SECURITY.md#ssrf-protection-and-its-known-gaps)),
  domain allow/block lists, optional proxy, optional Playwright rendering for JS-heavy pages

Built with Node.js, TypeScript, Express, Cheerio, Zod, the MCP SDK and vitest.

---

## Quick start

Requirements: Node.js 20+, npm, and `curl` on your PATH.

```bash
git clone https://github.com/M-Wham/leancrawl.git
cd leancrawl
npm install

cp .env.example .env
# Edit .env and set API_KEY to a long random string

npm run build
npm start
```

Then:

```bash
curl http://localhost:3000/health

curl -s -X POST http://localhost:3000/scrape \
  -H "Authorization: Bearer your-api-key" \
  -H "Content-Type: application/json" \
  -d '{"url": "https://en.wikipedia.org/wiki/Web_scraping"}' | jq '{tokenEstimate, contentLength}'
```

---

## Docker

```bash
cp .env.example .env   # set API_KEY
docker compose up -d
```

The image is based on `node:22-alpine` and does **not** include a browser, so
`"render": true` returns `501`. To enable rendering, switch the base image to
`node:22-slim` and add `RUN npx playwright install --with-deps chromium` (see the comment
at the top of the `Dockerfile`).

To also run a local SearXNG instance for `/search`:

```bash
docker compose --profile search up -d
# then in .env: SEARCH_BACKEND=searxng and SEARCH_SEARXNG_URL=http://searxng:8080
```

---

## API

All endpoints except `/health` need `Authorization: Bearer <API_KEY>`.

### POST /scrape

```json
{ "url": "https://example.com", "format": "markdown" }
```

Returns `{ url, content, contentLength, tokenEstimate, cached, extractedData? }`.

### POST /batch

```json
{ "urls": ["https://example.com", "https://example.com/about"], "format": "text" }
```

1 to 20 URLs. Failed URLs get an `error` field instead of failing the batch. Returns
`{ results, totalTokenEstimate }`.

### POST /crawl

```json
{ "url": "https://example.com", "depth": 2, "maxPages": 10, "honorRobotsTxt": true }
```

Same origin only. `depth` 1 to 5 (default 2), `maxPages` 1 to 50 (default 10),
`concurrency` 1 to 20 (default 1), `crawlDelay` in ms (default 200).
**`robots.txt` is ignored unless `honorRobotsTxt` is `true`.** Returns
`{ rootUrl, pages, totalTokenEstimate }`.

### POST /search

```json
{ "query": "TypeScript web scraping", "maxResults": 5, "scrapeResults": false }
```

Returns `501` unless a search backend is configured. With `scrapeResults: true`, each
result page is also fetched and cleaned.

### Common options (scrape, batch, crawl, search)

| Option | Default | Description |
|---|---|---|
| `format` | `markdown` | `markdown`, `text`, `html` or `raw` |
| `timeout` | `15` | Per-request timeout in seconds (1 to 120) |
| `maxRedirects` | `5` | Redirects to follow (0 to 20) |
| `userAgent` | `LeanCrawl/0.1.0 ...` | User-Agent header to send |
| `render` | `false` | Render with headless Chromium (needs Playwright) |
| `contentFilters` | | `{ includeTables, includeCodeBlocks }` |
| `maxContentLength` | | Truncate output at N characters |
| `cacheTtl` | `600` | Cache TTL in seconds (0 disables caching) |
| `noCache` | `false` | Skip the cache for this request |
| `schema` | | Simple rule-based field extraction (not on `/search`); see [SETUP.md](docs/SETUP.md) |

---

## MCP tools

`src/mcp-server.ts` is a thin stdio bridge that calls the HTTP API. Keep the HTTP server
running (`npm start`), then add this to your MCP client's config:

```json
{
  "mcpServers": {
    "leancrawl": {
      "type": "stdio",
      "command": "node",
      "args": ["dist/mcp-server.js"],
      "cwd": "/absolute/path/to/leancrawl"
    }
  }
}
```

The bridge reads `API_KEY` from the project's `.env`. Set `LEANCRAWL_URL` or
`LEANCRAWL_API_KEY` in an `env` block to point it at another server or key.

### Over HTTP

For clients that cannot spawn a local process, `src/mcp-http.ts` serves the same tools
over Streamable HTTP (stateless) at `POST /mcp`:

```bash
MCP_AUTH_TOKEN=long-random-secret npm run mcp:http   # or: npm run build && npm run start:mcp:http
```

Clients send `Authorization: Bearer <MCP_AUTH_TOKEN>`. It listens on
`http://127.0.0.1:3001/mcp` by default; `MCP_HTTP_HOST`, `MCP_HTTP_PORT` and
`MCP_ALLOWED_HOSTS` change that (see `.env.example`). Read
[Security and responsible use](#security-and-responsible-use) before exposing it beyond
localhost.

| Tool | Calls |
|---|---|
| `scrape` | `POST /scrape` |
| `batch_scrape` | `POST /batch` |
| `crawl` | `POST /crawl` |
| `search` | `POST /search` |

Clients without MCP can call the REST API directly as a function/tool; see
[SETUP.md](docs/SETUP.md#step-4-alternative-connect-via-http-function-calling).

---

## Configuration

All settings come from environment variables (`.env`). See [.env.example](.env.example).

| Variable | Default | Description |
|---|---|---|
| `API_KEY` | (required) | Bearer token for all endpoints except `/health` |
| `PORT` | `3000` | HTTP port |
| `PROXY_URL` | | Proxy for all fetches, e.g. `socks5://host:1080` or `http://host:8080` |
| `ALLOWED_DOMAINS` | | Comma-separated allowlist; if set, only these domains can be fetched |
| `BLOCKED_DOMAINS` | | Comma-separated blocklist |
| `SEARCH_BACKEND` | `none` | `searxng`, `brave`, `tavily` or `none` |
| `SEARCH_SEARXNG_URL` | `http://localhost:8080` | SearXNG instance URL |
| `SEARCH_PROXY_URL` | | Proxy for SearXNG requests only |
| `BRAVE_API_KEY` | | Needed for `SEARCH_BACKEND=brave` |
| `TAVILY_API_KEY` | | Needed for `SEARCH_BACKEND=tavily` |
| `LEANCRAWL_URL` | `http://localhost:3000` | MCP bridge: server to call |
| `LEANCRAWL_API_KEY` | `API_KEY` | MCP bridge: key to send |

Fixed limits: 60 requests/minute per client IP, in-memory cache of 500 entries, 1 MB
request body. For JS rendering outside Docker, run `npm install playwright` and
`npx playwright install chromium`.

---

## Benchmark

**LeanCrawl output was 86–94% smaller than raw HTML on 3 test pages** (character-count
estimate, chars/4, not a real tokenizer). Run on 2026-05-05:

| Page | Raw HTML (chars) | LeanCrawl (chars) | Smaller by |
|---|---|---|---|
| en.wikipedia.org/wiki/Web_scraping | 165,603 | 22,328 | 86% |
| expressjs.com/en/guide/routing.html | 82,840 | 10,974 | 87% |
| developer.mozilla.org/en-US/docs/Web/HTTP/Status | 220,143 | 13,649 | 94% |

Three pages is a small sample, and character counts are only a proxy for tokens. See
[docs/benchmark-results.md](docs/benchmark-results.md) for the full tables (including Jina
Reader and Firecrawl) and method notes.

To reproduce, start the server and run:

```bash
LEANCRAWL_API_KEY=your-api-key npm run benchmark
# or with your own URLs
LEANCRAWL_API_KEY=your-api-key npm run benchmark -- https://example.com/a https://example.com/b
```

[`tools/benchmark.ts`](tools/benchmark.ts) fetches each URL raw, through LeanCrawl and
through Jina Reader, and prints character counts, chars/4 estimates and the reduction.
Pages change over time, so your numbers will differ.

---

## Security and responsible use

Read [SECURITY.md](SECURITY.md) before running this anywhere but your own machine. In short:
respect `robots.txt` and site terms, keep request rates low, do not use it for abusive
scraping, do not expose it to the internet, and know that the SSRF guard has gaps
(redirects and `render: true` are not fully checked).

---

## Development

```bash
npm run dev      # watch mode
npm test         # vitest
npm run lint     # eslint
npm run build    # compile to dist/
```

More detail: [docs/SETUP.md](docs/SETUP.md) (full setup and API reference) and
[docs/comparison.md](docs/comparison.md) (how it compares with raw HTML, Jina Reader and
Firecrawl).

---

## License

[MIT](LICENSE)
