import { readAnnShadowConfig } from '@server/modules/ai-providers/ann-shadow.config';
import type { EmbeddingTable } from '@shared/api.interface';
import type { SetupFixAction, SetupFixStep } from '../setup.types';
import { SetupActionError } from './setup-fix.error';
import {
  FIX_TABLES,
  addAnnColumnStep,
  analyzeStep,
  annBackfillStep,
  annColumnTypesSql,
  annGapCountSql,
  annIndexCreateStep,
  annIndexDropStep,
  annIndexIsValidSql,
  annShadowColumnType,
  annShadowFunctionSteps,
  annShadowTriggerSteps,
  currentDatabaseSql,
  embeddingTriggerSteps,
  fixBatchSize,
  fixMaxBatches,
  invalidAnnIndexListSql,
  planSettingSteps,
  readPlanSettingValues,
  reindexStep,
  type FixSqlStep,
  type FixTable,
} from './setup-fix.sql';
import {
  queryFirstRow,
  queryRows,
  runFixStep,
  type FixDbPort,
} from './setup-fix.runner';

/**
 * 动作实现（v1.58.0）。
 *
 * 每个动作只做「生成步骤 → 交给执行器 → 记录步骤」，不做鉴权、不管任务态、
 * 不碰体检：职责单一便于单测与复检编排。
 *
 * 三条与验证方约定死的语义：
 * - `rebuild-ann-columns` **遇到列已存在但类型不符只报错不 DROP**（数据安全优先）；
 * - 所有 CONCURRENTLY 语句的 `execution` 都是 `concurrent`，由执行器在事务外执行；
 * - 每个动作结束都做一次可解释的残留检查（缺口计数 / 剩余行数），写进 note。
 */

export interface EmbeddingBackfillPort {
  backfillTable(table: EmbeddingTable, batchSize: number): Promise<number>;
}

/** 迁移重跑端口：与重启 app 同一套逻辑（锁 + 逐文件事务 + 迁移前备份） */
export interface MigrationRetryPort {
  retryPending(): Promise<string>;
}

/** 注入 token：与 FIX_DB_PORT 同理，Service 只依赖端口，单测传桩实现即可 */
export const MIGRATE_RETRY_PORT = 'MIGRATE_RETRY_PORT';

export interface ActionContext {
  db: FixDbPort;
  embedding: EmbeddingBackfillPort;
  migrations?: MigrationRetryPort;
  onStep: (step: SetupFixStep) => void;
}

export interface ActionOutcome {
  note: string | null;
}

function concurrentOf(step: FixSqlStep): boolean {
  return step.execution === 'concurrent';
}

async function execSql(
  ctx: ActionContext,
  step: FixSqlStep,
): Promise<{ rows: number }> {
  const outcome = await runFixStep(ctx.db, step);
  ctx.onStep({
    name: step.name,
    kind: 'sql',
    concurrent: concurrentOf(step),
    durationMs: outcome.durationMs,
    rows: outcome.rows,
    note:
      step.note ??
      (step.execution === 'transaction'
        ? '事务内执行'
        : '事务外执行（自动提交）'),
  });
  return { rows: outcome.rows };
}

/** drop+create 必须同一事务：否则中间存在「无触发器」的写入窗口 */
async function execPairInOneTransaction(
  ctx: ActionContext,
  name: string,
  steps: FixSqlStep[],
): Promise<void> {
  const startedAt: number = Date.now();
  await ctx.db.transaction(steps.map((step) => step.statement));
  ctx.onStep({
    name,
    kind: 'sql',
    concurrent: false,
    durationMs: Date.now() - startedAt,
    rows: 0,
    note: 'drop + create 同一事务（不出现无触发器的写入窗口）',
  });
}

async function actualAnnColumnTypes(
  ctx: ActionContext,
): Promise<Map<string, string>> {
  const rows = await queryRows(ctx.db, annColumnTypesSql());
  const map = new Map<string, string>();
  for (const row of rows) {
    const table: unknown = row.table_name;
    const type: unknown = row.column_type;
    if (typeof table === 'string' && typeof type === 'string') {
      map.set(table, type);
    }
  }
  return map;
}

async function assertAnnColumnsReady(ctx: ActionContext): Promise<string> {
  const expected: string = annShadowColumnType();
  const actual = await actualAnnColumnTypes(ctx);
  const missing: FixTable[] = FIX_TABLES.filter(
    (table) => actual.get(table) !== expected,
  );
  if (missing.length > 0) {
    const detail: string = missing
      .map((table) => `${table}.embedding_ann=${actual.get(table) ?? '不存在'}`)
      .join('；');
    throw new SetupActionError(
      'ann_column_missing',
      `影子列未就绪（期望 ${expected}）：${detail}`,
      '先执行「重建影子列」；若列存在但类型不符，按该动作报错里的手工步骤处理（本引擎不 DROP 列）',
    );
  }
  return expected;
}

