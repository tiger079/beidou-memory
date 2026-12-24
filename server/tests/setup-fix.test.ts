import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ConflictException } from '@nestjs/common';
import {
  SETUP_ACTION_META,
  SETUP_DESTRUCTIVE_ACTIONS,
  SETUP_FIX_ACTIONS,
} from '@server/platform/adapters/local/setup/setup.types';
import { describeSetupGuard } from '@server/platform/adapters/local/setup/setup-write.guard';
import {
  addAnnColumnStep,
  annBackfillStep,
  annIndexCreateStep,
  annIndexDropStep,
  annShadowColumnType,
  planSettingSteps,
  reindexStep,
  type FixSqlStep,
} from '@server/platform/adapters/local/setup/fix/setup-fix.sql';
import {
  runFixStep,
  usesTransaction,
  type FixDbPort,
} from '@server/platform/adapters/local/setup/fix/setup-fix.runner';
import {
  computeImproved,
  SetupFixJobStore,
} from '@server/platform/adapters/local/setup/fix/setup-fix.jobs';
import {
  normalizeFixError,
  SetupFixService,
  type HealthSnapshotPort,
} from '@server/platform/adapters/local/setup/fix/setup-fix.service';
import { runFixAction } from '@server/platform/adapters/local/setup/fix/setup-fix.actions';
import { SetupActionError } from '@server/platform/adapters/local/setup/fix/setup-fix.error';
import type {
  SetupFixGroupSnapshot,
  SetupFixJob,
} from '@server/platform/adapters/local/setup/setup.types';

/**
 * 第 3 轮（修复引擎）契约测试。
 *
 * 三条验证方钉死的硬要求，各有一条**可失败的**断言：
 * 1. CONCURRENTLY 必须在事务外执行（事务内会 25001）；
 * 2. 动作结束自动复检，任务态含 before/after/durationMs/steps；
 * 3. 影子列类型不符只报错不 DROP，破坏性动作要 confirm。
 */

interface FakeDb extends FixDbPort {
  readonly executed: string[];
  readonly transactions: string[][];
  readonly concurrentInTransaction: string[];
}

/** 假库：任何「在 transaction 里执行 CONCURRENTLY」的调用都会记进 concurrentInTransaction */
function fakeDb(rows: Record<string, unknown>[] = []): FakeDb {
  const executed: string[] = [];
  const transactions: string[][] = [];
  const concurrentInTransaction: string[] = [];
  return {
    executed,
    transactions,
    concurrentInTransaction,
    execute: (statement: string): Promise<unknown> => {
      executed.push(statement);
      return Promise.resolve(rows);
    },
    transaction: (statements: string[]): Promise<unknown> => {
      transactions.push(statements);
      for (const statement of statements) {
        if (/CONCURRENTLY/iu.test(statement)) {
          concurrentInTransaction.push(statement);
        }
      }
      return Promise.resolve(rows);
    },
  };
}

test('CONCURRENTLY 语句一律不进事务块（25001 的根因）', async () => {
  const db = fakeDb();
  const steps: FixSqlStep[] = [
    annIndexCreateStep('world_facts', true),
    annIndexDropStep('world_facts', true),
    reindexStep('idx_world_facts_embedding_ann'),
  ];
  for (const step of steps) {
    await runFixStep(db, step);
  }
  assert.deepEqual(db.concurrentInTransaction, []);
  assert.equal(db.transactions.length, 0, '并发路径不允许开事务');
  assert.equal(db.executed.length, 3);
  console.log(
    `[并发路径] ${steps.map((step) => `${step.name}:${step.execution}`).join(' / ')}`,
  );
});

