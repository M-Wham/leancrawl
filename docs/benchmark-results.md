# LeanCrawl benchmark results

Headline: **LeanCrawl output was 86–94% smaller than raw HTML on 3 test pages**
(character-count estimate, chars/4, not a real tokenizer).

Limits of these numbers:

- **3 URLs only.** A small sample. Other pages, especially JS-heavy or very short ones,
  will give different results.
- **Character counts, not tokens.** "Tokens (est.)" is characters divided by 4. No real
  tokenizer was used, so the true token counts for any given model will differ.
- **One run.** Latency figures are from a single run on one machine and network.

---

## Token reduction: LeanCrawl vs. alternatives

Run date: 2026-05-05. Jina key: not set (rate-limited).

### en.wikipedia.org/wiki/Web_scraping

| Approach | Chars | Tokens (est.) | Latency | vs Raw HTML |
|---|---|---|---|---|
| Raw HTML | 165,603 | ~41,401 | 172ms | baseline |
| LeanCrawl | 22,328 | ~5,594 | 760ms | **86% fewer** |
| Firecrawl | 56,282 | ~14,071 | 1.1s | 66% fewer |
| Jina Reader | 67,713 | ~16,929 | 736ms | 59% fewer |

### expressjs.com/en/guide/routing.html

| Approach | Chars | Tokens (est.) | Latency | vs Raw HTML |
|---|---|---|---|---|
| Raw HTML | 82,840 | ~20,710 | 250ms | baseline |
| LeanCrawl | 10,974 | ~2,745 | 678ms | **87% fewer** |
| Firecrawl | 13,016 | ~3,254 | 742ms | 84% fewer |
| Jina Reader | 19,744 | ~4,936 | 867ms | 76% fewer |

### developer.mozilla.org/en-US/docs/Web/HTTP/Status

| Approach | Chars | Tokens (est.) | Latency | vs Raw HTML |
|---|---|---|---|---|
| Raw HTML | 220,143 | ~55,036 | 219ms | baseline |
| LeanCrawl | 13,649 | ~3,413 | 737ms | **94% fewer** |
| Firecrawl | 24,916 | ~6,229 | 580ms | 89% fewer |
| Jina Reader | 81,812 | ~20,453 | 897ms | 63% fewer |

### Summary

| Approach | Total tokens, est. (3 URLs) | Avg latency | vs Raw HTML |
|---|---|---|---|
| Raw HTML | ~117,147 | 214ms | baseline |
| LeanCrawl | ~11,752 | 725ms | **90% fewer** |
| Firecrawl | ~23,554 | 804ms | 80% fewer |
| Jina Reader | ~42,318 | 833ms | 64% fewer |

---

## How to reproduce

Start the server (`npm start`), then in another terminal:

```bash
# Default URLs: the 3 pages above
LEANCRAWL_API_KEY=your-key npm run benchmark

# Your own URLs
LEANCRAWL_API_KEY=your-key npm run benchmark -- https://example.com/page1 https://example.com/page2

# Save full results as JSON
LEANCRAWL_API_KEY=your-key BENCHMARK_JSON=results.json npm run benchmark
```

Optional env: `LEANCRAWL_URL` (default `http://localhost:3000`), `JINA_API_KEY`.

The script in this repo ([tools/benchmark.ts](../tools/benchmark.ts)) compares raw HTML,
LeanCrawl and Jina Reader. The Firecrawl column above came from a separate local copy of
the script that also called the Firecrawl API; that copy is not in this repository, so the
Firecrawl figures cannot be reproduced from here.

---

## Notes on method

- Raw HTML and Jina token estimates are `chars / 4`. LeanCrawl's figure is the server's
  `tokenEstimate` field, which is also `chars / 4` for ASCII text (it counts CJK
  characters as 1 token and other non-ASCII as 1/3). The percentages are the same whether
  computed on characters or on these estimates.
- No real tokenizer (e.g. tiktoken or a model's own tokenizer) was used
- LeanCrawl requests use `noCache: true` to measure fresh-fetch latency
- Firecrawl uses the `/v1/scrape` endpoint with `formats: ['markdown']`
- Jina Reader uses the `r.jina.ai/<url>` prefix endpoint
- All tests run from the same machine to the same LeanCrawl instance
- Network latency to target sites is included in all latency figures
- Target pages change over time, so a re-run will not give identical numbers
