import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

/**
 * 影子列物理隔离与运维脚本形态的契约测试（v1.57.0）。
 *
 * 这三条不变量是方案成立的前提，任何一条被破坏都会在客户机静默出问题：
 * 1. `server/database/schema.ts` 不含影子列 → ORM 看不到它，导出/导入天然不含；
 * 2. `deploy/db/*.sql`（托管 DDL 生成物）不含影子列 → 托管形态行为零变化；
 * 3. 运维脚本必须是游标分批回填 → 10 万行单语句会退化成 90 秒级长事务 + WAL 膨胀。
 */

const ROOT = process.cwd();

function read(relative: string): string {
  return readFileSync(join(ROOT, relative), 'utf8');
}

test('schema.ts 不含影子列（ORM 与导出/导入契约都看不到它）', () => {
  const schema = read('server/database/schema.ts');
  assert.equal(schema.includes('embeddingAnn'), false);
  assert.equal(schema.includes('embedding_ann'), false);
});

test('托管 DDL 生成物不含影子列（物理隔离）', () => {
  for (const file of [
    'deploy/db/01-tables.sql',
    'deploy/db/02-functions.sql',
    'deploy/db/03-triggers.sql',
    'deploy/db/04-rls-policies.sql',
    'deploy/db/optional-no-rds-ai.sql',
  ]) {
    const sqlText = read(file);
    assert.equal(
      sqlText.includes('embedding_ann'),
      false,
      `${file} 不应出现影子列（生成物由平台元数据快照产出）`,
    );
  }
});

test('影子列片段：触发器命名排在 tg_*_embedding 之后，且只监听 embedding 列', () => {
  const sqlText = read('deploy/db/local/ann-shadow.sql');
  for (const table of ['world_facts', 'experiences', 'observations']) {
    const shadowTrigger = `tg_zz_${table}_ann_shadow`;
    const embedTrigger = `tg_${table}_embedding`;
    assert.equal(sqlText.includes(shadowTrigger), true);
    // BEFORE ROW 触发器按名字字典序执行：影子触发器必须排在后面
    assert.equal(
      shadowTrigger > embedTrigger,
      true,
      `${shadowTrigger} 必须排在 ${embedTrigger} 之后`,
    );
  }
  assert.equal(sqlText.includes('BEFORE INSERT OR UPDATE OF embedding'), true);
  assert.equal(sqlText.includes('fn_memory_ann_shadow'), true);
  // 影子列本身必须是 halfvec，且原列不动
  assert.equal(sqlText.includes('halfvec('), true);
  assert.equal(sqlText.includes('ALTER COLUMN embedding'), false);
});

test('计划参数脚本用 %L 引用字面量（%s 会让 4GB 拼成非法字面量并中断 initdb）', () => {
  const sqlText = read('deploy/db/local/plan-settings.sql');
  assert.equal(sqlText.includes("SET random_page_cost = %L"), true);
  assert.equal(sqlText.includes("SET effective_cache_size = %L"), true);
  assert.equal(/effective_cache_size = %s/u.test(sqlText), false);
});

test('镜像 build 阶段必须 COPY deploy（否则包内自检找不到 Dockerfile.local）', () => {
  const dockerfile = read('deploy/docker/Dockerfile.local');
  assert.equal(dockerfile.includes('COPY deploy ./deploy'), true);
  // 必须在 build 阶段（第一次 FROM ... AS runtime 之前）
  const buildStage = dockerfile.split(/FROM\s+\S+\s+AS\s+runtime/u)[0];
  assert.equal(buildStage.includes('COPY deploy ./deploy'), true);
});

test('initdb 必须建三条影子索引（否则严格模式首启死锁）', () => {
  const sqlText = read('deploy/db/local/ann-shadow.sql');
  for (const table of ['world_facts', 'experiences', 'observations']) {
    assert.equal(
      sqlText.includes(`idx_${table}_embedding_ann`),
      true,
      `${table} 缺少影子索引`,
    );
  }
  const created =
    sqlText.match(/USING hnsw \(embedding_ann halfvec_cosine_ops\)/gu) ?? [];
  assert.equal(created.length, 3, '三条索引的 opclass 必须一致');
  // 存量路径保留（已有数据卷不重跑 initdb）
  assert.equal(read('deploy/db/local/ann-index.sql').includes('CONCURRENTLY'), true);
});

test('回放校验脚本断言影子索引存在（不能再断言为 0）', () => {
  const verify = read('scripts/selfhost/verify-db-replay.mjs');
  assert.equal(verify.includes("annIndexes !== '3'"), true);
  assert.equal(verify.includes('initdb 不应建影子列 HNSW 索引'), false);
});

test('真跑渲染：4096 维 + 影子列开启时三条索引必须保留（基础列索引仍按 2000 上限注释）', (t) => {
  // 渲染脚本是 bash：Windows 上没有可用 bash（或只有空壳 WSL stub）时跳过，不算失败
  try {
    execFileSync('bash', ['-c', 'exit 0'], { stdio: 'ignore' });
  } catch {
    t.skip('本机没有可用的 bash，跳过渲染回归（Linux/CI 上会跑）');
    return;
  }
  const outDir = join(process.cwd(), 'tmp/test-render-ann');
  rmSync(outDir, { recursive: true, force: true });
  execFileSync('bash', ['deploy/db/render-initdb.sh', outDir], {
    env: { ...process.env, EMBED_ANN_SHADOW: 'on', LLM_EMBED_DIMS: '4096' },
    stdio: 'pipe',
  });
  const rendered = readFileSync(join(outDir, 'local/ann-shadow.sql'), 'utf8');
  const created = rendered
    .split('\n')
    .filter((line) => /^CREATE INDEX IF NOT EXISTS idx_\w+_embedding_ann/u.test(line));
  assert.equal(created.length, 3, '影子索引被注释掉就等于没建');
  assert.equal(rendered.includes('-- [跳过]'), false);
  const tables = readFileSync(join(outDir, '01-tables.sql'), 'utf8');
  assert.equal((tables.match(/^-- \[跳过\]/gmu) ?? []).length, 3);
});

test('运维脚本用游标分批回填，不是单条 UPDATE', () => {
  const sqlText = read('deploy/db/local/ann-index.sql');
  assert.equal(sqlText.includes('tmp_ann_backfill'), true);
  assert.equal(sqlText.includes('CALL tmp_ann_backfill'), true);
  // 分批必须有 LIMIT 与逐批提交
  assert.equal(/LIMIT \$1/u.test(sqlText), true);
  assert.equal(sqlText.includes('COMMIT'), true);
  // 索引必须并发建（不阻塞写入），且提醒失败留 INVALID
  assert.equal(sqlText.includes('CREATE INDEX CONCURRENTLY'), true);
  assert.equal(sqlText.includes('indisvalid'), true);
  // 计划参数与计划断言必须在脚本里
  assert.equal(sqlText.includes('random_page_cost'), true);
  assert.equal(sqlText.includes('EXPLAIN'), true);
});
