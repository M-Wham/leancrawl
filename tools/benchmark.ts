#!/usr/bin/env tsx
/**
 * LeanCrawl Benchmark
 *
 * Compares token efficiency across multiple approaches:
 *   1. Raw HTML  — what an LLM gets without any pre-processing
 *   2. LeanCrawl — this server's cleaned markdown output
 *   3. Jina Reader — r.jina.ai free markdown service
 *
 * Metrics: characters, token estimate, latency (ms)
 * Output: terminal table + optional JSON results file
 *
 * Usage:
 *   LEANCRAWL_API_KEY=your-key tsx tools/benchmark.ts
 *   LEANCRAWL_API_KEY=your-key tsx tools/benchmark.ts [url1] [url2] ...
 *   LEANCRAWL_API_KEY=your-key BENCHMARK_JSON=results.json tsx tools/benchmark.ts
 *
 * Optional env:
 *   LEANCRAWL_URL     — default: http://localhost:3000
 *   JINA_API_KEY      — add Authorization header to Jina requests (higher rate limits)
 *   BENCHMARK_JSON    — write full results to this JSON file
 */

const BASE_URL = process.env['LEANCRAWL_URL'] ?? 'http://localhost:3000';
const API_KEY = process.env['LEANCRAWL_API_KEY'] ?? '';
const JINA_API_KEY = process.env['JINA_API_KEY'] ?? '';
const BENCHMARK_JSON = process.env['BENCHMARK_JSON'] ?? '';

const DEFAULT_URLS = [
  'https://en.wikipedia.org/wiki/Web_scraping',
  'https://expressjs.com/en/guide/routing.html',
  'https://developer.mozilla.org/en-US/docs/Web/HTTP/Status',
];

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function bar(pct: number, width = 28): string {
  const filled = Math.max(0, Math.min(width, Math.round((pct / 100) * width)));
  return '█'.repeat(filled) + '░'.repeat(width - filled);
}

function ms(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}s` : `${n}ms`;
}

interface ApproachResult {
  approach: string;
  chars: number;
  tokens: number;
  latencyMs: number;
  error?: string;
}

interface UrlResult {
  url: string;
  approaches: ApproachResult[];
}

async function timed<T>(fn: () => Promise<T>): Promise<{ value: T; latencyMs: number }> {
  const start = Date.now();
  const value = await fn();
  return { value, latencyMs: Date.now() - start };
}

async function fetchRaw(url: string): Promise<ApproachResult> {
  try {
    const { value: text, latencyMs } = await timed(() =>
      fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; benchmark/1.0)' },
        signal: AbortSignal.timeout(20_000),
      }).then(r => r.text()),
    );
    return { approach: 'Raw HTML', chars: text.length, tokens: estimateTokens(text), latencyMs };
  } catch (err) {
    return { approach: 'Raw HTML', chars: 0, tokens: 0, latencyMs: 0, error: (err as Error).message };
  }
}

async function fetchLeanCrawl(url: string): Promise<ApproachResult> {
  try {
    const { value, latencyMs } = await timed(async () => {
      const res = await fetch(`${BASE_URL}/scrape`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
        body: JSON.stringify({ url, noCache: true }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) {
        const body = await res.json() as { message?: string };
        throw new Error(`${res.status}: ${body.message ?? res.statusText}`);
      }
      return res.json() as Promise<{ contentLength: number; tokenEstimate: number }>;
    });
    return { approach: 'LeanCrawl', chars: value.contentLength, tokens: value.tokenEstimate, latencyMs };
  } catch (err) {
    return { approach: 'LeanCrawl', chars: 0, tokens: 0, latencyMs: 0, error: (err as Error).message };
  }
}

async function fetchJina(url: string): Promise<ApproachResult> {
  try {
    const headers: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (compatible; benchmark/1.0)',
      'Accept': 'text/plain',
    };
    if (JINA_API_KEY) headers['Authorization'] = `Bearer ${JINA_API_KEY}`;

    const { value: text, latencyMs } = await timed(() =>
      fetch(`https://r.jina.ai/${url}`, {
        headers,
        signal: AbortSignal.timeout(30_000),
      }).then(r => {
        if (!r.ok) throw new Error(`Jina ${r.status}`);
        return r.text();
      }),
    );
    return { approach: 'Jina Reader', chars: text.length, tokens: estimateTokens(text), latencyMs };
  } catch (err) {
    return { approach: 'Jina Reader', chars: 0, tokens: 0, latencyMs: 0, error: (err as Error).message };
  }
}

