import type { SearchBackend, SearchOptions, SearchResult } from './backend.js';

interface TavilyResult {
  title: string;
  url: string;
  content: string;
}

interface TavilyResponse {
  results?: TavilyResult[];
}

export class TavilyBackend implements SearchBackend {
  readonly name = 'tavily';

  constructor(private apiKey: string) {}

  async search(query: string, options: SearchOptions): Promise<SearchResult[]> {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: this.apiKey,
        query,
        max_results: options.maxResults ?? 5,
        search_depth: 'basic',
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      throw Object.assign(new Error(`Tavily returned ${res.status}`), { statusCode: 502 });
    }

    const data = await res.json() as TavilyResponse;
    return (data.results ?? []).map(r => ({
      title: r.title,
      url: r.url,
      snippet: r.content,
    }));
  }
}
