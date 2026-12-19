import express from 'express';
import { loadConfig } from './config/index.js';
import { securityHeaders } from './middleware/securityHeaders.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { rateLimiter } from './middleware/rateLimiter.js';
import healthRouter from './routes/health.js';
import routes from './routes/index.js';
import { closeBrowser } from './services/renderer.js';

const config = loadConfig();
const app = express();

app.disable('x-powered-by');
// CORS: intentionally omitted — server-to-server API, not browser-facing
app.set('config', config);

app.use(express.json({ limit: '1mb' }));
app.use(securityHeaders);

// Health is unauthenticated and exempt from rate limiting (monitoring-friendly)
app.use('/health', healthRouter);

// Rate limiting and auth apply to all API endpoints
app.use(rateLimiter);
app.use(createAuthMiddleware(config.apiKey));
app.use(routes);

app.use(errorHandler);

const server = app.listen(config.port, () => {
  console.log(`LeanCrawl running on port ${config.port}`);
  if (!config.proxyUrl) {
    console.warn('No PROXY_URL set — outbound requests will use your direct connection. ' +
      'You may be blocked by sites that rate-limit residential IPs or detect scrapers. ' +
      'Set PROXY_URL (e.g. socks5://host:1080) to route scrape traffic through a proxy.');
  }
});

function shutdown(signal: string) {
  console.log(`Shutting down gracefully (${signal})`);
  server.close(async () => {
    await closeBrowser();
    console.log('Server closed');
    process.exit(0);
  });
  // Force exit if connections don't drain within 10s
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export default app;