function printUrlResult(result: UrlResult): void {
  console.log(`\n${'─'.repeat(72)}`);
  console.log(`URL: ${result.url}`);
  console.log('─'.repeat(72));

  const baseline = result.approaches.find(a => a.approach === 'Raw HTML');
  const baseTokens = baseline?.tokens ?? 1;

  for (const a of result.approaches) {
    if (a.error) {
      console.log(`\n  ${a.approach.padEnd(14)} ERROR: ${a.error}`);
      continue;
    }
    const pct = baseTokens > 0 ? (a.tokens / baseTokens) * 100 : 100;
    const reduction = baseline && a !== baseline ? ` (${((1 - a.tokens / baseTokens) * 100).toFixed(0)}% fewer tokens)` : '';
    console.log(`\n  ${a.approach.padEnd(14)} ${a.chars.toLocaleString()} chars  ~${a.tokens.toLocaleString()} tokens  ${ms(a.latencyMs)}${reduction}`);
    console.log(`                 ${bar(pct)} ${pct.toFixed(0)}%`);
  }
}

function printSummary(results: UrlResult[]): void {
  const approaches = ['Raw HTML', 'LeanCrawl', 'Jina Reader'];
  const totals: Record<string, { tokens: number; count: number }> = {};

  for (const a of approaches) totals[a] = { tokens: 0, count: 0 };

  for (const r of results) {
    for (const a of r.approaches) {
      if (!a.error && totals[a.approach]) {
        totals[a.approach].tokens += a.tokens;
        totals[a.approach].count++;
      }
    }
  }

  const rawTotal = totals['Raw HTML'].tokens;
  if (rawTotal === 0) return;

  console.log(`\n${'═'.repeat(72)}`);
  console.log('SUMMARY');
  console.log('═'.repeat(72));
  console.log(`  URLs tested: ${results.length}\n`);
  console.log(`  ${'Approach'.padEnd(18)} ${'Total tokens'.padEnd(18)} vs Raw HTML`);
  console.log(`  ${'─'.repeat(50)}`);

  for (const a of approaches) {
    const t = totals[a];
    if (t.count === 0) continue;
    const pct = rawTotal > 0 ? ((1 - t.tokens / rawTotal) * 100).toFixed(0) : '0';
    const saved = rawTotal > 0 ? `${pct}% fewer` : '—';
    const marker = a === 'LeanCrawl' ? ' ← this server' : '';
    console.log(`  ${a.padEnd(18)} ~${t.tokens.toLocaleString().padEnd(16)} ${a === 'Raw HTML' ? 'baseline' : saved}${marker}`);
  }
  console.log('');
}

async function checkServer(): Promise<void> {
  try {
    const res = await fetch(`${BASE_URL}/health`, { signal: AbortSignal.timeout(3_000) });
    if (!res.ok) throw new Error(`/health returned ${res.status}`);
  } catch {
    console.error(`\nERROR: LeanCrawl server not reachable at ${BASE_URL}`);
    console.error('Start it with: npm start\n');
    process.exit(1);
  }
}

async function main(): Promise<void> {
  const urls = process.argv.slice(2).length > 0 ? process.argv.slice(2) : DEFAULT_URLS;

  console.log('LeanCrawl Benchmark');
  console.log(`Server:    ${BASE_URL}`);
  console.log(`URLs:      ${urls.length}`);
  console.log(`Jina key:  ${JINA_API_KEY ? 'set' : 'not set (rate-limited)'}`);
  if (BENCHMARK_JSON) console.log(`JSON out:  ${BENCHMARK_JSON}`);

  await checkServer();

  const allResults: UrlResult[] = [];

  for (const url of urls) {
    process.stdout.write(`\nFetching ${url} ...`);
    const [raw, lean, jina] = await Promise.all([
      fetchRaw(url),
      fetchLeanCrawl(url),
      fetchJina(url),
    ]);
    process.stdout.write(' done\n');

    const result: UrlResult = { url, approaches: [raw, lean, jina] };
    allResults.push(result);
    printUrlResult(result);
  }

  if (allResults.length > 1) {
    printSummary(allResults);
  }

  if (BENCHMARK_JSON) {
    const { writeFileSync } = await import('fs');
    writeFileSync(BENCHMARK_JSON, JSON.stringify(allResults, null, 2));
    console.log(`Results written to ${BENCHMARK_JSON}`);
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
