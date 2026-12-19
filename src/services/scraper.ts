import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { promises as dns } from 'node:dns';

const execFileAsync = promisify(execFile);

const STATUS_SEPARATOR = '\n__STATUS__:';

// RFC 1918 + loopback + link-local CIDR blocks that must not be fetched (SSRF prevention)
const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  '0.0.0.0',
  '0',
]);

function isPrivateHost(hostname: string): boolean {
  if (BLOCKED_HOSTNAMES.has(hostname.toLowerCase())) return true;

  // IPv4 private ranges
  const v4 = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [, a, b] = v4.map(Number);
    return (
      a === 10 ||                          // 10.0.0.0/8
      (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12
      (a === 192 && b === 168) ||          // 192.168.0.0/16
      (a === 127) ||                       // 127.0.0.0/8 loopback
      (a === 169 && b === 254) ||          // 169.254.0.0/16 link-local
      (a === 100 && b >= 64 && b <= 127)   // 100.64.0.0/10 shared address
    );
  }

  // IPv6 loopback and link-local
  const bare = hostname.replace(/^\[|\]$/g, ''); // strip brackets
  if (bare === '::1') return true;
  if (bare.toLowerCase().startsWith('fe80:')) return true;
  if (bare.toLowerCase().startsWith('fc') || bare.toLowerCase().startsWith('fd')) return true;

  // IPv4-mapped IPv6: ::ffff:127.0.0.1 (dotted) or ::ffff:7f00:1 (hex, Node's normalised form)
  const ipv4Mapped = bare.match(/^::ffff:(.+)$/i);
  if (ipv4Mapped) {
    const suffix = ipv4Mapped[1];
    if (suffix.includes('.')) return isPrivateHost(suffix);
    const parts = suffix.split(':');
    if (parts.length === 2) {
      const hi = parseInt(parts[0] || '0', 16);
      const lo = parseInt(parts[1] || '0', 16);
      return isPrivateHost(`${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`);
    }
  }

  return false;
}

export interface FetchOptions {
  proxyUrl?: string;
  allowedDomains?: string[];
  blockedDomains?: string[];
  /** Request timeout in seconds (default: 15) */
  timeout?: number;
  /** Maximum redirects to follow (default: 5) */
  maxRedirects?: number;
  /** User-agent string to send (default: LeanCrawl/0.1.0 ...) */
  userAgent?: string;
}

/**
 * Validates a URL against SSRF rules (protocol, private hosts, domain lists).
 * Call this before any fetch path — including renderPage — so render:true cannot bypass guards.
 */
export function validateUrl(
  url: string,
  options: Pick<FetchOptions, 'allowedDomains' | 'blockedDomains'> = {},
): void {
  const { allowedDomains, blockedDomains } = options;
  const parsed = new URL(url);

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw Object.assign(new Error('Only http and https URLs are supported'), { statusCode: 400 });
  }

  if (isPrivateHost(parsed.hostname)) {
    throw Object.assign(new Error('Requests to private/internal addresses are not allowed'), { statusCode: 400 });
  }

  const hostname = parsed.hostname.toLowerCase();

  if (allowedDomains && allowedDomains.length > 0) {
    const allowed = allowedDomains.some(d => hostname === d.toLowerCase() || hostname.endsWith(`.${d.toLowerCase()}`));
    if (!allowed) {
      throw Object.assign(new Error(`Domain not in allowlist: ${hostname}`), { statusCode: 403 });
    }
  }

  if (blockedDomains && blockedDomains.length > 0) {
    const blocked = blockedDomains.some(d => hostname === d.toLowerCase() || hostname.endsWith(`.${d.toLowerCase()}`));
    if (blocked) {
      throw Object.assign(new Error(`Domain is blocked: ${hostname}`), { statusCode: 403 });
    }
  }
}

export async function fetchPage(url: string, options: FetchOptions = {}): Promise<string> {
  const {
    proxyUrl,
    allowedDomains,
    blockedDomains,
    timeout = 15,
    maxRedirects = 5,
    userAgent = 'LeanCrawl/0.1.0 (web content preprocessor)',
  } = options;

  validateUrl(url, { allowedDomains, blockedDomains });

  // Pre-resolve the hostname and pin curl to the resolved IP to prevent DNS rebinding.
  // Skip when a proxy is configured — the proxy handles DNS resolution, not us.
  const resolveArgs: string[] = [];
  if (!proxyUrl) {
    const parsed = new URL(url);
    const hostname = parsed.hostname;
    const port = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
    let resolvedIp: string;
    try {
      ({ address: resolvedIp } = await dns.lookup(hostname));
    } catch {
      throw Object.assign(new Error(`Could not resolve host: ${hostname}`), { statusCode: 502 });
    }
    if (isPrivateHost(resolvedIp)) {
      throw Object.assign(new Error('Requests to private/internal addresses are not allowed'), { statusCode: 400 });
    }
    resolveArgs.push('--resolve', `${hostname}:${port}:${resolvedIp}`);
  }

  const curlArgs = [
    '--silent',
    '--location',
    '--max-redirs', String(maxRedirects),
    '--max-time', String(timeout),
    '--user-agent', userAgent,
    '--compressed',
    '--write-out', `${STATUS_SEPARATOR}%{http_code}`,
    ...resolveArgs,
    ...(proxyUrl ? ['--proxy', proxyUrl] : []),
    url,
  ];

  try {
    const { stdout } = await execFileAsync('curl', curlArgs, { maxBuffer: 10 * 1024 * 1024 });

    const sepIdx = stdout.lastIndexOf(STATUS_SEPARATOR);
    const body = sepIdx >= 0 ? stdout.slice(0, sepIdx) : stdout;
    const statusStr = sepIdx >= 0 ? stdout.slice(sepIdx + STATUS_SEPARATOR.length).trim() : '200';
    const httpStatus = parseInt(statusStr, 10);

    if (httpStatus >= 400) {
      throw Object.assign(
        new Error(`HTTP ${httpStatus} from ${url}`),
        { statusCode: httpStatus >= 500 ? 502 : 422 },
      );
    }

    return body;
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err;
    const exitCode = (err as { code?: number }).code;
    throw Object.assign(
      new Error(`Failed to fetch ${url} (curl exit ${exitCode})`),
      { statusCode: exitCode === 28 ? 504 : 502 },
    );
  }
}
