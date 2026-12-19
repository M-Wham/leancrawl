// Search backend interface — implemented by SearXNG (and others via SearXNG engine config).

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchOptions {
  maxResults?: number; // default 5, max 20
  language?: string;   // BCP-47, e.g. 'en'
  region?: string;     // country code, e.g. 'US'
}

export interface SearchBackend {
  readonly name: string;
  search(query: string, options: SearchOptions): Promise<SearchResult[]>;
}
