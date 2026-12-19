import type { Request, Response, NextFunction } from 'express';
import { timingSafeEqual, randomBytes, createHmac } from 'node:crypto';

// Per-session HMAC key — randomized at startup so hashes can't be precomputed.
// Both submitted token and expected key are hashed to 32 bytes before comparison,
// eliminating token length as a timing side-channel.
const COMPARE_KEY = randomBytes(32);

function hmac(buf: Buffer): Buffer {
  return createHmac('sha256', COMPARE_KEY).update(buf).digest();
}

export function createAuthMiddleware(apiKey: string) {
  const expectedHmac = hmac(Buffer.from(apiKey));

  return (req: Request, res: Response, next: NextFunction): void => {
    const header = req.headers['authorization'];
    // Case-insensitive Bearer prefix check per RFC 7235
    const lower = header?.toLowerCase() ?? '';
    const raw = lower.startsWith('bearer ') ? header!.slice(7) : header;

    const tokenBuf = raw ? Buffer.from(raw) : null;
    const valid = tokenBuf !== null && timingSafeEqual(hmac(tokenBuf), expectedHmac);

    if (!valid) {
      res.status(401).json({ error: 'Unauthorized', message: 'Invalid or missing API key', statusCode: 401 });
      return;
    }
    next();
  };
}
