import http from 'node:http';
import https from 'node:https';
import type { SearchBackend, SearchOptions, SearchResult } from './backend.js';

interface SearXNGResult {
  title?: string;
  url?: string;
  content?: string;
}

interface SearXNGResponse {
  results?: SearXNGResult[];
}

function fetchJson(url: string, agent?: http.Agent | https.Agent): Promise<unknown> {
  const isHttps = url.startsWith('https:');
  const transport = isHttps ? https : http;
  return new Promise((resolve, reject) => {
    const req = (transport.get as typeof https.get)(url, {
      agent: agent as https.Agent | undefined,
      headers: { 'User-Agent': 'LeanCrawl/0.1.0 (search client)' },
      timeout: 15_000,
    }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        reject(Object.assign(new Error(`SearXNG returned ${res.statusCode}`), { statusCode: 502 }));
        return;
      }
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => { data += chunk; });
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch { reject(new Error('Invalid JSON response from SearXNG')); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('SearXNG request timed out')); });
  });
}

export class SearXNGBackend implements SearchBackend {
  readonly name = 'searxng';
  private agentPromise: Promise<https.Agent | undefined>;

  constructor(private baseUrl: string, proxyUrl?: string) {
    if (proxyUrl) {
      this.agentPromise = import('socks-proxy-agent')
        .then(({ SocksProxyAgent }) => new SocksProxyAgent(proxyUrl) as unknown as https.Agent)
        .catch((err: unknown) => {
          process.stderr.write(`[leancrawl] SEARCH: failed to load socks-proxy-agent: ${err}\n`);
          return undefined;
        });
    } else {
      this.agentPromise = Promise.resolve(undefined);
    }
  }

  async search(query: string, options: SearchOptions): Promise<SearchResult[]> {
    const params = new URLSearchParams({ q: query, format: 'json' });
    if (options.language) params.set('language', options.language);

    const url = `${this.baseUrl}/search?${params.toString()}`;
    const agent = await this.agentPromise;
    const data = await fetchJson(url, agent) as SearXNGResponse;
    const limit = options.maxResults ?? 5;

    return (data.results ?? [])
      .filter((r): r is Required<SearXNGResult> => Boolean(r.url && r.title))
      .slice(0, limit)
      .map(r => ({
        title: r.title,
        url: r.url,
        snippet: r.content ?? '',
      }));
  }
}
