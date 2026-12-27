/**
 * 常驻小画布 / 窗口小账本纯文本操作单测（v1.96.0）。
 * 覆盖：promote 追加小节、rewrite 唯一匹配与歧义拦截、evict 留指针、
 * 账本 set/append/replace、引用提取（剥代码块）与未验证徽标。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  appendLedgerText,
  attachSourceRef,
  CanvasMarkdownError,
  countChars,
  extractCanvasRefs,
  insertIntoCanvas,
  replaceLedgerSnippet,
  replaceOnCanvas,
  setMarkdownSection,
} from '../modules/memory-console/canvas/canvas-markdown';

const errorCodeOf = (fn: () => void): string => {
  try {
    fn();
  } catch (error) {
    if (error instanceof CanvasMarkdownError) return error.code;
    throw error;
  }
  return 'NO_ERROR';
};

test('promote：小节不存在时新建并追加列表项', () => {
  const out = insertIntoCanvas('', '边界与纪律', '不要改生产库');
  assert.equal(out, '## 边界与纪律\n- 不要改生产库\n');
  const appended = insertIntoCanvas(out, '边界与纪律', '写入前先只读核对');
  assert.equal(
    appended,
    '## 边界与纪律\n- 不要改生产库\n- 写入前先只读核对\n',
  );
});

test('promote：命中既有小节（大小写不敏感），不动其它小节', () => {
  const base = '## Rules\nThe first rule\n\n## Notes\nnote a\n';
  const out = insertIntoCanvas(base, 'rules', 'The second rule');
  assert.equal(
    out,
    '## Rules\nThe first rule\n- The second rule\n\n## Notes\nnote a\n',
  );
});

test('promote：没有小节时追加到画布末尾', () => {
  const out = insertIntoCanvas('\n## A\n- a\n\n', '', '- b');
  assert.equal(out, '## A\n- a\n- b\n');
});

test('rewrite：未带列表符号也能命中列表项，并保持列表形态', () => {
  const base = '## A\n- 旧约定：先备份\n- 其它\n';
  const out = replaceOnCanvas(base, '旧约定：先备份', '新约定：先快照');
  assert.equal(out, '## A\n- 新约定：先快照\n- 其它\n');
});

test('rewrite：旧片段多处命中报歧义，不猜一处改', () => {
  const base = '- 同一条\n- 同一条\n';
  assert.equal(
    errorCodeOf(() => replaceOnCanvas(base, '同一条', '新内容')),
    'AMBIGUOUS_MATCH',
  );
});

test('rewrite：找不到旧片段报 NOT_FOUND；空 oldText 报 EMPTY_OLD_TEXT', () => {
  assert.equal(
    errorCodeOf(() => replaceOnCanvas('- a\n', '不存在', 'x')),
    'NOT_FOUND',
  );
  assert.equal(
    errorCodeOf(() => replaceOnCanvas('- a\n', '   ', 'x')),
    'EMPTY_OLD_TEXT',
  );
});

test('rewrite：oldText=* 时整体覆盖', () => {
  const out = replaceOnCanvas('旧的全部内容\n- x\n', '*', '新的全部内容');
  assert.equal(out, '新的全部内容\n');
});

test('evict：删除命中行，留指针时带 archived 标记行', () => {
  const base = '## A\n- 保留\n- 要退掉\n- 也保留\n';
  const removed = replaceOnCanvas(base, '要退掉', '');
  assert.equal(removed, '## A\n- 保留\n- 也保留\n');
  const pointer = replaceOnCanvas(base, '要退掉', '- 已退居冷库（见 canvas 历史）');
  assert.equal(
    pointer,
    '## A\n- 保留\n- 已退居冷库（见 canvas 历史）\n- 也保留\n',
  );
});

test('账本 set：覆盖指定小节并保留其它小节', () => {
  const base = '## 进度\n- 做到一半\n\n## 避坑\n- 坑 A\n';
  const out = setMarkdownSection(base, '进度', '- 做完了\n- 已验收');
  assert.equal(out, '## 进度\n- 做完了\n- 已验收\n\n## 避坑\n- 坑 A\n');
  const created = setMarkdownSection(out, '下一步', '- 回归测试');
  assert.equal(
    created,
    '## 进度\n- 做完了\n- 已验收\n\n## 避坑\n- 坑 A\n\n## 下一步\n- 回归测试\n',
  );
});

test('账本 set：空 body 仅保留小节标题', () => {
  const out = setMarkdownSection('## A\n- old\n', 'A', '');
  assert.equal(out, '## A\n');
});

test('账本 append：末尾追加并空行分隔；空文本报错', () => {
  const out = appendLedgerText('## 进度\n- a', '- b');
  assert.equal(out, '## 进度\n- a\n\n- b\n');
  assert.equal(
    errorCodeOf(() => appendLedgerText('- a\n', '   ')),
    'EMPTY_NEW_TEXT',
  );
});

test('账本 replace：唯一命中替换；多处命中报歧义；找不到报 NOT_FOUND', () => {
  assert.equal(
    replaceLedgerSnippet('step 1: old\nstep 2: next\n', 'old', 'new'),
    'step 1: new\nstep 2: next\n',
  );
  assert.equal(
    errorCodeOf(() => replaceLedgerSnippet('dup\ndup\n', 'dup', 'x')),
    'AMBIGUOUS_MATCH',
  );
  assert.equal(
    errorCodeOf(() => replaceLedgerSnippet('other\n', 'missing', 'x')),
    'NOT_FOUND',
  );
});

test('引用提取：识别 mem/skill UUID，剥代码块与行内代码，去重小写', () => {
  const text =
    '- 结论见 mem:AAAAAAAA-1111-2222-3333-444444444444\n' +
    '- 技能 skill:bbbbbbbb-2222-3333-4444-555555555555\n' +
    '- 再提一次 mem:aaaaaaaa-1111-2222-3333-444444444444\n' +
    '```\nmem:cccccccc-3333-4444-5555-666666666666\n```\n' +
    '行内 `skill:dddddddd-4444-5555-6666-777777777777` 不算\n';
  assert.deepEqual(extractCanvasRefs(text), [
    'mem:aaaaaaaa-1111-2222-3333-444444444444',
    'skill:bbbbbbbb-2222-3333-4444-555555555555',
  ]);
});

test('来源徽标：已验证与未验证两种形态，已包含引用不重复追加', () => {
  const ref = 'mem:aaaaaaaa-1111-2222-3333-444444444444';
  assert.equal(attachSourceRef('- 结论', ref, []), `- 结论 [${ref}]`);
  assert.equal(
    attachSourceRef('- 结论', ref, [ref]),
    `- 结论 [unverified:${ref}]`,
  );
  assert.equal(
    attachSourceRef(`- 结论 [${ref}]`, ref, []),
    `- 结论 [${ref}]`,
  );
  assert.equal(attachSourceRef('- 结论', undefined, []), '- 结论');
});

test('字符计数：与 JS 字符串长度一致', () => {
  assert.equal(countChars('abc'), 3);
  assert.equal(countChars(''), 0);
});