test('非并发建索引走事务，并把 maintenance_work_mem 用 SET LOCAL 限在事务内', async () => {
  const db = fakeDb();
  const step = annIndexCreateStep('world_facts', false);
  await runFixStep(db, step);
  assert.equal(usesTransaction(step.execution), true);
  assert.equal(db.transactions.length, 1);
  const statements: string[] = db.transactions[0];
  assert.equal(statements.length, 3);
  assert.match(statements[0], /SET LOCAL maintenance_work_mem/u);
  assert.match(statements[1], /SET LOCAL max_parallel_maintenance_workers/u);
  assert.match(statements[2], /CREATE INDEX IF NOT EXISTS/u);
  assert.equal(
    statements.some((statement) => /^SET (?!LOCAL)/u.test(statement)),
    false,
    '禁止会话级 SET（连接池污染）',
  );
});

test('批量回填走自动提交：不包长事务', async () => {
  const db = fakeDb();
  const step = annBackfillStep('world_facts', 2000);
  await runFixStep(db, step);
  assert.equal(step.execution, 'autocommit');
  assert.equal(db.transactions.length, 0);
  assert.equal(db.executed.length, 1);
  assert.match(db.executed[0], /LIMIT 2000/u);
});

test('索引形状与 deploy/db 的 SQL 同源（opclass / m / ef_construction）', () => {
  const createSql: string = annIndexCreateStep('experiences', true).statement;
  assert.match(createSql, /hnsw \(embedding_ann halfvec_cosine_ops\)/u);
  assert.match(createSql, /WITH \(m = 16, ef_construction = 64\)/u);

  const annIndexFile = readFileSync(
    'deploy/db/local/ann-index.sql',
    'utf8',
  );
  assert.match(
    annIndexFile,
    /ON experiences USING hnsw \(embedding_ann halfvec_cosine_ops\)/u,
  );
  assert.match(annIndexFile, /WITH \(m = 16, ef_construction = 64\)/u);
  assert.match(annIndexFile, /REINDEX|CREATE INDEX CONCURRENTLY/u);
});

