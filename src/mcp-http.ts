/**
 * LeanCrawl MCP Server: Streamable HTTP transport
 *
 * The same tools as the stdio server (src/mcp-server.ts), served over HTTP at
 * POST /mcp for clients that cannot spawn a local process (for example a web
 * app on a serverless host). Stateless: each request gets its own server and
 * transport, so no session state is kept between calls.
 *
 * Usage:
 *   MCP_AUTH_TOKEN=long-random-secret \
 *   LEANCRAWL_URL=http://localhost:3000 \
 *   node dist/mcp-http.js
 *
 * Env:
 *   MCP_AUTH_TOKEN     required; clients send it as `Authorization: Bearer <token>`
 *   MCP_HTTP_PORT      default 3001
 *   MCP_HTTP_HOST      default 127.0.0.1 (DNS rebinding protection on)
 *   MCP_ALLOWED_HOSTS  comma-separated Host headers to accept when binding
 *                      elsewhere, e.g. behind a tunnel: mcp.example.com
 *
 * See SECURITY.md before exposing this beyond localhost.
 */

import type { Express, Request, Response } from 'express';
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createServer } from './mcp-server.js';
import { createAuthMiddleware } from './middleware/auth.js';

export interface McpHttpOptions {
  token: string;
  host?: string;
  allowedHosts?: string[];
}

export function createMcpHttpApp(opts: McpHttpOptions): Express {
  if (!opts.token) throw new Error('MCP_AUTH_TOKEN is required for the HTTP transport');

  const app = createMcpExpressApp({ host: opts.host, allowedHosts: opts.allowedHosts });
  const auth = createAuthMiddleware(opts.token);

  app.post('/mcp', auth, async (req: Request, res: Response) => {
    const server = createServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error('MCP HTTP request failed:', err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32603, message: 'Internal server error' },
          id: null,
        });
      }
    }
  });

  // Stateless mode has no sessions to stream to or delete.
  const methodNotAllowed = (_req: Request, res: Response) => {
    res.status(405).set('Allow', 'POST').json({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Method not allowed' },
      id: null,
    });
  };
  app.get('/mcp', auth, methodNotAllowed);
  app.delete('/mcp', auth, methodNotAllowed);

  return app;
}

// Auto-start when run directly (not imported by tests)
const scriptPath = process.argv[1] ?? '';
if (scriptPath.includes('mcp-http')) {
  const host = process.env['MCP_HTTP_HOST'] ?? '127.0.0.1';
  const port = Number(process.env['MCP_HTTP_PORT'] ?? 3001);
  const allowedHosts = process.env['MCP_ALLOWED_HOSTS']
    ?.split(',')
    .map(h => h.trim())
    .filter(Boolean);

  const app = createMcpHttpApp({
    token: process.env['MCP_AUTH_TOKEN'] ?? '',
    host,
    allowedHosts,
  });
  app.listen(port, host, () => {
    console.error(`LeanCrawl MCP (HTTP) listening on http://${host}:${port}/mcp`);
  });
}
