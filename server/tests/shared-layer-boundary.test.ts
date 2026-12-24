import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * 共享层（托管与自部署共用）的反向边界（v1.57.3）。
 *
 * 正向断言只管「自部署入口别依赖平台包」；这条管反方向：共享文件不得 import
 * 自部署专属模块。两者缺一，「线上迭代踩自部署假设」就会反复发生。
 *
 * 断言对象是脚本文本（scripts/*.mjs 不在 tsconfig 的 include 里，不 import）。
 */

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf8');
}

test('共享层三个根与自部署白名单已登记在单一事实源', () => {
  const source = read('scripts/platform-aliases.mjs');
  for (const entry of [
    "export const SHARED_LAYER_ROOTS",
    "'server/modules',",
    "'shared',",
    "'client/src/api',",
    "export const LOCAL_ONLY_IMPORT_PATTERNS",
    "export const SHARED_LAYER_ALLOWED_LOCAL_MODULES",
    "'server/modules/ai-providers/ann-shadow.config.ts',",
    'export const SHARED_HOOK_MARKER = \'托管分支永不激活\'',
    "export const LOCAL_ONLY_SELF_PATHS = ['server/modules/setup']",
  ]) {
    assert.equal(source.includes(entry), true, `单一事实源缺少：${entry}`);
  }
});

test('反向断言的拦截模式覆盖三类自部署路径', () => {
  const source = read('scripts/platform-aliases.mjs');
  for (const keyword of [
    'platform\\/adapters\\/local',
    'ann-shadow',
    'setup\\/',
  ]) {
    assert.equal(source.includes(keyword), true, `缺少对 ${keyword} 的拦截`);
  }
});

test('共享 MemoryModule 不再直连自部署通知适配（已改注册表）', () => {
  const rel = 'server/modules/memory/memory.module.ts';
  const content = readFileSync(join(process.cwd(), rel), 'utf8');
  assert.equal(
    content.includes('platform/adapters/local'),
    false,
    '共享模块 import 了自部署适配目录',
  );
  assert.equal(content.includes('getLocalNotifierFactory'), true);
});

test('check-portability 已把反向断言接进通过条件', () => {
  const content = readFileSync(
    join(process.cwd(), 'scripts/selfhost/check-portability.mjs'),
    'utf8',
  );
  assert.equal(content.includes('function checkSharedLayerLocalImports()'), true);
  assert.equal(content.includes('const sharedLayerProblems ='), true);
  assert.equal(content.includes('sharedLayerProblems.length === 0'), true);
});
