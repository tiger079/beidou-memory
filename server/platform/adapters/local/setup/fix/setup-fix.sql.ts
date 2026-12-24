import {
  EMBEDDING_TABLES,
} from '@server/modules/ai-providers/embedding-contract.check';
import { readAnnShadowConfig } from '@server/modules/ai-providers/ann-shadow.config';
import { readIntEnv } from '@server/common/utils/env';
import { SetupActionError } from './setup-fix.error';

/**
 * 修复动作的 SQL 生成（自部署专属，v1.58.0）。
 *
 * 与 `deploy/db/local/*.sql` 是**同一批语句的代码镜像**：客户机运行时不带
 * `deploy/` 目录，不能读文件执行。改动任何一侧必须同步另一侧——
 * `setup-fix.sql.test.ts` 会逐字比对索引形状（m=16 / ef_construction=64 /
 * halfvec_cosine_ops）与计划的 ALTER DATABASE 形式，防止两侧漂移。
 *
 * 硬约束（验证方要求，第 3 轮）：
 * - `CREATE INDEX CONCURRENTLY` / `REINDEX INDEX CONCURRENTLY` / `DROP INDEX CONCURRENTLY`
 *   必须 `execution: 'concurrent'`，执行器不开事务（否则 25001 cannot run inside a transaction block）；
 * - 批量回填 `execution: 'autocommit'`：每批独立提交，禁止包成一个长事务；
 * - 只有 DDL 组合（drop+create 触发器、换函数、加列）用 `transaction`。
 */

export type FixExecution = 'concurrent' | 'transaction' | 'autocommit';

export interface FixSqlStep {
  name: string;
  statement: string;
  execution: FixExecution;
  /** 仅 `transaction` 路径支持：事务内 `SET LOCAL`，用完即失效（禁止会话级 SET） */
  sessionSettings?: string[];
  note?: string;
}

export type FixTable = (typeof EMBEDDING_TABLES)[number];

export const FIX_TABLES: readonly FixTable[] = EMBEDDING_TABLES;

/** 影子索引命名与 `ann-shadow.sql` / `ann-index.sql` 一致 */
export function annIndexName(table: FixTable): string {
  return `idx_${table}_embedding_ann`;
}

/** 三张表 embedding 触发器的列清单（与 `deploy/db/03-triggers.sql` 逐字一致） */
const EMBEDDING_TRIGGER_COLUMNS: Record<FixTable, string> = {
  world_facts: 'content, entities, occurred_at',
  experiences: 'content, entities, occurred_at',
  observations: 'statement, entities, occurred_at',
};

const ANN_INDEX_WITH = 'WITH (m = 16, ef_construction = 64)';

export function annShadowColumnType(): string {
  const config = readAnnShadowConfig();
  return `halfvec(${config.annDims})`;
}

export function annIndexCreateStep(
  table: FixTable,
  concurrent: boolean,
): FixSqlStep {
  const keyword: string = concurrent
    ? 'CREATE INDEX CONCURRENTLY IF NOT EXISTS'
    : 'CREATE INDEX IF NOT EXISTS';
  return {
    name: `create-${annIndexName(table)}`,
    statement:
      `${keyword} ${annIndexName(table)}\n` +
      `  ON ${table} USING hnsw (embedding_ann halfvec_cosine_ops)\n` +
      `  ${ANN_INDEX_WITH}`,
    execution: concurrent ? 'concurrent' : 'transaction',
    sessionSettings: concurrent
      ? undefined
      : [`SET LOCAL maintenance_work_mem = '256MB'`, 'SET LOCAL max_parallel_maintenance_workers = 0'],
    note: concurrent
      ? 'CONCURRENTLY：不阻塞读写，但较慢；会话级内存参数不施加（不在事务里，避免连接池污染）'
      : '非并发：建索引期间阻塞该表写入，用维护窗口跑',
  };
}

