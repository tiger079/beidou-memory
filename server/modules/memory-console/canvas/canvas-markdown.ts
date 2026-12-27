/**
 * 常驻小画布 / 窗口小账本的纯文本操作与引用提取（借鉴 cortico-self-mem 的
 * SELF.md 与 LEDGER.md 语义）：只做确定性文本变换，无 IO，可单测。
 *
 * 动作约定：
 * - promote：向指定小节追加一条 `- ` 列表项（小节不存在时新建）
 * - rewrite：唯一匹配替换片段（多处命中必须报歧义，绝不猜一处改）
 * - evict：唯一匹配删除片段（可留指针行）
 * - 账本 set/append/replace：按小节覆盖 / 末尾追加 / 唯一片段替换
 *
 * 引用：只识别 `mem:<uuid>` 与 `skill:<uuid>`，提取前先剥掉代码块与行内代码，
 * 避免文档里的示例污染引用校验。
 */

export type CanvasMarkdownErrorCode =
  | 'EMPTY_OLD_TEXT'
  | 'EMPTY_NEW_TEXT'
  | 'AMBIGUOUS_MATCH'
  | 'NOT_FOUND';

export class CanvasMarkdownError extends Error {
  readonly code: CanvasMarkdownErrorCode;

  constructor(code: CanvasMarkdownErrorCode, message: string) {
    super(message);
    this.name = 'CanvasMarkdownError';
    this.code = code;
  }
}

const normalize = (value: string): string =>
  String(value ?? '').replace(/\r\n/g, '\n');

const squashBlankLines = (value: string): string =>
  value.replace(/\n{3,}/g, '\n\n');

const FINALIZE = (value: string): string =>
  `${squashBlankLines(value).trimEnd()}\n`;

/** 字符数口径与硬预算一致：JS 字符串长度（UTF-16 码元） */
export function countChars(value: string): number {
  return String(value ?? '').length;
}

