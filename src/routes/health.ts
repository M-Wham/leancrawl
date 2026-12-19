import { Router } from 'express';
import type { Request } from 'express';
import type { HealthResponse, AppConfig } from '../types/index.js';
import { readFileSync } from 'fs';

const router = Router();

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };
const startTime = Date.now();

router.get('/', (req: Request, res) => {
  const config = req.app.get('config') as AppConfig | undefined;
  const body: HealthResponse = {
    status: 'ok',
    uptime: Math.floor((Date.now() - startTime) / 1000),
    version: pkg.version,
    proxyConfigured: !!config?.proxyUrl,
  };
  res.json(body);
});

export default router;
