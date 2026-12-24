#!/usr/bin/env node
/**
 * check-db-render.mjs — 不需要 docker 的渲染断言（e2e 门禁的沙箱侧替代）。
 *
 * 为什么单独有它：`e2e-smoke.sh` 与 `verify-db-replay.mjs` 都要 docker，而 AI 沙箱没有；
 * 但「render-initdb.sh 把影子索引一起注释掉」这类 bug 一旦上线就是全新空卷重启死锁，
 * 必须在改 `deploy/db` 的当下就能被拦住。这里只跑 bash 渲染 + 文本断言。
 *
 * 断言的三件事：
 * 1) ≤2000 维：原列 HNSW 索引保留、零跳过标记
 * 2) >2000 维：原列 HNSW 索引被整条注释，且跳过计数 = 3（日志不虚报）
 * 3) >2000 维 + EMBED_ANN_SHADOW=on：影子列文件纳入回放，三条 `idx_*_embedding_ann`
 *    **未被注释**（halfvec 上限 4000），且不产生跳过标记
 *
 * 退出码：0 通过；1 断言失败。无外部依赖（只调 bash）。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const RENDER = join(ROOT, 'deploy', 'db', 'render-initdb.sh');

const failures = [];

function fail(message) {
  failures.push(message);
}

function render(dims, shadow) {
  const outDir = mkdtempSync(join(tmpdir(), `render-${dims}-${shadow}-`));
  const result = spawnSync('bash', [RENDER, outDir], {
    encoding: 'utf8',
    env: { ...process.env, LLM_EMBED_DIMS: String(dims), EMBED_ANN_SHADOW: shadow },
  });
  if (result.status !== 0) {
    fail(`渲染失败（dims=${dims} shadow=${shadow}）：${result.stderr.trim()}`);
    return null;
  }
  return { outDir, stdout: result.stdout, stderr: result.stderr };
}

function read(file) {
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

function count(text, pattern) {
  return (text.match(pattern) ?? []).length;
}

const HNSW_STMT = /^CREATE\s+(?:UNIQUE\s+)?INDEX\b.*\bUSING\s+hnsw\b/gim;
const SKIP_MARK = /^-- \[跳过\]/gm;

function assertSmallDimensions() {
  const out = render(1024, 'off');
  if (out === null) return;
  const tables = read(join(out.outDir, '01-tables.sql'));
  const markers = count(tables, SKIP_MARK);
  if (markers !== 0) fail(`1024 维不应跳过任何索引，实际 ${markers} 条`);
  const hnsw = `${tables}${read(join(out.outDir, '02-functions.sql'))}`.match(
    HNSW_STMT,
  );
  if ((hnsw?.length ?? 0) < 3) {
    fail(`1024 维应保留 3 条原列 HNSW 索引，实际 ${hnsw?.length ?? 0}`);
  }
  if (out.stdout.includes('跳过')) fail('1024 维的日志不应出现「跳过」');
  rmSync(out.outDir, { recursive: true, force: true });
}

function assertLargeDimensions() {
  const out = render(4096, 'off');
  if (out === null) return;
  const tables = read(join(out.outDir, '01-tables.sql'));
  const markers = count(tables, SKIP_MARK);
  if (markers !== 3) fail(`4096 维应跳过 3 条原列 HNSW 索引，实际 ${markers}`);
  if (HNSW_STMT.test(tables)) {
    fail('4096 维仍有未注释的原列 HNSW 索引（initdb 会失败）');
  }
  if (!out.stdout.includes('跳过 3 条原列 HNSW 索引')) {
    fail(`跳过计数日志与实际不符：${out.stdout.trim()}`);
  }
  if (existsSync(join(out.outDir, 'local/ann-shadow.sql'))) {
    fail('未开启影子列时不应回放 local/ann-shadow.sql');
  }
  rmSync(out.outDir, { recursive: true, force: true });
}

function assertShadowKeepsAnnIndexes() {
  const out = render(4096, 'on');
  if (out === null) return;
  const annFile = join(out.outDir, 'local/ann-shadow.sql');
  if (!existsSync(annFile)) {
    fail('EMBED_ANN_SHADOW=on 且 4096 维时应回放 local/ann-shadow.sql');
    return;
  }
  const ann = read(annFile);
  const live = count(ann, /^CREATE INDEX IF NOT EXISTS idx_\w*_ann/gm);
  const commented = count(ann, /^-- CREATE INDEX IF NOT EXISTS idx_\w*_ann/gm);
  if (live !== 3) fail(`影子索引应保留 3 条，实际 ${live} 条（注释掉 ${commented}）`);
  if (commented !== 0) fail('影子索引被 HNSW 维度规则误注释');
  if (count(ann, SKIP_MARK) !== 0) fail('影子列文件不应产生跳过标记');
  const tables = read(join(out.outDir, '01-tables.sql'));
  if (count(tables, SKIP_MARK) !== 3) {
    fail(`原列 3 条索引仍应被跳过，实际 ${count(tables, SKIP_MARK)}`);
  }
  if (!out.stdout.includes('3 条 HNSW 索引')) {
    fail(`日志未提示影子索引已建：${out.stdout.trim()}`);
  }
  rmSync(out.outDir, { recursive: true, force: true });
}

assertSmallDimensions();
assertLargeDimensions();
assertShadowKeepsAnnIndexes();

if (failures.length > 0) {
  console.error('✗ 渲染断言失败：');
  for (const item of failures) console.error(`  - ${item}`);
  process.exit(1);
}
console.log(
  '✓ 渲染断言通过：≤2000 维保留原列 HNSW；>2000 维跳过 3 条且计数准确；影子索引未被误注释',
);