export function annIndexDropStep(
  table: FixTable,
  concurrent: boolean,
): FixSqlStep {
  return {
    name: `drop-invalid-${annIndexName(table)}`,
    statement: concurrent
      ? `DROP INDEX CONCURRENTLY IF EXISTS ${annIndexName(table)}`
      : `DROP INDEX IF EXISTS ${annIndexName(table)}`,
    execution: concurrent ? 'concurrent' : 'transaction',
    note: '仅在索引已存在但 indisvalid=false 时执行：CONCURRENTLY 失败会留下无效索引，必须先清掉才能重建',
  };
}

export function annIndexIsValidSql(table: FixTable): string {
  return `SELECT i.indisvalid AS valid
     FROM pg_index i
     JOIN pg_class c ON c.oid = i.indexrelid
    WHERE c.relname = '${annIndexName(table)}'`;
}

export function invalidAnnIndexListSql(): string {
  return `SELECT c.relname AS name
     FROM pg_index i
     JOIN pg_class c ON c.oid = i.indexrelid
    WHERE c.relname LIKE 'idx\\_%\\_embedding\\_ann'
      AND NOT i.indisvalid
    ORDER BY c.relname`;
}

export function reindexStep(indexName: string): FixSqlStep {
  return {
    name: `reindex-${indexName}`,
    statement: `REINDEX INDEX CONCURRENTLY ${quoteIdent(indexName)}`,
    execution: 'concurrent',
    note: 'CONCURRENTLY：不阻塞写入；必须独立连接直发（事务内会报 25001）',
  };
}

/** 单批影子列回填（每批最多 2000 行，由执行器循环并按批提交） */
export function annBackfillStep(table: FixTable, batchSize: number): FixSqlStep {
  return {
    name: `backfill-${table}`,
    statement: `WITH batch AS (
    SELECT id FROM ${table}
     WHERE embedding IS NOT NULL AND embedding_ann IS NULL
     LIMIT ${Math.max(1, Math.floor(batchSize))}
  )
  UPDATE ${table} t
     SET embedding_ann = fn_memory_ann_shadow(t.embedding)
    FROM batch
   WHERE t.id = batch.id`,
    execution: 'autocommit',
    note: '每批独立提交：禁止包成单事务（10 万行会变成分钟级长事务 + WAL 膨胀）',
  };
}

export function annGapCountSql(table: FixTable): string {
  return `SELECT count(*)::int AS gaps
     FROM ${table}
    WHERE embedding IS NOT NULL AND embedding_ann IS NULL`;
}

export function annColumnTypesSql(): string {
  return `SELECT c.relname AS table_name,
          format_type(a.atttypid, a.atttypmod) AS column_type
     FROM pg_attribute a
     JOIN pg_class c ON c.oid = a.attrelid
    WHERE a.attname = 'embedding_ann'
      AND NOT a.attisdropped
      AND c.relname IN ('world_facts', 'experiences', 'observations')`;
}

export function addAnnColumnStep(table: FixTable, columnType: string): FixSqlStep {
  return {
    name: `add-column-${table}`,
    statement: `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS embedding_ann ${columnType}`,
    execution: 'transaction',
    note: 'ADD COLUMN IF NOT EXISTS：列已存在时静默跳过，类型不符必须人工处置（本引擎不 DROP）',
  };
}

export function annShadowFunctionSteps(): FixSqlStep[] {
  const dims: number = readAnnShadowConfig().annDims;
  return [
    {
      name: 'create-fn_memory_ann_shadow',
      statement: `CREATE OR REPLACE FUNCTION fn_memory_ann_shadow(embedding vector)
RETURNS halfvec
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
  SELECT (subvector($1, 1, ${dims}))::halfvec
$$`,
      execution: 'transaction',
      note: '取前 N 维并降 halfvec：写入触发器与查询共用，保证口径一致',
    },
    {
      name: 'create-fn_memory_ann_shadow_apply',
      statement: `CREATE OR REPLACE FUNCTION fn_memory_ann_shadow_apply()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.embedding_ann := fn_memory_ann_shadow(NEW.embedding);
  RETURN NEW;
END
$$`,
      execution: 'transaction',
    },
  ];
}

