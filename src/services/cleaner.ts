import * as cheerio from 'cheerio';
import type { AnyNode } from 'domhandler';
import type { ContentFormat, ContentFilters } from '../types/index.js';

/** If the content is already JSON, return it formatted rather than HTML-parsing it */
function tryJsonPassthrough(raw: string): string | null {
  const trimmed = raw.trimStart();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return null;
  }
}

/**
 * Extract text from an element, replacing inline <code> children with
 * backtick-wrapped text so semantic meaning is preserved in the output.
 */
function extractText(el: AnyNode, $: cheerio.CheerioAPI): string {
  const clone = $(el).clone();
  clone.find('code').each((_i, codeEl) => {
    const codeText = $(codeEl).text().trim();
    if (codeText) $(codeEl).replaceWith(` \`${codeText}\` `);
  });
  return clone.text().replace(/\s+/g, ' ').trim();
}

/**
 * Format a <table> as label: value pairs (for infoboxes / key-value tables)
 * or as a simple markdown table (for data tables with a header row).
 */
function formatTable(tableEl: AnyNode, $: cheerio.CheerioAPI): string[] {
  const lines: string[] = [];
  const rows = $(tableEl).find('tr');

  // Detect if this looks like a data table (has <th> in first row across columns)
  const firstRowHeaders = $(rows[0]).find('th');
  const isDataTable = firstRowHeaders.length > 1;

  if (isDataTable) {
    // Markdown table format
    const headers = firstRowHeaders.map((_i, th) => extractText(th as AnyNode, $)).get();
    lines.push(`| ${headers.join(' | ')} |`);
    lines.push(`| ${headers.map(() => '---').join(' | ')} |`);
    rows.slice(1).each((_i, tr) => {
      const cells = $(tr).find('td, th').map((_j, cell) => extractText(cell as AnyNode, $)).get();
      if (cells.some(c => c)) lines.push(`| ${cells.join(' | ')} |`);
    });
  } else {
    // Key-value infobox format: th = label, td = value
    rows.each((_i, tr) => {
      const th = $(tr).find('th').first();
      const td = $(tr).find('td').first();
      const label = th.length ? extractText(th[0] as AnyNode, $) : '';
      const value = td.length ? extractText(td[0] as AnyNode, $) : '';
      if (label && value) lines.push(`${label}: ${value}`);
      else if (value) lines.push(value);
      else if (label) lines.push(label);
    });
  }

  return lines.filter(l => l.trim());
}

const BLOCK_ELEMENTS = 'div, p, ul, ol, table, blockquote, pre, section, article, header, footer, nav, aside, h1, h2, h3, h4, h5, h6, dl, figure, form, fieldset, details, main, hr';

const NOISE_SELECTORS = [
  'script', 'style', 'noscript', 'iframe',
  'nav', 'body > header', 'footer', 'aside',
  '[role="navigation"]', '[role="banner"]', '[role="contentinfo"]',
  '.nav', '.navbar', '.sidebar', '.footer', '.header', '.menu', '.ad', '.ads',
  '[class*="cookie"]', '[class*="popup"]', '[class*="modal"]', '[id*="cookie"]',
  // Reference/footnote lists (Wikipedia, MediaWiki, academic sites)
  'ol.references', '.reflist', '.mw-references-wrap', '.footnotes',
];

// Section headings whose entire content block is boilerplate — strip before processing
const BOILERPLATE_HEADINGS = new Set([
  'references', 'see also', 'external links', 'notes', 'bibliography',
  'further reading', 'footnotes', 'citations', 'sources',
]);

export interface CleanOptions {
  contentFilters?: ContentFilters;
  maxContentLength?: number;
}

