/**
 * BM25 词元化（中文感知）：
 * Intl.Segmenter 词级分词，中文长词额外补二元组提升召回，
 * 拉丁词整体小写化。写入侧与查询侧共用，保证 tsvector/tsquery 词表一致。
 */
const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });

const CJK_RE = /^[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+$/u;
const WORD_CHAR_RE = /^[\p{L}\p{N}]+$/u;

export function tokenizeBm25(text: string): string[] {
  const tokens: string[] = [];
  const seen = new Set<string>();
  const push = (token: string): void => {
    if (token.length === 0 || seen.has(token)) return;
    seen.add(token);
    tokens.push(token);
  };
  for (const seg of segmenter.segment(text.normalize('NFKC'))) {
    const word = seg.segment.trim();
    if (word.length === 0) continue;
    if (CJK_RE.test(word)) {
      push(word);
      for (let i = 0; i + 2 <= word.length; i += 1) {
        push(word.slice(i, i + 2));
      }
      continue;
    }
    const latin = word.toLowerCase();
    if (latin.length >= 2 && WORD_CHAR_RE.test(latin)) push(latin);
  }
  return tokens;
}

/** 写入 bm25_terms 列的空格分隔词元串 */
export function bm25TermsOf(text: string): string {
  return tokenizeBm25(text).join(' ');
}

/** 查询侧 tsquery 输入：词元以 OR 连接，仅保留词元安全字符 */
export function bm25QueryOf(text: string): string {
  return tokenizeBm25(text)
    .filter((t: string) => WORD_CHAR_RE.test(t))
    .join(' | ');
}
