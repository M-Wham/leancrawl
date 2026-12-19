import { describe, it, expect } from 'vitest';
import { cleanHtml } from '../../src/services/cleaner.js';

describe('cleanHtml edge cases', () => {
  it('handles malformed / unclosed tags gracefully', () => {
    const html = '<html><body><p>Open paragraph<div>Nested</body>';
    expect(() => cleanHtml(html)).not.toThrow();
  });

  it('handles completely empty document', () => {
    expect(cleanHtml('')).toBe('');
    expect(cleanHtml('<html></html>')).toBe('');
  });

  it('handles unicode and emoji', () => {
    const html = '<html><body><p>Hello 🌍 世界</p></body></html>';
    const result = cleanHtml(html);
    expect(result).toContain('🌍');
    expect(result).toContain('世界');
  });

  it('does not double-wrap code inside pre', () => {
    const html = '<html><body><pre><code>const x = 1;</code></pre></body></html>';
    const result = cleanHtml(html);
    // Should have exactly one triple-backtick block, not two
    const fenceCount = (result.match(/```/g) ?? []).length;
    expect(fenceCount).toBe(2); // opening + closing
    expect(result).toContain('const x = 1;');
  });

  it('renders inline code with single backticks', () => {
    const html = '<html><body><p>Use <code>fetch()</code> to load data.</p></body></html>';
    const result = cleanHtml(html);
    expect(result).toContain('`fetch()`');
  });

  it('uses article as content area when no main', () => {
    const html = '<html><body><div>Noise</div><article><p>Article content</p></article></body></html>';
    const result = cleanHtml(html);
    expect(result).toContain('Article content');
  });

  it('collapses multiple blank lines', () => {
    const html = '<html><body><p>A</p><p>B</p><p>C</p></body></html>';
    const result = cleanHtml(html);
    expect(result).not.toMatch(/\n{3,}/);
  });

  it('strips class-based noise selectors', () => {
    const html = '<html><body><div class="navbar">Nav</div><main><p>Content</p></main></body></html>';
    const result = cleanHtml(html);
    expect(result).not.toContain('Nav');
    expect(result).toContain('Content');
  });

  // Bug 2 — header scoping
  it('preserves section-level <header> inside article', () => {
    const html = `<html><body>
      <header><nav>Site nav</nav></header>
      <article>
        <header><h2>Article Header</h2><p>Byline info</p></header>
        <p>Article body</p>
      </article>
    </body></html>`;
    const result = cleanHtml(html);
    expect(result).toContain('Article Header');
    expect(result).toContain('Byline info');
    expect(result).not.toContain('Site nav');
  });

  it('still removes page-level <header> (direct child of body)', () => {
    const html = `<html><body>
      <header>Page Header Noise</header>
      <main><p>Content</p></main>
    </body></html>`;
    const result = cleanHtml(html);
    expect(result).not.toContain('Page Header Noise');
    expect(result).toContain('Content');
  });

  // Bug 3 — leaf-div guard
  it('extracts text from leaf divs with no block children', () => {
    const html = `<html><body><main>
      <div>Skill: Flame Damage</div>
      <div>Cost: 2700 Magicka</div>
    </main></body></html>`;
    const result = cleanHtml(html);
    expect(result).toContain('Skill: Flame Damage');
    expect(result).toContain('Cost: 2700 Magicka');
  });

  it('does not duplicate text from parent divs with block children', () => {
    const html = `<html><body><main>
      <div>
        <div>Child A</div>
        <div>Child B</div>
      </div>
    </main></body></html>`;
    const result = cleanHtml(html);
    expect(result).toContain('Child A');
    expect(result).toContain('Child B');
    const lines = result.split('\n').filter(l => l.trim());
    expect(lines).toHaveLength(2);
  });

  it('handles deeply nested div chain without duplication', () => {
    const html = `<html><body><main>
      <div>
        <div>
          <div>Deep leaf</div>
        </div>
      </div>
    </main></body></html>`;
    const result = cleanHtml(html);
    const lines = result.split('\n').filter(l => l.trim());
    expect(lines).toHaveLength(1);
    expect(lines[0]).toBe('Deep leaf');
  });

  it('skips empty and whitespace-only divs', () => {
    const html = `<html><body><main>
      <div>   </div>
      <div></div>
      <div>Real content</div>
    </main></body></html>`;
    const result = cleanHtml(html);
    const lines = result.split('\n').filter(l => l.trim());
    expect(lines).toHaveLength(1);
    expect(lines[0]).toBe('Real content');
  });

  it('handles mixed div and p siblings without duplication', () => {
    const html = `<html><body><main>
      <div>
        <p>Paragraph inside div</p>
        <div>Sibling leaf div</div>
      </div>
    </main></body></html>`;
    const result = cleanHtml(html);
    expect(result).toContain('Paragraph inside div');
    expect(result).toContain('Sibling leaf div');
    const lines = result.split('\n').filter(l => l.trim());
    expect(lines).toHaveLength(2);
  });

  it('extracts div content with inline elements (span, strong)', () => {
    const html = `<html><body><main>
      <div><span>Damage:</span> <strong>450</strong></div>
    </main></body></html>`;
    const result = cleanHtml(html);
    expect(result).toContain('Damage:');
    expect(result).toContain('450');
  });

  it('preserves newlines and indentation inside pre blocks', () => {
    const html = `<html><body><pre>function foo() {
  return 42;
}</pre></body></html>`;
    const result = cleanHtml(html);
    expect(result).toContain('function foo() {');
    expect(result).toContain('  return 42;');
    expect(result).toMatch(/^```/m);
  });
});
