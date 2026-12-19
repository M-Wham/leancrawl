/**
 * Optional headless browser renderer using Playwright.
 * Playwright must be installed separately: npm install playwright
 * Then install browsers: npx playwright install chromium
 *
 * Use render: true on scrape/batch/crawl requests to enable.
 * Falls back to an error response if Playwright is not installed.
 */

export interface RenderOptions {
  timeout?: number;
  userAgent?: string;
  proxyUrl?: string;
}

// Lazy browser pool — initialized on first use, shared across requests
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let browser: any = null;
let playwrightAvailable: boolean | null = null;

async function getBrowser(): Promise<{ browser: unknown; error?: never } | { browser?: never; error: string }> {
  if (playwrightAvailable === false) {
    return { error: 'Playwright not installed. Run: npm install playwright && npx playwright install chromium' };
  }

  if (browser) return { browser };

  try {
    const { chromium } = await import('playwright');
    browser = await chromium.launch({ headless: true });
    playwrightAvailable = true;
    return { browser };
  } catch {
    playwrightAvailable = false;
    return { error: 'Playwright not installed. Run: npm install playwright && npx playwright install chromium' };
  }
}

/** Render a page using a headless Chromium browser and return its HTML. */
export async function renderPage(url: string, options: RenderOptions = {}): Promise<string> {
  const { error } = await getBrowser();
  if (error) throw Object.assign(new Error(error), { statusCode: 501 });

  const { timeout = 15, userAgent } = options;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const contextOptions: Record<string, any> = {
    ...(userAgent ? { userAgent } : {}),
    ...(options.proxyUrl ? { proxy: { server: options.proxyUrl } } : {}),
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const context = await (browser as any).newContext(contextOptions);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const page = await (context as any).newPage();

  try {
    await page.goto(url, {
      waitUntil: 'domcontentloaded',
      timeout: timeout * 1000,
    });
    const html = await page.content() as string;
    return html;
  } finally {
    await page.close();
    await context.close();
  }
}

/** Close the shared browser instance (call on server shutdown). */
export async function closeBrowser(): Promise<void> {
  if (browser) {
    await browser.close();
    browser = null;
  }
}
