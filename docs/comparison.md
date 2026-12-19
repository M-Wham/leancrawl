# Why web content costs so many tokens

## The problem

When an AI agent fetches a web page, it typically receives the raw HTML, and raw HTML
is expensive. Much of a typical news article or documentation page is noise:
navigation menus, cookie banners, footer links, inline styles, script tags, tracking
pixels, social share buttons, and hundreds of `<div>` wrappers that carry no content.

The sentences, headings, and code blocks a human would read are
a small fraction of the file. But the agent pays for every token, including the noise.

**Example: Wikipedia article on "Web scraping"** (run 2026-05-05)

| What you send | Characters | Token estimate (chars/4) |
|---|---|---|
| Raw HTML | 165,603 | ~41,401 |
| LeanCrawl output | 22,328 | ~5,594 |

That page came out 86% smaller. Across the 3 test pages in
[benchmark-results.md](./benchmark-results.md), LeanCrawl output was **86–94% smaller than
raw HTML** (character-count estimate, chars/4, not a real tokenizer). Three pages is a
small sample; your pages will differ.

---

## What LeanCrawl does

LeanCrawl sits between your AI agent and the web. The agent sends a URL; LeanCrawl
fetches the page, strips the noise, and returns only the content, formatted as clean
markdown that an LLM can immediately reason over.

The pipeline:

```
Agent → LeanCrawl → curl → target site
                  ↓
              cheerio (HTML parser)
                  ↓
              noise removal (nav, ads, footers, scripts)
                  ↓
              markdown conversion (headings, lists, code, tables)
                  ↓
Agent ← { content, tokenEstimate, extractedData? }
```

No raw HTML ever enters the LLM context window.

---

## LeanCrawl vs. alternatives

### Raw HTML to LLM directly

**How it works:** Agent calls `curl` or `fetch`, passes HTML string directly to the LLM.

**Pros:** Zero setup, always works.

**Cons:** Most input tokens are markup and boilerplate. Every request is expensive. Code and table
formatting is lossy. Repeated requests re-fetch and re-process the same content.

---

### LLM built-in web search

**How it works:** Many LLMs have a native web search tool that fetches pages and extracts
content internally (e.g. GPT with Bing, Gemini with Google Search).

**Pros:** Zero setup, integrated into the model.

**Cons:** No caching (every mention of the same URL re-fetches). No control over output
format, depth, or concurrency. No structured extraction. No proxy routing: all traffic
goes through the provider's infrastructure, not yours. Per-call cost is baked into the
API rather than being transparent.

---

### Firecrawl (cloud service)

**How it works:** Managed web scraping API. Send URL, receive markdown.

**Pros:** No infrastructure to run. Handles JS rendering, anti-bot measures.

**Cons:** All your scraping traffic passes through a third-party service. Pricing scales
with usage. No control over which IPs are used. Not suitable for sensitive internal
research or competitive intelligence where you don't want your query patterns visible
to an intermediary. Rate limits imposed by the service, not you.

---

### Jina Reader (ai.jina.ai)

**How it works:** Prefix any URL with `https://r.jina.ai/` to get markdown.

**Pros:** Zero setup, works immediately, clean output.

For reading single pages, Jina Reader does the core job of this project
for free with no setup. In the 3-page run above its output was larger than LeanCrawl's,
but it is the better choice for most people who just need a page as markdown.

**Cons:** Same privacy considerations as Firecrawl: all requests go through Jina's
infrastructure. No caching, no batch mode, no crawling, no structured extraction. API
key required for higher rate limits.

---

### LeanCrawl (self-hosted)

**How it works:** Docker container on your own machine. Agent sends API calls locally.

**Pros:**
- All traffic stays on your infrastructure, so no third party sees your queries
- In-memory cache: repeated requests within the TTL are instant and free
- Full control: proxy routing, domain filtering, per-request timeouts and user agents
- Batch scraping (up to 20 URLs in one call) and same-origin site crawling (BFS, optional robots.txt enforcement)
- Web search via `/search`: query → results (titles/URLs/snippets), or query → scrape top N pages in one call. Backends: self-hosted SearXNG, Brave Search API, or Tavily API.
- Basic rule-based field extraction (`schema`) for "Label: value" style pages
- JS rendering via optional Playwright (headless Chromium)
- Sitemap.xml discovery seeds the crawler automatically

**Cons:**
- Requires running a local server (one Docker container)
- Doesn't bypass anti-scraping systems. If the target site blocks curl, you'll need a
  proxy or Playwright rendering
- JS rendering adds ~300MB to the Docker image (optional, not included by default)

---

## When LeanCrawl makes sense

LeanCrawl is the right tool when:

- Your agent makes repeated requests to the same URLs (cache pays for itself immediately)
- You need to scrape 5+ pages per task (batch mode and crawl avoid per-call overhead)
- Privacy matters and you don't want a third party logging which URLs your agent visits
- You want to control exit IPs via a SOCKS5/HTTP proxy
- You're running a local AI setup and want web access that fits the same self-hosted model

LeanCrawl is probably **not** worth it when:

- You make 1–2 web requests per day (the setup overhead outweighs the savings)
- Your target sites require JavaScript rendering and you don't want to install Playwright
- You need to bypass aggressive anti-bot systems (LeanCrawl uses standard curl and
  doesn't emulate browser fingerprints or solve CAPTCHAs)

---

## Running the benchmark yourself

```bash
# Start the server
npm start

# In another terminal, run the benchmark on the default 3 URLs
LEANCRAWL_API_KEY=your-key npm run benchmark

# Or against specific URLs
LEANCRAWL_API_KEY=your-key npm run benchmark -- \
  https://en.wikipedia.org/wiki/Web_scraping \
  https://nodejs.org/en/docs
```

The script ([tools/benchmark.ts](../tools/benchmark.ts)) fetches each URL raw (what an
agent gets without LeanCrawl), via LeanCrawl, and via Jina Reader, then prints character
counts, chars/4 token estimates, and the reduction versus raw HTML.
