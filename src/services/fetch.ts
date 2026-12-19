import { fetchPage } from './scraper.js';
import { renderPage } from './renderer.js';
import type { FetchOptions } from './scraper.js';

export interface FetchOrRenderOptions extends FetchOptions {
  render?: boolean;
}

export async function fetchOrRender(url: string, options: FetchOrRenderOptions = {}): Promise<string> {
  const { render, proxyUrl, timeout, userAgent, allowedDomains, blockedDomains, maxRedirects } = options;
  return render
    ? renderPage(url, { timeout, userAgent, proxyUrl })
    : fetchPage(url, { proxyUrl, timeout, userAgent, allowedDomains, blockedDomains, maxRedirects });
}
