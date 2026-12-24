import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decideVectorQuery } from '@server/modules/memory/recall/vector-query-strategy';
import type { AnnShadowConfig } from '@server/modules/ai-providers/ann-shadow.config';

/**
 * 向量通道策略边界（v1.57.4）。
 *
 * 共享核心召回路径不得自己判断「托管 / 自部署」：分派收在
 * `recall/vector-query-strategy.ts`，`channel-vector.ts` 只按 plan 执行。
 */

function shadowConfig(active: boolean): AnnShadowConfig {
  return {
    active,
    reason: active ? '' : 'EMBED_ANN_SHADOW 未设置（默认 off）',
    dims: 4096,
    annDims: 4000,
    candidates: 100,
    efSearch: 100,
    maxScanTuples: 20000,
  };
}

test('配置关闭时走原列精确路径（与改造前一致）', () => {
  assert.deepEqual(decideVectorQuery(shadowConfig(false), true), {
    kind: 'exact',
  });
});

test('配置开启但影子索引不可用时也退回精确路径', () => {
  // 缺索引的 ANN 是全表扫 halfvec + 全量重排，比精确查询更贵
  assert.deepEqual(decideVectorQuery(shadowConfig(true), false), {
    kind: 'exact',
  });
});

test('配置开启且索引就绪才走影子列，并把配置原样带出', () => {
  const config = shadowConfig(true);
  const plan = decideVectorQuery(config, true);
  assert.equal(plan.kind, 'ann-shadow');
  if (plan.kind === 'ann-shadow') assert.equal(plan.config, config);
});

test('channel-vector 不再直接依赖影子列配置（分派已收口）', () => {
  const raw = readFileSync(
    join(process.cwd(), 'server/modules/memory/recall/channel-vector.ts'),
    'utf8',
  );
  // 只看代码：文件头注释仍会解释自部署钩子的默认关闭语义
  const code = raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  for (const forbidden of [
    'ann-shadow.config',
    'readAnnShadowConfig',
    'EMBED_ANN_SHADOW',
  ]) {
    assert.equal(
      code.includes(forbidden),
      false,
      `channel-vector.ts 又出现了自部署判断：${forbidden}`,
    );
  }
  assert.equal(code.includes('selectVectorQuery('), true);
});
