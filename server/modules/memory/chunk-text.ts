/**
 * 超长输入分块工具（retain 折叠提取 / 降级重试共用）。
 *
 * 切块语义（对照官方 engine/retain/fold.py 的多条输入折叠）：
 * 1. 优先按段落（\n\n）聚合，单块不超过 maxChars；
 * 2. 单个段落自身超 maxChars 时，先按句号/换行切成小片段再聚合；
 * 3. 小片段仍超 maxChars 时按 maxChars 硬切；
 * 4. 只返回非空块；总长 ≤ maxChars 时返回单块。
 *
 * 示例断言（仅语义说明，不执行）：
 * - chunkText('短文本') → ['短文本']（单块）
 * - chunkText('段落一\n\n段落二\n\n段落三', 6) → ['段落一', '段落二', '段落三']
 * - chunkText('a'.repeat(3000), 2500) → 2 块（单段落无句读，硬切）
 * - chunkText('第一句。第二句。第三句。', 6) → 按句聚合为 ≤6 字符的块
 */

export function chunkText(content: string, maxChars = 2500): string[] {
  const paragraphs: string[] = content
    .split(/\n{2,}/u)
    .map((para: string) => para.trim())
    .filter((para: string) => para.length > 0);
  if (paragraphs.length === 0) return [];

  const chunks: string[] = [];
  let current = '';

  const pushCurrent = (): void => {
    if (current.length > 0) chunks.push(current);
    current = '';
  };

  for (const para of paragraphs) {
    if (para.length > maxChars) {
      pushCurrent();
      const pieces: string[] = splitLongParagraph(para, maxChars);
      for (const piece of pieces) chunks.push(piece);
      continue;
    }
    const separatorLength: number = current.length > 0 ? 2 : 0;
    if (current.length + separatorLength + para.length > maxChars) {
      pushCurrent();
    }
    current = current.length > 0 ? `${current}\n\n${para}` : para;
  }
  pushCurrent();
  return chunks;
}

/** 单段落超限时按句号/感叹号/问号/换行切小片段再聚合；片段仍超限则硬切 */
function splitLongParagraph(para: string, maxChars: number): string[] {
  const segments: string[] = para
    .split(/(?<=[。！？!?])|\n/u)
    .filter((seg: string) => seg.length > 0);
  const pieces: string[] = [];
  let buffer = '';

  for (const segment of segments) {
    if (segment.length > maxChars) {
      if (buffer.length > 0) {
        pieces.push(buffer);
        buffer = '';
      }
      for (let i = 0; i < segment.length; i += maxChars) {
        pieces.push(segment.slice(i, i + maxChars));
      }
      continue;
    }
    if (buffer.length + segment.length > maxChars) {
      pieces.push(buffer);
      buffer = '';
    }
    buffer += segment;
  }
  if (buffer.length > 0) pieces.push(buffer);

  if (pieces.length === 0) {
    for (let i = 0; i < para.length; i += maxChars) {
      pieces.push(para.slice(i, i + maxChars));
    }
  }
  return pieces;
}
