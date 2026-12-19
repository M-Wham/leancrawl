import type { SearchBackend, SearchOptions, SearchResult } from './backend.js';

interface BraveWebResult {
  title: string;
  url: string;
  description: string;
}

interface BraveResponse {
  web?: { results?: BraveWebResult[] };
}

export class BraveBackend implements SearchBackend {
  readonly name = 'brave';

  constructor(private apiKey: string) {}

  async search(query: string, options: SearchOptions): Promise<SearchResult[]> {
    const params = new URLSearchParams({
      q: query,
      count: String(options.maxResults ?? 5),
    });
    if (options.language) params.set('search_lang', options.language);
    if (options.region) params.set('country', options.region);

    const res = await fetch(
      `https://api.search.brave.com/res/v1/web/search?${params.toString()}`,
      {
        headers: {
          Accept: 'application/json',
          'Accept-Encoding': 'gzip',
          'X-Subscription-Token': this.apiKey,
        },
        signal: AbortSignal.timeout(15_000),
      },
    );

    if (!res.ok) {
      throw Object.assign(new Error(`Brave returned ${res.status}`), { statusCode: 502 });
    }

    const data = await res.json() as BraveResponse;
    return (data.web?.results ?? []).map(r => ({
      title: r.title,
      url: r.url,
      snippet: r.description,
    }));
  }
}
