const CJK_RE = /[\u3000-\u9fff\ua000-\ua48f\uac00-\ud7af\uf900-\ufaff]/g;
// eslint-disable-next-line no-control-regex
const ASCII_RE = /[\x00-\x7f]/g;

// CJK: ~1 char/token  |  ASCII: ~4 chars/token  |  Other Unicode: ~3 chars/token
export function estimateTokens(text: string): number {
  if (!text) return 0;
  const cjkCount = text.length - text.replace(CJK_RE, '').length;
  const asciiCount = text.length - text.replace(ASCII_RE, '').length;
  const otherCount = text.length - cjkCount - asciiCount;
  return Math.ceil(cjkCount + asciiCount / 4 + otherCount / 3);
}