export function annShadowTriggerSteps(table: FixTable): FixSqlStep[] {
  const name: string = `tg_zz_${table}_ann_shadow`;
  return [
    {
      name: `drop-${name}`,
      statement: `DROP TRIGGER IF EXISTS ${name} ON ${table}`,
      execution: 'transaction',
    },
    {
      name: `create-${name}`,
      statement:
        `CREATE TRIGGER ${name}\n` +
        `  BEFORE INSERT OR UPDATE OF embedding ON ${table}\n` +
        '  FOR EACH ROW EXECUTE FUNCTION fn_memory_ann_shadow_apply()',
      execution: 'transaction',
      note: 'tg_zz_* 字典序必须排在 tg_*_embedding 之后，否则影子列会静默 NULL',
    },
  ];
}

export function embeddingTriggerSteps(table: FixTable): FixSqlStep[] {
  const name: string = `tg_${table}_embedding`;
  return [
    {
      name: `drop-${name}`,
      statement: `DROP TRIGGER IF EXISTS ${name} ON ${table}`,
      execution: 'transaction',
    },
    {
      name: `create-${name}`,
      statement:
        `CREATE TRIGGER ${name}\n` +
        `  BEFORE INSERT OR UPDATE OF ${EMBEDDING_TRIGGER_COLUMNS[table]} ON ${table}\n` +
        '  FOR EACH ROW EXECUTE FUNCTION fn_memory_refresh_embedding()',
      execution: 'transaction',
      note: '与 deploy/db/03-triggers.sql 同源',
    },
  ];
}

export function analyzeStep(table: FixTable): FixSqlStep {
  return {
    name: `analyze-${table}`,
    statement: `ANALYZE ${table}`,
    execution: 'autocommit',
    note: '只允许出现在修复动作末尾（体检自身不做 ANALYZE）',
  };
}

export interface PlanSettingValues {
  randomPageCost: string;
  effectiveCacheSize: string;
}

/** 与 `plan-settings.sql` 同源：变量名、缺省值、字面量引号规则都一致 */
export function readPlanSettingValues(): PlanSettingValues {
  const randomPageCost: string = (process.env.PG_RANDOM_PAGE_COST ?? '1.1').trim();
  const effectiveCacheSize: string = (
    process.env.PG_EFFECTIVE_CACHE_SIZE ?? '4GB'
  ).trim();
  if (!/^\d+(\.\d+)?$/u.test(randomPageCost)) {
    throw new SetupActionError(
      'invalid_plan_setting',
      `PG_RANDOM_PAGE_COST 不是合法数值：${randomPageCost}`,
      '只接受 1.1 这类小数（不带单位）',
    );
  }
  if (!/^\d+(kB|MB|GB|TB)$/u.test(effectiveCacheSize)) {
    throw new SetupActionError(
      'invalid_plan_setting',
      `PG_EFFECTIVE_CACHE_SIZE 格式不合法：${effectiveCacheSize}`,
      '必须带单位，例如 4GB / 512MB',
    );
  }
  return { randomPageCost, effectiveCacheSize };
}

export function planSettingSteps(
  database: string,
  values: PlanSettingValues,
): FixSqlStep[] {
  const quoted: string = quoteIdent(database);
  return [
    {
      name: 'alter-database-random_page_cost',
      statement: `ALTER DATABASE ${quoted} SET random_page_cost = '${values.randomPageCost}'`,
      execution: 'autocommit',
      note: '值用 %L 语义（单引号字面量）：4GB 这类字符串不加引号会 trailing junk 中止',
    },
    {
      name: 'alter-database-effective_cache_size',
      statement: `ALTER DATABASE ${quoted} SET effective_cache_size = '${values.effectiveCacheSize}'`,
      execution: 'autocommit',
    },
  ];
}

export function currentDatabaseSql(): string {
  return 'SELECT current_database() AS database';
}

/** 标识符引用：只用于来自数据库自身的库名/索引名，双引号转义 */
export function quoteIdent(name: string): string {
  return `"${name.replace(/"/gu, '""')}"`;
}

export function fixBatchSize(): number {
  return Math.max(1, readIntEnv('SETUP_FIX_BATCH_SIZE', 2000, true));
}

/** 单动作最多回填多少批（防无界循环把连接占死） */
export function fixMaxBatches(): number {
  return Math.max(1, readIntEnv('SETUP_FIX_MAX_BATCHES', 50, true));
}
