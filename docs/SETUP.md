# LeanCrawl setup and usage guide

LeanCrawl is a local web scraping server that sits between your AI and the internet.
Instead of your AI receiving raw HTML, LeanCrawl strips it down to clean markdown and
returns only the actual content. On 3 test pages the output was 86–94% smaller than raw
HTML (character-count estimate, chars/4, not a real tokenizer). See
[benchmark-results.md](./benchmark-results.md) for the URLs and method.

---

## What you need before starting

- Node.js 20 or higher (`node --version` to check)
- npm (comes with Node)
- `curl` on your PATH (LeanCrawl uses it to fetch pages)
- Dependencies installed: `npm install`

---

## Step 1: Create your environment file

Copy the example and set your API key. This key protects the server:
anything calling LeanCrawl must send it in every request.

```bash
cp .env.example .env
```

Open `.env` and set a key. Any value works; pick something long and random:

```
PORT=3000
API_KEY=your-api-key-here
```

The key you set here must match everywhere: the MCP config, the benchmark script,
and any direct API calls you make.

---

## Step 2: Build the TypeScript

```bash
npm run build
```

This compiles `src/` into `dist/`. You only need to do this once, or after changing
source files.

---

## Step 3: Start the server

```bash
npm start
```

You should see:

```
LeanCrawl running on port 3000
```

followed by a warning if `PROXY_URL` is not set.

Confirm it's working:

```bash
curl http://localhost:3000/health
```

Expected response:

```json
{"status":"ok","uptime":3,"version":"0.1.0","proxyConfigured":false}
```

The server must be running whenever you use LeanCrawl from your AI client, the
benchmark script, or direct curl calls. Keep this terminal open.

---

## Step 4: Connect to your AI

Most MCP-compatible clients (Cursor, Windsurf, Continue, Cline) read an
`.mcp.json` file and automatically start the MCP server, connecting your AI to your
running LeanCrawl server. Check your client's docs for the exact config file location.

### 4a: Configure .mcp.json

The MCP server automatically reads your `.env` file, so you don't need to repeat the
API key in `.mcp.json`. Only `cwd` (the path to this project) is required:

```json
{
  "mcpServers": {
    "leancrawl": {
      "type": "stdio",
      "command": "node",
      "args": ["dist/mcp-server.js"],
      "cwd": "/path/to/leancrawl"
    }
  }
}
```

If you want to override the server URL (e.g. LeanCrawl is running on another machine),
add `LEANCRAWL_URL` to the `env` block. `LEANCRAWL_API_KEY` can also be set here to
override the key from `.env`, but it's not needed for a standard local install.

### 4b: Use globally (optional)

To make LeanCrawl available in all projects, not just this folder, add the same
entry to your client's global MCP config. The `cwd` field is what tells the MCP server
where to find your `.env`. Global config paths by client:

- **Cursor**: `~/.cursor/mcp.json`
- **Windsurf**: `~/.codeium/windsurf/mcp_config.json`
- **Continue**: `~/.continue/config.json` (under `mcpServers`)

```json
{
  "mcpServers": {
    "leancrawl": {
      "type": "stdio",
      "command": "node",
      "args": ["dist/mcp-server.js"],
      "cwd": "/path/to/leancrawl"
    }
  }
}
```

### 4c: Restart your AI client

Most clients only read MCP config at startup. Close and reopen your client after
editing the config file.

### 4d: Verify the tools are available

Ask your AI: "What MCP tools do you have available?"

It should list: `scrape`, `batch_scrape`, `crawl`, `search`

### How the MCP connection works

There are two separate processes running:

```
Your AI client
  └── MCP client (built into the AI client)
        └── starts: node dist/mcp-server.js   ← thin stdio bridge
              └── makes HTTP calls to: http://localhost:3000   ← LeanCrawl API
```

Your AI client manages the MCP server process automatically. You only need to keep the
LeanCrawl API server running yourself (`npm start`).

---

## Step 4 (alternative): Connect via HTTP function calling

If your AI framework doesn't support MCP, LeanCrawl is a plain REST API. Define a
tool in your framework that calls the HTTP endpoint directly.

**Tool definition (OpenAI / Gemini format):**

```json
{
  "type": "function",
  "function": {
    "name": "scrape",
    "description": "Fetch a web page and return clean markdown.",
    "parameters": {
      "type": "object",
      "properties": {
        "url":    { "type": "string" },
        "format": { "type": "string", "enum": ["markdown", "text"] }
      },
      "required": ["url"]
    }
  }
}
```