/** 向画布指定小节追加一条内容；小节不存在时新建 `## heading` */
export function insertIntoCanvas(
  canvas: string,
  headingHint: string,
  line: string,
): string {
  const md = normalize(canvas).trim();
  const rawLine = normalize(line).trim();
  const cleanLine = /^[-*#]\s/.test(rawLine) ? rawLine : `- ${rawLine}`;
  const heading = normalize(headingHint).trim().replace(/^#+\s*/, '');
  if (heading.length === 0) {
    return FINALIZE(md.length > 0 ? `${md}\n${cleanLine}` : cleanLine);
  }

  const lines = md.length > 0 ? md.split('\n') : [];
  let headerIdx = -1;
  let headerLevel = 2;
  for (let i = 0; i < lines.length; i += 1) {
    const hm = /^(#{1,6})\s+(.+?)\s*$/.exec(lines[i]);
    if (hm === null || hm[1].length === 1) continue;
    if (hm[2].trim().toLowerCase() === heading.toLowerCase()) {
      headerIdx = i;
      headerLevel = hm[1].length;
      break;
    }
  }
  if (headerIdx < 0) {
    const prefix = md.length > 0 ? `${md}\n\n` : '';
    return FINALIZE(`${prefix}## ${heading}\n${cleanLine}`);
  }

  let nextIdx = lines.length;
  for (let i = headerIdx + 1; i < lines.length; i += 1) {
    const hm = /^(#{1,6})\s+/.exec(lines[i]);
    if (hm !== null && hm[1].length <= headerLevel) {
      nextIdx = i;
      break;
    }
  }
  const block = lines.slice(headerIdx + 1, nextIdx);
  while (block.length > 0 && block[block.length - 1].trim() === '') {
    block.pop();
  }
  block.push(cleanLine);
  const rebuilt = [
    ...lines.slice(0, headerIdx + 1),
    ...block,
    ...(nextIdx < lines.length ? ['', ...lines.slice(nextIdx)] : []),
  ];
  return FINALIZE(rebuilt.join('\n'));
}

/** 唯一匹配替换画布片段（容忍列表项 `- ` 前缀差异）；多处命中报歧义 */
export function replaceOnCanvas(
  canvas: string,
  oldText: string,
  newText: string,
): string {
  const haystack = normalize(canvas);
  const needle = normalize(oldText).trim();
  if (needle.length === 0) {
    throw new CanvasMarkdownError('EMPTY_OLD_TEXT', '需要提供要替换的原文片段 oldText');
  }
  const replacement = normalize(newText);
  if (needle === '*') {
    if (replacement.trim().length === 0) {
      throw new CanvasMarkdownError('EMPTY_NEW_TEXT', 'newText 不能为空');
    }
    return FINALIZE(replacement.trim());
  }

  const candidates = /^[-*]\s/.test(needle) ? [needle] : [`- ${needle}`, needle];
  for (const cand of candidates) {
    const idx = haystack.indexOf(cand);
    if (idx < 0) continue;
    if (haystack.indexOf(cand, idx + cand.length) >= 0) {
      throw new CanvasMarkdownError(
        'AMBIGUOUS_MATCH',
        'oldText 在画布中匹配到多处，请补充更多上下文后再提交',
      );
    }
    let rep = replacement;
    if (cand.startsWith('- ') && rep.trim().length > 0 && !/^[-*#]\s/.test(rep.trimStart())) {
      rep = `- ${rep.trimStart()}`;
    }
    let start = idx;
    let end = idx + cand.length;
    let replacementText = rep;
    if (rep.trim().length === 0) {
      if (haystack[end] === '\n') end += 1;
      else if (start > 0 && haystack[start - 1] === '\n') start -= 1;
      replacementText = '';
    }
    const next = haystack.slice(0, start) + replacementText + haystack.slice(end);
    return FINALIZE(next);
  }

  const stripBullet = (value: string): string => value.trim().replace(/^[-*]\s+/, '');
  const lines = haystack.split('\n');
  const needleLines = needle.split('\n').map(stripBullet);
  const matches: number[] = [];
  for (let i = 0; i <= lines.length - needleLines.length; i += 1) {
    if (needleLines.every((line, j) => stripBullet(lines[i + j]) === line)) {
      matches.push(i);
    }
  }
  if (matches.length === 1) {
    const idx = matches[0];
    const repLines =
      replacement.trim().length > 0 ? replacement.trim().split('\n') : [];
    if (
      repLines.length > 0 &&
      /^\s*[-*]\s+/.test(lines[idx]) &&
      !/^\s*[-*#]\s/.test(repLines[0])
    ) {
      repLines[0] = `- ${repLines[0].trimStart()}`;
    }
    const out = [
      ...lines.slice(0, idx),
      ...repLines,
      ...lines.slice(idx + needleLines.length),
    ];
    return FINALIZE(out.join('\n'));
  }
  if (matches.length > 1) {
    throw new CanvasMarkdownError(
      'AMBIGUOUS_MATCH',
      'oldText 在画布中匹配到多行，请补充更多上下文后再提交',
    );
  }
  throw new CanvasMarkdownError(
    'NOT_FOUND',
    '画布中找不到 oldText，请先读取最新画布确认原文',
  );
}

/** 覆盖小账本指定小节（不存在则新建） */
export function setMarkdownSection(
  base: string,
  section: string,
  body: string,
): string {
  const md = normalize(base).trimEnd();
  const rawHeading = normalize(section).trim().replace(/^#+\s*/, '');
  if (rawHeading.length === 0) {
    throw new CanvasMarkdownError('EMPTY_OLD_TEXT', 'section 不能为空');
  }
  const lines = md.length > 0 ? md.split('\n') : [];
  let headerIdx = -1;
  let headerLevel = 2;
  for (let i = 0; i < lines.length; i += 1) {
    const hm = /^(#{1,6})\s+(.+?)\s*$/.exec(lines[i]);
    if (hm === null || hm[1].length === 1) continue;
    if (hm[2].trim().toLowerCase() === rawHeading.toLowerCase()) {
      headerIdx = i;
      headerLevel = hm[1].length;
      break;
    }
  }
  const bodyLines = normalize(body).trim().length > 0 ? normalize(body).trim().split('\n') : [];
  if (headerIdx < 0) {
    const prefix = lines.length > 0 ? [...lines, ''] : [];
    return FINALIZE([...prefix, `## ${rawHeading}`, ...bodyLines].join('\n'));
  }
  let nextIdx = lines.length;
  for (let i = headerIdx + 1; i < lines.length; i += 1) {
    const hm = /^(#{1,6})\s+/.exec(lines[i]);
    if (hm !== null && hm[1].length <= headerLevel) {
      nextIdx = i;
      break;
    }
  }
  const rebuilt = [
    ...lines.slice(0, headerIdx + 1),
    ...bodyLines,
    ...(nextIdx < lines.length ? ['', ...lines.slice(nextIdx)] : []),
  ];
  return FINALIZE(rebuilt.join('\n'));
}

/** 追加到小账本末尾（与上文空一行分隔） */
export function appendLedgerText(base: string, text: string): string {
  const current = normalize(base).trimEnd();
  const addition = normalize(text).trim();
  if (addition.length === 0) {
    throw new CanvasMarkdownError('EMPTY_NEW_TEXT', 'append 需要非空 newText');
  }
  return FINALIZE(current.length > 0 ? `${current}\n\n${addition}` : addition);
}

/** 小账本内唯一匹配替换；找不到或多处命中都明确报错 */
export function replaceLedgerSnippet(
  base: string,
  oldText: string,
  newText: string,
): string {
  const current = normalize(base);
  const needle = normalize(oldText).trim();
  if (needle.length === 0) {
    throw new CanvasMarkdownError('EMPTY_OLD_TEXT', 'oldText 不能为空');
  }
  const first = current.indexOf(needle);
  if (first < 0) {
    throw new CanvasMarkdownError(
      'NOT_FOUND',
      '小账本中找不到 oldText，请先读取最新内容',
    );
  }
  if (current.indexOf(needle, first + needle.length) >= 0) {
    throw new CanvasMarkdownError(
      'AMBIGUOUS_MATCH',
      'oldText 在小账本中匹配到多处，请补充更多上下文',
    );
  }
  const rep = normalize(newText);
  return FINALIZE(current.slice(0, first) + rep + current.slice(first + needle.length));
}

const FENCED_CODE_RE = /```[\s\S]*?```/g;
const INLINE_CODE_RE = /`[^`]*`/g;
const REF_RE =
  /\b(?:mem|skill):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

/** 提取 `mem:<uuid>` 与 `skill:<uuid>` 引用（剥代码块，归一为小写） */
export function extractCanvasRefs(text: string): string[] {
  const stripped = normalize(text)
    .replace(FENCED_CODE_RE, ' ')
    .replace(INLINE_CODE_RE, ' ');
  const found = new Set<string>();
  for (const raw of stripped.match(REF_RE) ?? []) {
    found.add(raw.toLowerCase());
  }
  return [...found];
}

/** 给行尾附加来源徽标：已验证 `[mem:…]`，未验证 `[unverified:mem:…]` */
export function attachSourceRef(
  line: string,
  sourceRef: string | undefined,
  unverified: readonly string[],
): string {
  const clean = String(sourceRef ?? '')
    .trim()
    .replace(/^\[|\]$/g, '');
  if (clean.length === 0) return line;
  if (line.includes(clean)) return line;
  const marked = unverified.includes(clean.toLowerCase())
    ? `[unverified:${clean}]`
    : `[${clean}]`;
  return `${line} ${marked}`;
}
