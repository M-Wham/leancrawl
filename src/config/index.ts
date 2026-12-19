import dotenv from 'dotenv';
import type { AppConfig } from '../types/index.js';

dotenv.config();

export function loadConfig(): AppConfig {
  const apiKey = process.env.API_KEY;
  if (!apiKey) {
    throw new Error('API_KEY environment variable is required');
  }

  const config: AppConfig = {
    port: parseInt(process.env.PORT ?? '3000', 10),
    apiKey,
  };

  if (process.env.PROXY_URL) {
    config.proxyUrl = process.env.PROXY_URL;
  }

  if (process.env.ALLOWED_DOMAINS) {
    config.allowedDomains = process.env.ALLOWED_DOMAINS.split(',').map(d => d.trim()).filter(Boolean);
  }

  if (process.env.BLOCKED_DOMAINS) {
    config.blockedDomains = process.env.BLOCKED_DOMAINS.split(',').map(d => d.trim()).filter(Boolean);
  }

  // Search backend config is read directly from env by search/index.ts at module load time.
  // No parsing needed here — SEARCH_BACKEND, SEARCH_SEARXNG_URL.

  return config;
}
