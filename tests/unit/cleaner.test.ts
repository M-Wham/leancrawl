import { describe, it, expect } from 'vitest';
import { cleanHtml } from '../../src/services/cleaner.js';

describe('cleanHtml', () => {
  it('extracts title and body text', () => {
    const html = `<html><head><title>Test Page</title></head><body><p>Hello world</p></body></html>`;
    const result = cleanHtml(html);
    expect(result).toContain('Test Page');
    expect(result).toContain('Hello world');
  });

  it('removes script and style tags', () => {
    const html = `<html><body><script>alert(1)</script><style>.foo{color:red}</style><p>Content</p></body></html>`;
    const result = cleanHtml(html);
    expect(result).not.toContain('alert');
    expect(result).not.toContain('color:red');
    expect(result).toContain('Content');
  });

  it('removes nav and footer', () => {
    const html = `<html><body><nav>Menu items</nav><main><p>Main content</p></main><footer>Footer</footer></body></html>`;
    const result = cleanHtml(html);
    expect(result).not.toContain('Menu items');
    expect(result).not.toContain('Footer');
    expect(result).toContain('Main content');
  });

  it('formats headings as markdown', () => {
    const html = `<html><body><h1>Title</h1><h2>Subtitle</h2><p>Body</p></body></html>`;
    const result = cleanHtml(html);
    expect(result).toMatch(/^# Title/m);
    expect(result).toMatch(/^## Subtitle/m);
  });

  it('formats list items with dash', () => {
    const html = `<html><body><ul><li>Item one</li><li>Item two</li></ul></body></html>`;
    const result = cleanHtml(html);
    expect(result).toMatch(/^- Item one/m);
    expect(result).toMatch(/^- Item two/m);
  });

  it('returns empty string for empty body', () => {
    expect(cleanHtml('<html><body></body></html>')).toBe('');
  });

  it('prefers main over body for content extraction', () => {
    const html = `<html><body><p>Noise</p><main><p>Main</p></main></body></html>`;
    const result = cleanHtml(html);
    expect(result).toContain('Main');
    expect(result).not.toContain('Noise');
  });

  it('truncates at nearest line boundary, not mid-line', () => {
    const html = `<html><body><p>First</p><p>Second paragraph here</p></body></html>`;
    // "First" is 5 chars, then \n\n, then "Second paragraph here"
    // With limit=8, mid-word cut would give "First\n\nS"
    // Fixed: should cut at the \n before "Second"
    const result = cleanHtml(html, { maxContentLength: 8 });
    expect(result.trimEnd()).toBe('First');
    expect(result).not.toContain('Second');
  });

  it('closes an open fenced code block when truncating', () => {
    const lines = Array.from({ length: 10 }, (_, i) => `line${i + 1}`).join('\n');
    const html = `<html><body><pre>${lines}</pre><p>After the code</p></body></html>`;
    // The fenced block opens with ``` but the closing ``` may be cut off
    const result = cleanHtml(html, { maxContentLength: 25 });
    const fenceCount = (result.match(/^```/gm) ?? []).length;
    expect(fenceCount).toBe(2); // opening + forced closing
  });
});