function truncateAtLineBoundary(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const cutAt = text.lastIndexOf('\n', limit);
  const truncated = cutAt > 0 ? text.slice(0, cutAt) : text.slice(0, limit);
  const fenceCount = (truncated.match(/^```/gm) ?? []).length;
  return fenceCount % 2 !== 0 ? truncated + '\n```' : truncated;
}

function stripNoise($: cheerio.CheerioAPI): void {
  $(NOISE_SELECTORS.join(', ')).remove();
  $('sup').remove(); // Must remove before text extraction — would appear as [1], [2] etc.
  $('h2, h3').each((_i, el) => {
    // Use only alphanumeric+space chars — strips edit links, IDs, arrows etc.
    const headingText = $(el).text().trim().toLowerCase().replace(/[^a-z\s]/g, '').trim();
    if (!BOILERPLATE_HEADINGS.has(headingText)) return;
    const tag = (el as { tagName: string }).tagName.toLowerCase();
    let next = $(el).next();
    while (next.length && !next.is(tag === 'h2' ? 'h2' : 'h2, h3')) {
      const toRemove = next;
      next = next.next();
      toRemove.remove();
    }
    $(el).remove();
  });
}

export function cleanHtml(html: string, opts: CleanOptions = {}): string {
  const { contentFilters = {}, maxContentLength } = opts;
  const includeTables = contentFilters.includeTables !== false; // default true
  const includeCodeBlocks = contentFilters.includeCodeBlocks !== false; // default true

  const json = tryJsonPassthrough(html);
  if (json !== null) return json;

  const $ = cheerio.load(html);
  stripNoise($);

  const title = $('title').text().trim();

  // Find main content area (check .length to avoid always-truthy empty cheerio objects)
  const contentEl =
    ($('main').length ? $('main').first() : null) ??
    ($('article').length ? $('article').first() : null) ??
    ($('[role="main"]').length ? $('[role="main"]').first() : null) ??
    $('body');

  // Replace all top-level tables in the DOM with formatted <p> lines before the main walk.
  // Nested tables are consumed by their parent's formatTable call and then removed.
  if (includeTables) {
    contentEl.find('table').each((_i, tableEl) => {
      if ($(tableEl).parents('table').length > 0) return; // handled by parent
      const tableLines = formatTable(tableEl as AnyNode, $);
      $(tableEl).replaceWith(tableLines.map(l => `<p data-table-row="1">${l}</p>`).join('\n'));
    });
  } else {
    contentEl.find('table').remove();
  }

  const lines: string[] = [];

  if (title) {
    lines.push(`# ${title}`, '');
  }
  contentEl.find('h1, h2, h3, h4, h5, h6, p, li, blockquote, pre, code, div').each((_i, el) => {
    const tag = (el as { tagName: string }).tagName.toLowerCase();

    // Skip code nodes handled by their parent or excluded by config
    if (tag === 'code' && $(el).closest('pre').length > 0) return;
    if (tag === 'code' && $(el).closest('p, li, blockquote, h1, h2, h3, h4, h5, h6').length > 0) return;
    if (!includeCodeBlocks && (tag === 'pre' || tag === 'code')) return;

    // Only emit text from a <div> if it has no block-level descendants.
    // Parent/wrapper divs are skipped because their .text() concatenates all children,
    // which the walker would also visit individually — producing duplicates.
    if (tag === 'div' && $(el).find(BLOCK_ELEMENTS).length > 0) return;

    // <pre> keeps raw text; everything else uses extractText to embed inline code
    const text = tag === 'pre'
      ? $(el).text().trim()
      : extractText(el as AnyNode, $);
    if (!text) return;

    if (tag === 'h1') lines.push(`# ${text}`);
    else if (tag === 'h2') lines.push(`## ${text}`);
    else if (tag === 'h3') lines.push(`### ${text}`);
    else if (tag === 'h4' || tag === 'h5' || tag === 'h6') lines.push(`#### ${text}`);
    else if (tag === 'li') lines.push(`- ${text}`);
    else if (tag === 'pre') lines.push(`\`\`\`\n${text}\n\`\`\``);
    else if (tag === 'code') lines.push(`\`${text}\``);
    else if (tag === 'blockquote') lines.push(`> ${text}`);
    else lines.push(text);
  });

  const result = lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return maxContentLength ? truncateAtLineBoundary(result, maxContentLength) : result;
}

export function cleanHtmlToHtml(html: string): string {
  const json = tryJsonPassthrough(html);
  if (json !== null) return json;

  const $ = cheerio.load(html);
  stripNoise($);

  // Find main content area (check .length to avoid always-truthy empty cheerio objects)
  const contentEl =
    ($('main').length ? $('main').first() : null) ??
    ($('article').length ? $('article').first() : null) ??
    ($('[role="main"]').length ? $('[role="main"]').first() : null) ??
    $('body');

  return contentEl.html()?.trim() ?? '';
}

/**
 * Strip markdown formatting from cleaned markdown output, producing plain text.
 */
function stripMarkdownFormatting(md: string): string {
  return md
    .replace(/^#{1,6}\s+/gm, '')           // headings
    .replace(/^-\s+/gm, '')                 // list items
    .replace(/^>\s+/gm, '')                 // blockquotes
    .replace(/^```[\s\S]*?^```/gm, (m) =>  // fenced code blocks → keep content
      m.replace(/^```[^\n]*\n?/gm, '').replace(/```$/gm, ''))
    .replace(/`([^`]+)`/g, '$1')            // inline code
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Format HTML content according to the requested format.
 *   markdown — cleaned markdown (default)
 *   text     — plain text, no formatting markers
 *   html     — noise-removed HTML, structure preserved
 *   raw      — original HTML, untouched
 */
export function formatContent(html: string, format: ContentFormat = 'markdown', opts: CleanOptions = {}): string {
  switch (format) {
    case 'raw':
      return html;
    case 'html':
      return cleanHtmlToHtml(html);
    case 'text':
      return stripMarkdownFormatting(cleanHtml(html, opts));
    case 'markdown':
    default:
      return cleanHtml(html, opts);
  }
}
