import { describe, it, expect } from 'vitest';
import { formatContent } from '../../src/services/cleaner.js';

const HTML = `<html><head><title>Test</title></head><body>
  <nav>Nav noise</nav>
  <main><h1>Hello</h1><p>World</p><ul><li>Item</li></ul></main>
</body></html>`;

describe('formatContent', () => {
  it('markdown format — default — returns markdown with heading markers', () => {
    const result = formatContent(HTML, 'markdown');
    expect(result).toMatch(/^# /m);
    expect(result).toContain('Hello');
    expect(result).toContain('World');
    expect(result).not.toContain('Nav noise');
  });

  it('markdown is the default when no format provided', () => {
    const result = formatContent(HTML);
    expect(result).toMatch(/^# /m);
  });

  it('text format — strips heading markers, list dashes', () => {
    const result = formatContent(HTML, 'text');
    expect(result).not.toMatch(/^#/m);
    expect(result).not.toMatch(/^-\s/m);
    expect(result).toContain('Hello');
    expect(result).toContain('World');
  });

  it('html format — returns HTML with noise removed', () => {
    const result = formatContent(HTML, 'html');
    expect(result).toContain('<h1>');
    expect(result).not.toContain('<nav>');
    expect(result).toContain('Hello');
  });

  it('raw format — returns original HTML untouched', () => {
    const result = formatContent(HTML, 'raw');
    expect(result).toContain('<nav>Nav noise</nav>');
    expect(result).toContain('<h1>Hello</h1>');
  });

  it('text format — strips fenced code blocks markers but keeps content', () => {
    const codeHtml = '<html><body><pre>const x = 1;</pre></body></html>';
    const result = formatContent(codeHtml, 'text');
    expect(result).toContain('const x = 1;');
    expect(result).not.toContain('```');
  });
});
