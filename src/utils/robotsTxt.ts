import { fetchPage } from '../services/scraper.js';

export interface RobotsChecker {
  isAllowed(url: string): boolean;
  sitemapUrls: string[];
}

interface ParsedRobots {
  disallowed: string[];
  allowed: string[];
  sitemapUrls: string[];
}

function parseRobots(text: string): ParsedRobots {
  const disallowed: string[] = [];
  const allowed: string[] = [];
  const sitemapUrls: string[] = [];
  let inWildcardBlock = false;

  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '') {
      inWildcardBlock = false;
      continue;
    }
    if (line.startsWith('#')) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const key = line.slice(0, colonIdx).trim().toLowerCase();
    const value = line.slice(colonIdx + 1).trim();

    if (key === 'user-agent') {
      inWildcardBlock = value === '*';
    } else if (key === 'disallow' && inWildcardBlock && value) {
      disallowed.push(value);
    } else if (key === 'allow' && inWildcardBlock && value) {
      allowed.push(value);
    } else if (key === 'sitemap' && value) {
      sitemapUrls.push(value);
    }
  }

  return { disallowed, allowed, sitemapUrls };
}

export async function fetchRobotsChecker(origin: string, proxyUrl?: string): Promise<RobotsChecker> {
  let disallowed: string[] = [];
  let allowed: string[] = [];
  let sitemapUrls: string[] = [];

  try {
    const text = await fetchPage(`${origin}/robots.txt`, { proxyUrl });
    const parsed = parseRobots(text);
    disallowed = parsed.disallowed;
    allowed = parsed.allowed;
    sitemapUrls = parsed.sitemapUrls;
  } catch {
    // robots.txt unreachable — allow everything
  }

  return {
    sitemapUrls,
    isAllowed(url: string): boolean {
      let path: string;
      try {
        path = new URL(url).pathname;
      } catch {
        return false;
      }

      let bestDisallow = '';
      let bestAllow = '';
      for (const rule of disallowed) {
        if (path.startsWith(rule) && rule.length > bestDisallow.length) bestDisallow = rule;
      }
      for (const rule of allowed) {
        if (path.startsWith(rule) && rule.length > bestAllow.length) bestAllow = rule;
      }

      if (!bestDisallow) return true;
      return bestAllow.length >= bestDisallow.length;
    },
  };
}
