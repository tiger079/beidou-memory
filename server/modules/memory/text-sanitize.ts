/**
 * 写库前文本清洗：剔除孤立代理项（lone surrogate）等无法编码为合法 UTF-8 的字符。
 * 根因：AI 插件输出可能含被截断的多字节字符，postgres 驱动写入时产生
 * SQLSTATE 22021（invalid byte sequence for encoding UTF8），读取长前缀时才爆出。
 */
export function sanitizeUtf8(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += text.slice(i, i + 2);
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      i += 1;
      continue;
    }
    out += text.charAt(i);
    i += 1;
  }
  return out;
}