async function backfillAnnColumns(ctx: ActionContext): Promise<number> {
  const batchSize: number = fixBatchSize();
  const maxBatches: number = fixMaxBatches();
  let total: number = 0;
  for (const table of FIX_TABLES) {
    for (let batch = 0; batch < maxBatches; batch += 1) {
      const { rows } = await execSql(ctx, annBackfillStep(table, batchSize));
      total += rows;
      if (rows < batchSize) break;
    }
  }
  return total;
}

async function annGapSummary(ctx: ActionContext): Promise<string> {
  const parts: string[] = [];
  for (const table of FIX_TABLES) {
    const row = await queryFirstRow(ctx.db, annGapCountSql(table));
    const gaps: unknown = row?.gaps;
    parts.push(`${table}=${typeof gaps === 'number' ? gaps : '?'}`);
  }
  return parts.join(' / ');
}

async function createAnnIndexes(
  ctx: ActionContext,
  concurrent: boolean,
): Promise<ActionOutcome> {
  await assertAnnColumnsReady(ctx);
  for (const table of FIX_TABLES) {
    const row = await queryFirstRow(ctx.db, annIndexIsValidSql(table));
    if (row !== null && row.valid === false) {
      await execSql(ctx, annIndexDropStep(table, concurrent));
    }
    await execSql(ctx, annIndexCreateStep(table, concurrent));
  }
  for (const table of FIX_TABLES) {
    await execSql(ctx, analyzeStep(table));
  }
  return {
    note:
      `${concurrent ? '并发' : '非并发'}建好 3 条影子索引（m=16 / ef_construction=64）并 ANALYZE 三表；` +
      '非并发路径只在维护窗口用（建索引期间阻塞写入）',
  };
}

async function reindexInvalidAnnIndexes(
  ctx: ActionContext,
): Promise<ActionOutcome> {
  const rows = await queryRows(ctx.db, invalidAnnIndexListSql());
  const names: string[] = rows
    .map((row) => row.name)
    .filter((name): name is string => typeof name === 'string');

  if (names.length === 0) {
    ctx.onStep({
      name: 'no-invalid-index',
      kind: 'app',
      concurrent: false,
      durationMs: 0,
      rows: 0,
      note: '没有 indisvalid=false 的影子索引，未执行任何 SQL',
    });
    return { note: '无无效索引，动作空跑' };
  }

  for (const name of names) {
    await execSql(ctx, reindexStep(name));
  }
  for (const table of FIX_TABLES) {
    await execSql(ctx, analyzeStep(table));
  }
  return { note: `已 REINDEX ${names.length} 条：${names.join(', ')}` };
}

async function replayPlanSettings(
  ctx: ActionContext,
): Promise<ActionOutcome> {
  const values = readPlanSettingValues();
  const row = await queryFirstRow(ctx.db, currentDatabaseSql());
  const database: unknown = row?.database;
  if (typeof database !== 'string' || database.length === 0) {
    throw new SetupActionError(
      'database_unknown',
      '无法读取当前库名（current_database() 返回空）',
      null,
    );
  }
  for (const step of planSettingSteps(database, values)) {
    await execSql(ctx, step);
  }
  return {
    note:
      `random_page_cost=${values.randomPageCost}、effective_cache_size=${values.effectiveCacheSize} 已写入库级设置；` +
      '只对**新连接**生效（应用侧连接池要等回收或重启，psql 验证需重开连接）',
  };
}

async function backfillShadowColumns(
  ctx: ActionContext,
): Promise<ActionOutcome> {
  await assertAnnColumnsReady(ctx);
  const filled: number = await backfillAnnColumns(ctx);
  const gaps: string = await annGapSummary(ctx);
  for (const table of FIX_TABLES) {
    await execSql(ctx, analyzeStep(table));
  }
  return { note: `本轮回填 ${filled} 行；剩余缺口 ${gaps}` };
}

async function rebuildShadowColumns(
  ctx: ActionContext,
): Promise<ActionOutcome> {
  const config = readAnnShadowConfig();
  if (!config.active) {
    throw new SetupActionError(
      'ann_shadow_off',
      `影子列未启用：${config.reason || 'EMBED_ANN_SHADOW 未开启'}`,
      '先在 .env 设置 EMBED_ANN_SHADOW=on（且 AI_PROVIDER=openai-compat）并重启应用，再执行本动作',
    );
  }

  const columnType: string = annShadowColumnType();
  const actual = await actualAnnColumnTypes(ctx);
  const mismatched: FixTable[] = FIX_TABLES.filter((table) => {
    const type: string | undefined = actual.get(table);
    return type !== undefined && type !== columnType;
  });

  if (mismatched.length > 0) {
    const detail: string = mismatched
      .map((table) => `${table}.embedding_ann 实际 ${actual.get(table)}，期望 ${columnType}`)
      .join('；');
    const steps: string = mismatched
      .map(
        (table) =>
          `  UPDATE ${table} SET embedding_ann = NULL;\n` +
          `  ALTER TABLE ${table} ALTER COLUMN embedding_ann TYPE ${columnType};`,
      )
      .join('\n');
    throw new SetupActionError(
      'ann_column_type_mismatch',
      `影子列类型不符：${detail}。本引擎不会 DROP 列（避免误删数据）`,
      `人工处置（按表逐条执行，UPDATE 分批以免长事务）：\n${steps}\n` +
        '完成后重跑「回填影子列」与「建影子索引（并发）」。' +
        '若确认整列重建，由 DBA 手工 DROP COLUMN 后再执行本动作。',
    );
  }

  for (const step of annShadowFunctionSteps()) {
    await execSql(ctx, step);
  }
  for (const table of FIX_TABLES) {
    await execSql(ctx, addAnnColumnStep(table, columnType));
  }
  for (const table of FIX_TABLES) {
    await execPairInOneTransaction(
      ctx,
      `rebuild-${table}-ann-shadow-trigger`,
      annShadowTriggerSteps(table),
    );
  }

  const filled: number = await backfillAnnColumns(ctx);
  for (const table of FIX_TABLES) {
    await execSql(ctx, analyzeStep(table));
  }
  return {
    note:
      `影子列已就绪（${columnType}）并回填 ${filled} 行；` +
      '下一步执行「建影子索引（并发）」，索引建好后 EXPLAIN 才会走 HNSW',
  };
}

