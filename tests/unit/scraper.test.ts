import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fetchPage } from '../../src/services/scraper.js';

// Mock execFile at the child_process level
vi.mock('node:child_process', () => ({
  execFile: vi.fn(),
}));

// Mock dns.promises.lookup so tests don't hit real DNS
vi.mock('node:dns', () => ({
  promises: {
    lookup: vi.fn(),
  },
}));

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { promises as dnsPromises } from 'node:dns';

const mockedExecFile = vi.mocked(execFile);
const mockedDnsLookup = vi.mocked(dnsPromises.lookup as (hostname: string) => Promise<{ address: string; family: number }>);

// Helper: make execFile call its callback with the given args
function mockCurl(stdout: string, err?: Error & { code?: number }) {
  mockedExecFile.mockImplementation((_cmd, _args, _opts, cb) => {
    const callback = cb as (err: Error | null, result: { stdout: string; stderr: string }) => void;
    if (err) {
      callback(err, { stdout: '', stderr: '' });
    } else {
      callback(null, { stdout, stderr: '' });
    }
    return {} as ReturnType<typeof execFile>;
  });
}

describe('fetchPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default: resolve any hostname to a safe public IP
    mockedDnsLookup.mockResolvedValue({ address: '93.184.216.34', family: 4 });
  });

  it('rejects non-http protocols', async () => {
    await expect(fetchPage('ftp://example.com')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('blocks localhost', async () => {
    await expect(fetchPage('http://localhost/foo')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('blocks 127.0.0.1', async () => {
    await expect(fetchPage('http://127.0.0.1:8080/secret')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('blocks 192.168.x.x', async () => {
    await expect(fetchPage('http://192.168.1.1/admin')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('blocks 10.x.x.x', async () => {
    await expect(fetchPage('http://10.0.0.1/')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('blocks 172.16.x.x', async () => {
    await expect(fetchPage('http://172.16.0.1/')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('blocks IPv6 loopback', async () => {
    await expect(fetchPage('http://[::1]/secret')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('blocks IPv4-mapped IPv6 loopback (::ffff:127.0.0.1)', async () => {
    await expect(fetchPage('http://[::ffff:127.0.0.1]/')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('blocks IPv4-mapped IPv6 RFC1918 192.168 range', async () => {
    await expect(fetchPage('http://[::ffff:192.168.1.1]/')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('blocks IPv4-mapped IPv6 RFC1918 10.x range', async () => {
    await expect(fetchPage('http://[::ffff:10.0.0.1]/')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('blocks DNS rebinding to private IP', async () => {
    mockedDnsLookup.mockResolvedValueOnce({ address: '127.0.0.1', family: 4 });
    await expect(fetchPage('https://example.com')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('allows public IPs', async () => {
    mockCurl('<html><body>Hi</body></html>\n__STATUS__:200');
    const result = await fetchPage('https://93.184.216.34/');
    expect(result).toContain('Hi');
  });

  it('returns body on 200', async () => {
    mockCurl('<html><body>Hello</body></html>\n__STATUS__:200');
    const result = await fetchPage('https://example.com');
    expect(result).toContain('Hello');
  });

  it('throws 422 on 404', async () => {
    mockCurl('\n__STATUS__:404');
    await expect(fetchPage('https://example.com/notfound')).rejects.toMatchObject({ statusCode: 422 });
  });

  it('throws 502 on 500', async () => {
    mockCurl('\n__STATUS__:500');
    await expect(fetchPage('https://example.com')).rejects.toMatchObject({ statusCode: 502 });
  });

  it('throws 504 on curl timeout (exit 28)', async () => {
    const err = Object.assign(new Error('curl: timeout'), { code: 28 });
    mockCurl('', err);
    await expect(fetchPage('https://example.com')).rejects.toMatchObject({ statusCode: 504 });
  });

  it('throws 502 on curl SSL error (exit 60)', async () => {
    const err = Object.assign(new Error('curl: SSL error'), { code: 60 });
    mockCurl('', err);
    await expect(fetchPage('https://example.com')).rejects.toMatchObject({ statusCode: 502 });
  });

  describe('domain allowlist', () => {
    it('allows domain in allowlist', async () => {
      mockCurl('<html><body>ok</body></html>\n__STATUS__:200');
      const result = await fetchPage('https://example.com', { allowedDomains: ['example.com'] });
      expect(result).toContain('ok');
    });

    it('allows subdomain when parent is in allowlist', async () => {
      mockCurl('<html><body>ok</body></html>\n__STATUS__:200');
      const result = await fetchPage('https://sub.example.com', { allowedDomains: ['example.com'] });
      expect(result).toContain('ok');
    });

    it('rejects domain not in allowlist', async () => {
      await expect(
        fetchPage('https://other.com', { allowedDomains: ['example.com'] }),
      ).rejects.toMatchObject({ statusCode: 403 });
    });
  });

  describe('domain blocklist', () => {
    it('rejects blocked domain', async () => {
      await expect(
        fetchPage('https://example.com', { blockedDomains: ['example.com'] }),
      ).rejects.toMatchObject({ statusCode: 403 });
    });

    it('rejects blocked subdomain', async () => {
      await expect(
        fetchPage('https://sub.example.com', { blockedDomains: ['example.com'] }),
      ).rejects.toMatchObject({ statusCode: 403 });
    });

    it('allows domain not in blocklist', async () => {
      mockCurl('<html><body>ok</body></html>\n__STATUS__:200');
      const result = await fetchPage('https://other.com', { blockedDomains: ['example.com'] });
      expect(result).toContain('ok');
    });
  });
});
