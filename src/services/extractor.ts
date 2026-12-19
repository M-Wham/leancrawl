export function extractBySchema(
  content: string,
  schema: Record<string, unknown>,
): Record<string, unknown> {
  const properties = (schema.properties ?? schema) as Record<string, { type?: string; description?: string }>;
  const result: Record<string, unknown> = {};
  const lines = content.split('\n');

  for (const [key, def] of Object.entries(properties)) {
    const type = def?.type ?? 'string';
    const aliases = [key, def?.description ?? ''].filter(Boolean).map(s => s.toLowerCase());

    for (const line of lines) {
      const lower = line.toLowerCase();
      const matched = aliases.some(alias => lower.includes(alias));
      if (!matched) continue;

      const valueMatch = line.match(/[:–—-]\s*(.+)$/);
      if (!valueMatch) continue;

      const raw = valueMatch[1].trim();

      if (type === 'number' || type === 'integer') {
        const num = parseFloat(raw.replace(/[^0-9.-]/g, ''));
        if (!isNaN(num)) { result[key] = num; break; }
      } else if (type === 'boolean') {
        result[key] = /true|yes|1/i.test(raw);
        break;
      } else if (type === 'array') {
        result[key] = raw.split(/[,;]/).map(s => s.trim()).filter(Boolean);
        break;
      } else {
        result[key] = raw;
        break;
      }
    }

    // Ensure every schema key is present — callers rely on null vs. absent key to detect missing fields
    if (!(key in result)) result[key] = null;
  }

  return result;
}