async function backfillEmbeddings(
  ctx: ActionContext,
): Promise<ActionOutcome> {
  const batchSize: number = fixBatchSize();
  const maxBatches: number = fixMaxBatches();
  let total: number = 0;
  const perTable: string[] = [];

  for (const table of FIX_TABLES) {
    const embeddingTable: EmbeddingTable = table;
    let tableRows: number = 0;
    for (let batch = 0; batch < maxBatches; batch += 1) {
      const startedAt: number = Date.now();
      const filled: number = await ctx.embedding.backfillTable(
        embeddingTable,
        batchSize,
      );
      ctx.onStep({
        name: `backfill-embeddings-${table}`,
        kind: 'app',
        concurrent: false,
        durationMs: Date.now() - startedAt,
        rows: filled,
        note:
          filled < 0
            ? 'hosted 模式走 DB 函数（集合式 UPDATE），单批行数不可精确计数'
            : '应用侧 Provider 批量嵌入后逐行回写',
      });
      if (filled <= 0) break;
      tableRows += filled;
    }
    total += tableRows;
    perTable.push(`${table}=${tableRows}`);
  }

  return {
    note:
      `本轮回填向量 ${total} 行（${perTable.join(' / ')}）；` +
      '影子列由 tg_zz_* 触发器同步维护，若开了 ANN 还需「建影子索引」',
  };
}

async function rebuildEmbeddingTriggers(
  ctx: ActionContext,
): Promise<ActionOutcome> {
  for (const table of FIX_TABLES) {
    await execPairInOneTransaction(
      ctx,
      `rebuild-${table}-embedding-trigger`,
      embeddingTriggerSteps(table),
    );
  }
  return {
    note: '三条 tg_*_embedding 已重建（每条 drop+create 在同一事务内），写入即自动算向量',
  };
}

/**
 * 重跑未应用的迁移（v1.67.0）。
 *
 * 不自己拼 SQL：直接复用 `MigrateService.retryPending()`，所以「点按钮」与
 * 「重启 app」结果必然一致（同一把 advisory lock、同一个事务粒度、同一次备份）。
 * 锁被占（另一个副本正在升级）时由 runner 抛错，页面能看到原因。
 */
async function retryMigrations(ctx: ActionContext): Promise<ActionOutcome> {
  const port = ctx.migrations;
  if (port === undefined) {
    throw new SetupActionError(
      'migrations_unavailable',
      '迁移端口未装配：请重启应用（重启会自动升级）',
      null,
    );
  }
  const startedAt: number = Date.now();
  const note: string = await port.retryPending();
  ctx.onStep({
    name: 'retry-migrations',
    kind: 'app',
    concurrent: false,
    durationMs: Date.now() - startedAt,
    rows: 0,
    note,
  });
  return { note };
}

const ACTIONS: Record<
  SetupFixAction,
  (ctx: ActionContext) => Promise<ActionOutcome>
> = {
  'retry-migrations': retryMigrations,
  'create-ann-index': (ctx) => createAnnIndexes(ctx, true),
  'create-ann-index-fast': (ctx) => createAnnIndexes(ctx, false),
  'reindex-ann-invalid': reindexInvalidAnnIndexes,
  'replay-plan-settings': replayPlanSettings,
  'backfill-ann-columns': backfillShadowColumns,
  'rebuild-ann-columns': rebuildShadowColumns,
  'backfill-embeddings': backfillEmbeddings,
  'rebuild-triggers': rebuildEmbeddingTriggers,
};

export async function runFixAction(
  action: SetupFixAction,
  ctx: ActionContext,
): Promise<ActionOutcome> {
  const handler = ACTIONS[action];
  if (handler === undefined) {
    throw new SetupActionError(
      'unknown_action',
      `未知修复动作：${action}`,
      null,
    );
  }
  return handler(ctx);
}