Tool implementation, called when the AI invokes `scrape`:

```bash
curl -s -X POST http://localhost:3000/scrape \
  -H "Authorization: Bearer your-api-key" \
  -H "Content-Type: application/json" \
  -d '{"url": "<url>", "format": "markdown"}'
```

Return the `content` field from the response back to the AI. The same pattern applies
to `/batch`, `/crawl`, and `/search`.

---

## Using the API directly

If you want to test endpoints without going through your AI client, here are the curl commands.

### Scrape a single page

```bash
curl -s -X POST http://localhost:3000/scrape \
  -H "Authorization: Bearer your-api-key" \
  -H "Content-Type: application/json" \
  -d '{"url": "https://expressjs.com/en/guide/routing.html"}' | jq '{tokenEstimate, contentLength, cached}'
```

### Scrape with structured extraction

Pass a schema and LeanCrawl will try to pull out specific fields. Extraction is simple
and rule-based: for each schema key it looks for a line of the cleaned content that
contains the key (or the field's `description`) and takes the text after a `:` or dash.
Fields it cannot find come back as `null`. It works on "Label: value" style pages and
not much else.

```bash
curl -s -X POST http://localhost:3000/scrape \
  -H "Authorization: Bearer your-api-key" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://en.wikipedia.org/wiki/Web_scraping",
    "schema": {"title": {}, "summary": {}, "firstMentionedYear": {}}
  }' | jq '.extractedData'
```

### Scrape multiple pages in one call

```bash
curl -s -X POST http://localhost:3000/batch \
  -H "Authorization: Bearer your-api-key" \
  -H "Content-Type: application/json" \
  -d '{
    "urls": [
      "https://expressjs.com",
      "https://nodejs.org",
      "https://www.typescriptlang.org"
    ]
  }' | jq '.totalTokenEstimate'
```

### Crawl an entire site

```bash
curl -s -X POST http://localhost:3000/crawl \
  -H "Authorization: Bearer your-api-key" \
  -H "Content-Type: application/json" \
  -d '{"url": "https://expressjs.com", "depth": 2, "maxPages": 5}' \
  | jq '{rootUrl, pageCount: (.pages | length), totalTokenEstimate}'
```

---

## Web search

LeanCrawl's `/search` endpoint is disabled by default. You choose a backend during setup.
Three options are supported:

### Option A: SearXNG (private, no API key)

SearXNG is a self-hosted search engine, so queries never leave your infrastructure.
`SEARCH_SEARXNG_URL` can point at **any** SearXNG instance: the bundled one, an
existing one on your network, or one running on a remote server.

**Already have SearXNG running?** Just set the vars and skip to step 3:

```
SEARCH_BACKEND=searxng
SEARCH_SEARXNG_URL=http://your-searxng-host:8080
```

**Don't have SearXNG yet?** Start the bundled instance:

1. Start SearXNG alongside LeanCrawl:

```bash
docker compose --profile search up -d
```

2. Add to `.env`:

```
SEARCH_BACKEND=searxng
SEARCH_SEARXNG_URL=http://searxng:8080
```

If running LeanCrawl outside Docker, use `SEARCH_SEARXNG_URL=http://localhost:8080` instead.

3. Verify SearXNG is reachable:

```bash
curl -s "http://localhost:8080/search?q=test&format=json" | jq '.results[0].title'
```

### Option B: Brave Search API

Paid API. Get a key at `https://brave.com/search/api/` then add to `.env`:

```
SEARCH_BACKEND=brave
BRAVE_API_KEY=your-key-here
```

### Option C: Tavily API

Paid API. Get a key at `https://tavily.com/` then add to `.env`:

```
SEARCH_BACKEND=tavily
TAVILY_API_KEY=your-key-here
```

### Testing search

Once configured and the server is running:

```bash
# Metadata-only (very low tokens)
curl -s -X POST http://localhost:3000/search \
  -H "Authorization: Bearer your-api-key" \
  -H "Content-Type: application/json" \
  -d '{"query": "TypeScript web scraping"}' | jq '{query, tokenEstimate, results: [.results[] | {title, url}]}'

# With full page content
curl -s -X POST http://localhost:3000/search \
  -H "Authorization: Bearer your-api-key" \
  -H "Content-Type: application/json" \
  -d '{"query": "TypeScript web scraping", "scrapeResults": true, "maxResults": 3}' \
  | jq '{tokenEstimate, results: [.results[] | {title, tokenEstimate}]}'
```

### Telling your AI to use search

> "When you need to find information on the web, use the `search` tool.
> Use metadata-only mode first to see what results are available, then call
> `scrape` on the URLs that look most relevant."

---

## Routing traffic through a proxy

LeanCrawl supports three levels of proxy configuration. Pick the one that matches your use case.

---

### Level 1: No proxy (default)

No configuration needed. All requests go direct.

---

### Level 2: Static proxy

Set `PROXY_URL` in your `.env` and restart the server. Every scrape, batch, and crawl
request automatically uses this proxy.

```env
# SOCKS5 (recommended — most residential/datacenter providers)
PROXY_URL=socks5://username:password@proxy.example.com:1080

# HTTP proxy
PROXY_URL=http://proxy.example.com:8080

# Local proxy (e.g. SSH tunnel or Tor)
PROXY_URL=socks5://127.0.0.1:1080
```

**Provider-managed rotation**: Most proxy providers (Bright Data, Webshare, Oxylabs, etc.)
handle IP rotation server-side. A single `PROXY_URL` with your credentials is all you need;
the provider rotates the exit IP automatically on each connection.

LeanCrawl passes the URL directly to curl. Any rotation or session control built into your
provider's URL format is applied transparently.

**Verifying the proxy**: After setting `PROXY_URL` and restarting, scrape an IP-echo service:

```bash
curl -s -X POST http://localhost:3000/scrape \
  -H "Authorization: Bearer your-api-key" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://api.ipify.org?format=json"}' | jq .content
```

The IP should match your proxy's exit IP, not your local machine.

---

Per-request proxies and runtime proxy pools are not supported. To rotate exit IPs,
use a provider that rotates server-side behind a single `PROXY_URL`.

---

### Supported protocols

SOCKS5 and HTTP/HTTPS are documented and tested. LeanCrawl passes the proxy URL directly
to curl, so any protocol curl supports will work.

### What happens if a proxy is unreachable?

The request fails immediately with a `502` or `504` error. LeanCrawl does not silently
fall back to a direct connection. If you configured a proxy, the request uses it or fails.

---

## Telling your AI to use LeanCrawl

Once connected, give your AI this instruction in your system prompt or at the start of
any research session:

> "When you need to read a web page, use the `scrape` tool. LeanCrawl is running
> locally and returns pre-cleaned content at a fraction of the token cost."

Or for site-wide research:

> "Use the `crawl` tool on that site — it will follow links and return clean content
> for every page."

The AI will call the tool, receive clean markdown, and reason over it directly. Raw
HTML never enters the context window.

---

## API reference

### Shared optional parameters (scrape, batch, crawl)

| Field | Type | Default | Description |
|---|---|---|---|
| `format` | string | `markdown` | Output format: `markdown`, `text`, `html`, `raw` |
| `timeout` | number | `15` | Request timeout in seconds (1–120) |
| `maxRedirects` | number | `5` | Max redirects to follow (0–20) |
| `userAgent` | string | `LeanCrawl/0.1.0` | Custom User-Agent header |
| `render` | boolean | `false` | Use headless Chromium for JS-rendered pages (requires Playwright) |
| `contentFilters` | object | — | `{ includeTables: bool, includeCodeBlocks: bool }` |
| `maxContentLength` | number | unlimited | Truncate output at this many characters |
| `cacheTtl` | number | `600` | Cache TTL in seconds (0 disables caching for this request) |
| `noCache` | boolean | `false` | Skip cache read and write for this request |

### POST /scrape

| Field | Type | Required | Description |
|---|---|---|---|
| `url` | string | yes | Page to scrape (must be http/https) |
| `schema` | object | no | JSON schema for structured extraction |
| + shared params | | no | See table above |

Response: `{ url, content, contentLength, tokenEstimate, cached, extractedData? }`

### POST /batch

| Field | Type | Required | Description |
|---|---|---|---|
| `urls` | string[] | yes | 1–20 URLs to scrape in parallel |
| `schema` | object | no | Applied to every page |
| + shared params | | no | See table above |

Duplicate URLs are fetched once. Failed URLs include an `error` field instead of crashing
the batch. Response: `{ results: ScrapeResponse[], totalTokenEstimate }`.

### POST /crawl

| Field | Type | Required | Description |
|---|---|---|---|
| `url` | string | yes | Root URL to start from |
| `depth` | number | no | Max link depth (1–5, default 2) |
| `maxPages` | number | no | Max pages to crawl (1–50, default 10) |
| `concurrency` | number | no | Pages to fetch in parallel (1–20, default 1) |
| `crawlDelay` | number | no | Ms between page fetches (default 200) |
| `honorRobotsTxt` | boolean | no | Enforce `robots.txt` Disallow rules (default `false`) |
| + shared params | | no | See table above |

Crawls within the same origin only. `robots.txt` is **ignored unless you pass
`honorRobotsTxt: true`** (see [SECURITY.md](../SECURITY.md)). Seeds from `sitemap.xml`
when available. Response: `{ rootUrl, pages: ScrapeResponse[], totalTokenEstimate }`.

### POST /search

Disabled unless `SEARCH_BACKEND` is set in `.env`. Returns 501 if not configured.

| Field | Type | Default | Description |
|---|---|---|---|
| `query` | string | — | Search query (1–500 chars) |
| `maxResults` | number | `5` | Number of results (1–20) |
| `language` | string | — | BCP-47 language code, e.g. `en` |
| `region` | string | — | Country code, e.g. `US` |
| `scrapeResults` | boolean | `false` | Also fetch and clean each result page |
| + shared params | | — | `format`, `timeout`, `render`, `maxContentLength`, etc. |

Response: `{ query, results: [{ title, url, snippet, content?, tokenEstimate? }], tokenEstimate, cached }`

Cache TTL for search defaults to 1 hour (vs 10 min for scrape).

### GET /health

No auth required. Returns `{"status":"ok","uptime":<seconds>,"version":"0.1.0","proxyConfigured":<bool>}`.
Use this to confirm the server is running and whether a proxy is active.

---

## Limits and behaviour

| Limit | Value |
|---|---|
| Rate limit | 60 requests/minute per IP |
| Max batch size | 20 URLs |
| Max crawl depth | 5 |
| Max crawl pages | 50 |
| Max crawl concurrency | 20 |
| Default cache TTL | 10 minutes |
| Max cache entries | 500 (memory backend) |
| Schema size | 10 KB max |
| Default request timeout | 15 seconds per page |
| SSRF protection | Blocks private IPs (192.168.x.x, 10.x.x.x, localhost, etc.) on the first request; see [SECURITY.md](../SECURITY.md) for known gaps |

The cache is in-memory only and resets on server restart.

---

## Environment variable reference

All configuration is via `.env`. Full list:

| Variable | Required | Default | Description |
|---|---|---|---|
| `API_KEY` | yes | — | Auth key — every request must send this as `Bearer` token |
| `PORT` | no | `3000` | HTTP port the server listens on |
| `PROXY_URL` | no | — | Outbound proxy for all scrape traffic (`socks5://`, `http://`) |
| `ALLOWED_DOMAINS` | no | — | Comma-separated allowlist — only these domains reachable if set |
| `BLOCKED_DOMAINS` | no | — | Comma-separated blocklist — always enforced |
| `SEARCH_BACKEND` | no | `none` | `searxng`, `brave`, `tavily`, or `none` — `/search` disabled if `none` |
| `SEARCH_SEARXNG_URL` | no | `http://localhost:8080` | URL of any SearXNG instance |
| `SEARCH_PROXY_URL` | no | — | Proxy for SearXNG requests only |
| `BRAVE_API_KEY` | no | — | Brave Search API key (required if `SEARCH_BACKEND=brave`) |
| `TAVILY_API_KEY` | no | — | Tavily API key (required if `SEARCH_BACKEND=tavily`) |
| `LEANCRAWL_URL` | no | `http://localhost:3000` | MCP server override — set if LeanCrawl runs on a remote host |
| `LEANCRAWL_API_KEY` | no | — | MCP server key override — falls back to `API_KEY` if not set |

---

## Troubleshooting

**`npm start` fails with "API_KEY environment variable is required"**
→ You haven't created `.env` yet. Run: `cp .env.example .env` then set `API_KEY`.

**curl returns 401**
→ The key in your request doesn't match `API_KEY` in `.env`. Check both.

**curl returns 400 for a valid URL**
→ The URL may be a private/local address (SSRF protection blocks these).

**MCP tools not showing in your AI client**
→ Check that your MCP config has the correct `cwd` and API key, the server is running
on port 3000, and you've restarted your client since editing the config.

**"LeanCrawl server not reachable" from the benchmark script**
→ The API server isn't running. Start it with `npm start` in a separate terminal.

**`render: true` returns a 501 error**
→ Playwright isn't installed. Run: `npm install playwright && npx playwright install chromium`

**npm run build fails**
→ Run `npm install` first, then `npm run build`.
