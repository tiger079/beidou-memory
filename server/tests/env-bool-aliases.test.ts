import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readBoolEnv, readRawEnv } from '@server/common/utils/env';
import { readAnnShadowConfig } from '@server/modules/ai-providers/ann-shadow.config';

/**
 * 布尔环境变量的别名与文档一致性（v1.57.1，回归 P0-1）。
 *
 * 事故：compose / env.example / 设计文档全写 `EMBED_ANN_SHADOW=on`，而 readBoolEnv
 * 只认 true/1 → 解析成默认 false，影子列整体关闭且只打印一条「disabled」，
 * 客户看到的是「配了但不生效」，无任何报错。
 */

const TRUE_VALUES = ['true', 'TRUE', '1', 'on', 'ON', 'yes', 'y'];
const FALSE_VALUES = ['false', 'FALSE', '0', 'off', 'OFF', 'no', 'n'];

test('真值别名全部解析为 true', () => {
  for (const value of TRUE_VALUES) {
    process.env.BOOL_PROBE = value;
    assert.equal(readBoolEnv('BOOL_PROBE', false), true, `${value} 应为 true`);
  }
  delete process.env.BOOL_PROBE;
});

test('假值别名全部解析为 false（默认 true 的开关也能被关掉）', () => {
  for (const value of FALSE_VALUES) {
    process.env.BOOL_PROBE = value;
    assert.equal(readBoolEnv('BOOL_PROBE', true), false, `${value} 应为 false`);
  }
  delete process.env.BOOL_PROBE;
});

test('未设置或非法值回退默认值，原始值可回显', () => {
  delete process.env.BOOL_PROBE;
  assert.equal(readBoolEnv('BOOL_PROBE', true), true);
  assert.equal(readBoolEnv('BOOL_PROBE', false), false);
  assert.equal(readRawEnv('BOOL_PROBE'), '');
  process.env.BOOL_PROBE = 'maybe';
  assert.equal(readBoolEnv('BOOL_PROBE', true), true);
  assert.equal(readBoolEnv('BOOL_PROBE', false), false);
  assert.equal(readRawEnv('BOOL_PROBE'), 'maybe');
  delete process.env.BOOL_PROBE;
});

test('EMBED_ANN_SHADOW=on + 4096 维必须真正启用影子列（P0-1 回归）', () => {
  process.env.EMBED_ANN_SHADOW = 'on';
  process.env.LLM_EMBED_DIMS = '4096';
  try {
    const config = readAnnShadowConfig('openai-compat');
    assert.equal(config.active, true, 'on 必须启用，不能静默退回精确路径');
    assert.equal(config.reason, '');
    assert.equal(config.annDims, 4000);
  } finally {
    delete process.env.EMBED_ANN_SHADOW;
    delete process.env.LLM_EMBED_DIMS;
  }
});

test('未启用时 reason 回显实际原始值而非写死的 off', () => {
  process.env.LLM_EMBED_DIMS = '4096';
  delete process.env.EMBED_ANN_SHADOW;
  try {
    assert.equal(
      readAnnShadowConfig('openai-compat').reason,
      'EMBED_ANN_SHADOW 未设置（默认 off）',
    );
    process.env.EMBED_ANN_SHADOW = 'no';
    assert.equal(
      readAnnShadowConfig('openai-compat').reason,
      'EMBED_ANN_SHADOW=no',
    );
    // 托管形态硬关：即使误配 on 也不查影子列（列不存在会直接报错）
    process.env.EMBED_ANN_SHADOW = 'on';
    assert.equal(readAnnShadowConfig('hosted').active, false);
  } finally {
    delete process.env.EMBED_ANN_SHADOW;
    delete process.env.LLM_EMBED_DIMS;
  }
});

test('env.example 与 compose 里写的 on/off 必须被正确解析（跨文件一致性）', () => {
  const root = process.cwd();
  const envExample = readFileSync(
    join(root, 'deploy/docker/env.example'),
    'utf8',
  );
  const match = /^EMBED_ANN_SHADOW=(on|off)$/mu.exec(envExample);
  assert.notEqual(match, null, 'env.example 应以 EMBED_ANN_SHADOW=on|off 形式给出');
  process.env.EMBED_ANN_SHADOW = match?.[1];
  try {
    assert.equal(
      readBoolEnv('EMBED_ANN_SHADOW', false),
      match?.[1] === 'on',
      '文档写 on 就必须解析为 true',
    );
  } finally {
    delete process.env.EMBED_ANN_SHADOW;
  }

  const compose = readFileSync(
    join(root, 'deploy/docker/docker-compose.yml'),
    'utf8',
  );
  assert.equal(compose.includes('EMBED_ANN_SHADOW: ${EMBED_ANN_SHADOW:-off}'), true);
});
