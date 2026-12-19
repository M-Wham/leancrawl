import { describe, it, expect } from 'vitest';
import { extractBySchema } from '../../src/services/extractor.js';

describe('extractBySchema', () => {
  it('extracts string fields by key name pattern', () => {
    const content = 'Author: Jane Doe\nTitle: Some Article';
    const schema = { properties: { author: { type: 'string' }, title: { type: 'string' } } };
    const result = extractBySchema(content, schema);
    expect(result.author).toBe('Jane Doe');
    expect(result.title).toBe('Some Article');
  });

  it('extracts number fields', () => {
    const content = 'Price: $42.99';
    const schema = { properties: { price: { type: 'number' } } };
    const result = extractBySchema(content, schema);
    expect(result.price).toBe(42.99);
  });

  it('returns null for fields not found', () => {
    const content = 'Some content without matching fields';
    const schema = { properties: { missing: { type: 'string' } } };
    const result = extractBySchema(content, schema);
    expect(result.missing).toBeNull();
  });

  it('extracts array fields by splitting on commas', () => {
    const content = 'Tags: javascript, typescript, node';
    const schema = { properties: { tags: { type: 'array' } } };
    const result = extractBySchema(content, schema);
    expect(result.tags).toEqual(['javascript', 'typescript', 'node']);
  });
});
