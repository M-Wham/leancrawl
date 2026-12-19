import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock playwright — simulate browser binaries not installed
vi.mock('playwright', () => ({
  chromium: {
    launch: vi.fn().mockRejectedValue(
      Object.assign(new Error('Executable not found'), { code: 'ENOENT' })
    ),
  },
}));

describe('renderPage', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('throws a 501 error when Playwright browser is not available', async () => {
    // Force playwrightAvailable to re-check by clearing module cache
    const { renderPage } = await import('../../src/services/renderer.js');
    await expect(renderPage('https://example.com')).rejects.toMatchObject({
      statusCode: 501,
      message: expect.stringContaining('Playwright not installed'),
    });
  });
});