test('影子列类型不符：只报错不 DROP，hint 给出人工 ALTER 步骤', async () => {
  const saved = {
    provider: process.env.AI_PROVIDER,
    shadow: process.env.EMBED_ANN_SHADOW,
    dims: process.env.LLM_EMBED_DIMS,
  };
  process.env.AI_PROVIDER = 'openai-compat';
  process.env.EMBED_ANN_SHADOW = 'on';
  process.env.LLM_EMBED_DIMS = '4096';
  try {
    // 三张表都「已存在但类型不符」
    const rows: Record<string, unknown>[] = [
      { table_name: 'world_facts', column_type: 'halfvec(2048)' },
      { table_name: 'experiences', column_type: 'halfvec(2048)' },
      { table_name: 'observations', column_type: 'halfvec(2048)' },
    ];
    const db = fakeDb(rows);
    const steps: string[] = [];
    let caught: unknown = null;
    try {
      await runFixAction('rebuild-ann-columns', {
        db,
        embedding: { backfillTable: async (): Promise<number> => 0 },
        onStep: (step): void => {
          steps.push(step.name);
        },
      });
    } catch (error) {
      caught = error;
    }
    assert.ok(caught instanceof SetupActionError, '必须是结构化动作错误');
    assert.equal(caught.code, 'ann_column_type_mismatch');
    assert.match(caught.hint ?? '', /ALTER TABLE world_facts/u);
    const ddl: string[] = db.executed.filter((statement) =>
      /^\s*(ALTER|CREATE|DROP|REINDEX)/iu.test(statement),
    );
    assert.deepEqual(ddl, [], '类型不符时不得执行任何 DDL');
    assert.equal(db.executed.length, 1, '只允许那一次类型查询');
    assert.equal(steps.length, 0, '不应记录任何步骤');
    assert.equal(
      /DROP\s+COLUMN/iu.test(JSON.stringify(db.executed)),
      false,
      '绝不 DROP 列',
    );
  } finally {
    if (saved.provider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = saved.provider;
    if (saved.shadow === undefined) delete process.env.EMBED_ANN_SHADOW;
    else process.env.EMBED_ANN_SHADOW = saved.shadow;
    if (saved.dims === undefined) delete process.env.LLM_EMBED_DIMS;
    else process.env.LLM_EMBED_DIMS = saved.dims;
  }
});

test('影子列缺失时才 ADD COLUMN，且用 IF NOT EXISTS（不删列）', () => {
  const step = addAnnColumnStep('world_facts', 'halfvec(4000)');
  assert.equal(step.execution, 'transaction');
  assert.match(step.statement, /ADD COLUMN IF NOT EXISTS embedding_ann halfvec\(4000\)/u);
  assert.equal(/DROP/iu.test(step.statement), false);
});

test('计划参数值与 plan-settings.sql 同源（字面量必须带引号）', () => {
  const steps = planSettingSteps('beidou', {
    randomPageCost: '1.1',
    effectiveCacheSize: '4GB',
  });
  assert.equal(steps.length, 2);
  assert.match(steps[0].statement, /SET random_page_cost = '1\.1'/u);
  assert.match(steps[1].statement, /SET effective_cache_size = '4GB'/u);
  assert.equal(steps.every((step) => step.execution === 'autocommit'), true);

  const file = readFileSync('deploy/db/local/plan-settings.sql', 'utf8');
  assert.match(file, /random_page_cost = %L/u);
  assert.match(file, /effective_cache_size = %L/u);
});

test('任务态：before fail → after ok 才叫 improved', () => {
  const before: SetupFixGroupSnapshot[] = [
    { id: 'triggers', title: '触发器完整性', status: 'fail', headline: '缺 tg_x' },
    { id: 'embedding-coverage', title: '向量覆盖率', status: 'ok', headline: 'ok' },
  ];
  const recovered: SetupFixGroupSnapshot[] = [
    { id: 'triggers', title: '触发器完整性', status: 'ok', headline: 'ok' },
    { id: 'embedding-coverage', title: '向量覆盖率', status: 'ok', headline: 'ok' },
  ];
  assert.equal(computeImproved(before, recovered), true);
  const stillBroken: SetupFixGroupSnapshot[] = [
    { id: 'triggers', title: '触发器完整性', status: 'fail', headline: '仍缺' },
    { id: 'embedding-coverage', title: '向量覆盖率', status: 'ok', headline: 'ok' },
  ];
  assert.equal(computeImproved(before, stillBroken), false);
  const unchanged: SetupFixGroupSnapshot[] = [
    { id: 'triggers', title: '触发器完整性', status: 'fail', headline: '缺 tg_x' },
    { id: 'embedding-coverage', title: '向量覆盖率', status: 'ok', headline: 'ok' },
  ];
  assert.equal(computeImproved(before, unchanged), false);
});

function jobOf(jobId: string, startedAt: string): SetupFixJob {
  return {
    jobId,
    action: 'rebuild-triggers',
    phase: 'running',
    startedAt,
    finishedAt: null,
    durationMs: null,
    before: [],
    after: null,
    improved: null,
    steps: [],
    error: null,
    note: null,
  };
}

test('任务存储：claim 原子占位、已有任务时回给调用方、结束后可再占位', () => {
  const store = new SetupFixJobStore({ ttlMs: 60_000, maxJobs: 5 });
  const first = jobOf('job-1', '2026-12-09T00:00:00.000Z');
  assert.equal(store.claim(first), null, '空闸门应占位成功');
  assert.equal(store.active()?.jobId, 'job-1');

  const second = jobOf('job-2', '2026-12-09T00:00:01.000Z');
  const occupied = store.claim(second);
  assert.equal(occupied?.jobId, 'job-1', '第二次 claim 必须回给正在跑的任务');
  assert.equal(store.list(10).length, 1, '被拒绝的请求不得落成任务');

  first.phase = 'succeeded';
  store.release(first.jobId);
  assert.equal(store.claim(second), null, '前一个结束后应当可以再占位');
  assert.equal(store.active()?.jobId, 'job-2');
});

test('running 任务不被 TTL 清理、也不被上限裁掉（否则并发闸门静默失效）', () => {
  let now = 1_000_000;
  const store = new SetupFixJobStore({
    ttlMs: 60_000,
    maxJobs: 1,
    now: (): number => now,
  });
  const running = jobOf('run-1', '2026-12-09T00:00:00.000Z');
  store.claim(running);

  now += 10 * 60_000;
  assert.equal(store.get('run-1') !== undefined, true, 'running 不得被 TTL 清掉');
  assert.equal(store.active()?.jobId, 'run-1', '闸门必须仍然闭着');

  const done = jobOf('done-1', '2026-12-09T00:00:01.000Z');
  done.phase = 'succeeded';
  store.add(done);
  assert.equal(store.get('run-1') !== undefined, true, '超上限裁旧不得裁 running');
});

test('终态 touch 后按结束时刻重新计 TTL', () => {
  let now = 1_000_000;
  const store = new SetupFixJobStore({
    ttlMs: 60_000,
    maxJobs: 5,
    now: (): number => now,
  });
  const job = jobOf('job-1', '2026-12-09T00:00:00.000Z');
  store.claim(job);
  now += 50_000;
  job.phase = 'succeeded';
  store.release(job.jobId);
  store.touch(job.jobId);
  now += 50_000;
  assert.equal(store.get('job-1') !== undefined, true, 'touch 前本应到期，touch 后仍在');
  now += 20_000;
  assert.equal(store.get('job-1'), undefined, '超过新窗口后应清理');
});

test('错误归一：25001 给出可执行提示，已知动作错误原样保留', () => {
  const known = normalizeFixError(
    new SetupActionError('ann_column_type_mismatch', '类型不符', '手工 ALTER'),
    'rebuild-ann-columns',
  );
  assert.equal(known.code, 'ann_column_type_mismatch');
  assert.equal(known.hint, '手工 ALTER');

  const transactional = normalizeFixError(
    new Error(
      'CREATE INDEX CONCURRENTLY cannot run inside a transaction block',
    ),
    'create-ann-index',
  );
  assert.equal(transactional.code, 'fix_failed');
  assert.match(transactional.hint ?? '', /CONCURRENTLY/u);

  const lackingDdl = normalizeFixError(
    new Error('must be owner of relation observations'),
    'rebuild-triggers',
  );
  assert.equal(lackingDdl.code, 'fix_failed');
  assert.match(lackingDdl.hint ?? '', /42501/u);
  assert.match(lackingDdl.hint ?? '', /库主|POSTGRES_USER/u);

  // Drizzle 把真实原因藏在 cause 里（实测沙箱库报的就是这个形状）
  const wrapped = normalizeFixError(
    Object.assign(new Error('Failed query: DROP TRIGGER IF EXISTS x'), {
      cause: Object.assign(new Error('must be owner of relation observations'), {
        code: '42501',
      }),
    }),
    'rebuild-triggers',
  );
  assert.equal(wrapped.message.includes('must be owner'), true);
  assert.equal(wrapped.message.includes('Failed query'), false);
  assert.match(wrapped.hint ?? '', /42501/u);
});

test('动作元信息：9 个动作齐全、破坏性清单一致、关联组非空', () => {  const guard = describeSetupGuard();
  assert.equal(guard.actions.length, SETUP_FIX_ACTIONS.length);
  assert.equal(guard.actions.length, 9);
  for (const info of guard.actions) {
    assert.ok(SETUP_FIX_ACTIONS.includes(info.id));
    assert.ok(info.label.length > 0);
    assert.ok(info.relatedChecks.length > 0, `${info.id} 必须声明关联组`);
    assert.equal(
      info.destructive,
      SETUP_DESTRUCTIVE_ACTIONS.includes(info.id),
      `${info.id} 的破坏性标记要与 SETUP_DESTRUCTIVE_ACTIONS 一致`,
    );
  }
  assert.deepEqual(guard.destructiveActions, ['rebuild-ann-columns', 'reindex-ann-invalid']);
  assert.equal(SETUP_ACTION_META['create-ann-index-fast'].writeLocking, true);
});

/** 慢速 health：把「取 before 快照」的 await 窗口拉长，用来还原真实竞态时序 */
function slowHealth(delayMs: number): HealthSnapshotPort {
  return {
    snapshotGroups: async (ids): Promise<SetupFixGroupSnapshot[]> => {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return ids.map((id) => ({
        id,
        title: id,
        status: 'ok' as const,
        headline: 'ok',
      }));
    },
  };
}

function emptyFixDb(): FixDbPort {
  return {
    execute: (): Promise<unknown> => Promise.resolve([]),
    transaction: (): Promise<unknown> => Promise.resolve([]),
  };
}

function conflictCodeOf(reason: unknown): string {
  assert.equal(reason instanceof ConflictException, true, '必须是 409 冲突');
  const body = (reason as ConflictException).getResponse();
  assert.equal(typeof body === 'object' && body !== null, true);
  const code: unknown = (body as { code?: unknown }).code;
  return typeof code === 'string' ? code : '';
}

function conflictJobIdOf(reason: unknown): string {
  const body = (reason as ConflictException).getResponse();
  const jobId: unknown = (body as { jobId?: unknown }).jobId;
  return typeof jobId === 'string' ? jobId : '';
}

test('并发 start：1 个 201 + 3 个 409，409 带正在跑的 jobId（v1.58.1 竞态修复）', async () => {
  const service = new SetupFixService(
    emptyFixDb(),
    slowHealth(20),
    {
      backfillTable: async (): Promise<number> => 0,
    },
    // 迁移端口在并发竞态用例里不会被调用，桩实现足够（真实链路见 migrate-plan 单测与演练）
    {
      retryPending: async (): Promise<string> => 'noop',
    },
  );

  const settled = await Promise.allSettled([
    service.start('reindex-ann-invalid'),
    service.start('reindex-ann-invalid'),
    service.start('reindex-ann-invalid'),
    service.start('reindex-ann-invalid'),
  ]);

  const fulfilled = settled.filter((item) => item.status === 'fulfilled');
  const rejected = settled.filter((item) => item.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 3);

  const winner = fulfilled[0];
  assert.equal(winner.status, 'fulfilled');
  const winnerJob: SetupFixJob = winner.value;
  assert.equal(service.list(10).length, 1, '只允许落一个任务');

  for (const item of rejected) {
    if (item.status !== 'rejected') continue;
    assert.equal(conflictCodeOf(item.reason), 'fix_in_progress');
    assert.equal(
      conflictJobIdOf(item.reason),
      winnerJob.jobId,
      '409 body 必须带 jobId：页面靠它接管轮询',
    );
    assert.match(
      JSON.stringify((item.reason as ConflictException).getResponse()),
      new RegExp(winnerJob.jobId, 'u'),
      '409 要告诉调用方是谁在跑',
    );
  }

  // 等后台任务跑完，串行再触发应当成功
  await new Promise((resolve) => setTimeout(resolve, 60));
  const again: SetupFixJob = await service.start('reindex-ann-invalid');
  assert.equal(again.phase, 'running');
  assert.notEqual(again.jobId, winnerJob.jobId);
});

test('结构断言：start() 的闸门必须先于第一个 await（防竞态回归）', () => {
  const source = readFileSync(
    'server/platform/adapters/local/setup/fix/setup-fix.service.ts',
    'utf8',
  );
  // 先剥注释：解释性注释里会提到 "await"，不剥会把注释当代码位置
  const code: string = source
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .replace(/\/\/.*$/gmu, '');
  const startIndex: number = code.indexOf('async start(');
  assert.equal(startIndex > 0, true);
  const claimIndex: number = code.indexOf('this.store.claim(', startIndex);
  const firstAwait: number = code.indexOf('await ', startIndex);
  assert.equal(claimIndex > 0, true, 'start() 必须走 claim');
  assert.equal(firstAwait > 0, true);
  assert.equal(
    claimIndex < firstAwait,
    true,
    'claim 必须出现在任何 await 之前，否则并发请求会看到空闸门',
  );
});
