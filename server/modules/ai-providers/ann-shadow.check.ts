/**
 * ANN 影子列启动自检 / 体检收集。
 *
 * 形态归属：**shared 中的自部署钩子**。只读 `ann-shadow.config`（纯环境变量，
 * 无副作用）；**托管分支永不激活**：非 `openai-compat` 时配置硬关，
 * 自检只打一行 `ANN shadow: disabled` 就返回，托管库里也没有影子列。
 *
 * v1.57.6 一期第 2 轮重构：把「查询 + 判定」抽成 `collectAnnShadowHealth()`，
 * 启动自检 `assertAnnShadowReady()` 与部署体检（`/api/setup/health`）消费同一份结果。
 * **启动日志逐字不变**是本轮硬约束：所有文案由本文件的 `ann*Message()` 单点生成，
 * 两处共用，改文案等于同时改启动日志与体检页面（有意为之）。
 */
import { Logger } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { readBoolEnv } from '@server/common/utils/env';
import {
  ANN_SHADOW_TABLES,
  readAnnShadowConfig,
  type AnnShadowConfig,
} from './ann-shadow.config';

export interface AnnShadowCheckDeps {
  db: PostgresJsDatabase;
  log: (message: string) => void;
  warn: (message: string) => void;
}

/** 严格模式：自部署开启影子列后，任何一项不达标都退出（默认开） */
export function annShadowStrict(): boolean {
  return readBoolEnv('ANN_SHADOW_STRICT', true);
}

/**
 * 计划断言的最小数据量（world_facts 行数）。
 *
 * 低于此值时 planner 必然走扫描 + Sort（实测 1 行数据也如此），这不说明索引有问题；
 * 不设阈会使**全新部署永远无法全绿**（启动自检还会因 strict 直接退出）。
 */
export const ANN_PLAN_MIN_ROWS = 1000;

const logger = new Logger('AnnShadowCheck');

function fail(message: string): never {
  throw new Error(`[ann-shadow] ${message}`);
}

export type AnnShadowIssueCode =
  | 'disabled'
  | 'column-mismatch'
  | 'index-missing'
  | 'plan-setting-missing'
  | 'ann-gaps'
  | 'no-vectors'
  | 'index-degraded'
  | 'plan-small-data'
  | 'plan-ok'
  | 'plan-small-bank'
  | 'plan-not-used';

/** `fatal` = 启动期必须退出；体检页映射为 `fail` */
export type AnnShadowIssueSeverity = 'info' | 'warn' | 'fatal';

export interface AnnShadowIssue {
  code: AnnShadowIssueCode;
  severity: AnnShadowIssueSeverity;
  message: string;
}

/** 计划探针目标：行数、有效影子索引数、最大库（所有计划相关判定共用） */
export interface AnnPlanTarget {
  total: number;
  embedded: number;
  indexCount: number;
  topBankId: string | null;
  topBankRows: number;
}

export interface AnnShadowProbe extends AnnPlanTarget {
  plan: string;
}

export interface AnnShadowHealth {
  active: boolean;
  reason: string;
  strict: boolean;
  config: AnnShadowConfig;
  /** 各阶段是否真的跑过：遇 fatal 会提前返回，后续阶段未跑时体检页必须显示「跳过」而不是 ok */
  checked: {
    columns: boolean;
    indexes: boolean;
    planSettings: boolean;
    plan: boolean;
  };
  columnTypes: Record<string, string>;
  validIndexCount: number;
  planSettings: string[];
  hasRandomPageCost: boolean;
  /** world_facts 里「有 embedding 但影子列为空」的行数（沿用启动自检口径：>0 即告警） */
  annGapCount: number;
  probe: AnnShadowProbe | null;
  issues: AnnShadowIssue[];
}

function emptyHealth(
  config: AnnShadowConfig,
  strict: boolean,
): AnnShadowHealth {
  return {
    active: config.active,
    reason: config.reason,
    strict,
    config,
    checked: { columns: false, indexes: false, planSettings: false, plan: false },
    columnTypes: {},
    validIndexCount: 0,
    planSettings: [],
    hasRandomPageCost: false,
    annGapCount: 0,
    probe: null,
    issues: [],
  };
}

async function columnTypes(
  db: PostgresJsDatabase,
): Promise<Record<string, string>> {
  const rows = (await db.execute(sql`
    SELECT c.relname AS table_name,
           format_type(a.atttypid, a.atttypmod) AS column_type
      FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
     WHERE a.attname = 'embedding_ann'
       AND NOT a.attisdropped
       AND c.relname IN ('world_facts', 'experiences', 'observations')
  `)) as unknown as { table_name: string; column_type: string }[];
  const map: Record<string, string> = {};
  for (const row of rows) map[row.table_name] = row.column_type;
  return map;
}

async function validAnnIndexCount(db: PostgresJsDatabase): Promise<number> {
  const rows = (await db.execute(sql`
    SELECT count(*)::int AS total
      FROM pg_index i
      JOIN pg_class c ON c.oid = i.indexrelid
     WHERE c.relname LIKE 'idx\\_%\\_embedding\\_ann'
       AND i.indisvalid
  `)) as unknown as { total: number }[];
  return rows[0]?.total ?? 0;
}

async function planSettings(db: PostgresJsDatabase): Promise<string[]> {
  const rows = (await db.execute(sql`
    SELECT coalesce(array_to_string(s.setconfig, ','), '') AS config
      FROM pg_db_role_setting s
      JOIN pg_database d ON d.oid = s.setdatabase
     WHERE d.datname = current_database() AND s.setrole = 0
     LIMIT 1
  `)) as unknown as { config: string }[];
  const raw: string = rows[0]?.config ?? '';
  return raw.length === 0 ? [] : raw.split(',');
}

async function nullGapCount(db: PostgresJsDatabase): Promise<number> {
  const rows = (await db.execute(sql`
    SELECT count(*)::int AS gaps FROM (
      SELECT 1 FROM world_facts
       WHERE embedding IS NOT NULL AND embedding_ann IS NULL LIMIT 1
    ) t
  `)) as unknown as { gaps: number }[];
  return rows[0]?.gaps ?? 0;
}

/**
 * 探针目标：表内向量总数、有效影子索引数、影子列最多行数的库。
 * 返回 `null` 表示「表内暂无向量」（与启动自检「跳过计划断言」同一判定）。
 */
export async function resolveAnnPlanTarget(
  db: PostgresJsDatabase,
): Promise<AnnPlanTarget | null> {
  const stats = (await db.execute(sql`
    SELECT count(*)::int AS total,
           count(*) FILTER (WHERE embedding IS NOT NULL)::int AS embedded
      FROM world_facts
  `)) as unknown as { total: number; embedded: number }[];
  const total: number = stats[0]?.total ?? 0;
  const embedded: number = stats[0]?.embedded ?? 0;
  if (total === 0 || embedded === 0) return null;

  const indexCount: number = await validAnnIndexCount(db);
  if (indexCount === 0) {
    return { total, embedded, indexCount: 0, topBankId: null, topBankRows: 0 };
  }

  const top = (await db.execute(sql`
    SELECT bank_id::text AS bank_id, count(*)::int AS rows
      FROM world_facts
     WHERE embedding_ann IS NOT NULL
     GROUP BY bank_id
     ORDER BY count(*) DESC
     LIMIT 1
  `)) as unknown as { bank_id: string; rows: number }[];
  const topBankId: string | null = top[0]?.bank_id ?? null;
  if (topBankId === null) return null;

  return {
    total,
    embedded,
    indexCount,
    topBankId,
    topBankRows: top[0]?.rows ?? 0,
  };
}

/** 计划探针 SQL：`analyze=false` 只出计划（启动自检），`true` 真执行（体检，需自带超时） */
export function annPlanSql(
  target: AnnPlanTarget,
  analyze: boolean,
): SQL {
  const bankFilter = sql`bank_id = ${target.topBankId}::uuid`;
  const options: SQL = sql.raw(analyze ? '(ANALYZE, COSTS OFF)' : '(COSTS OFF)');
  return sql`
    EXPLAIN ${options}
    SELECT id FROM world_facts
     WHERE embedding_ann IS NOT NULL
       AND ${bankFilter}
     ORDER BY embedding_ann <=> (
       SELECT fn_memory_ann_shadow(embedding) FROM world_facts
        WHERE embedding IS NOT NULL LIMIT 1)
     LIMIT 20
  `;
}

export function annPlanText(rows: Record<string, unknown>[]): string {
  return rows.map((row) => String(row['QUERY PLAN'] ?? '')).join('\n');
}

/** 从 `EXPLAIN (ANALYZE)` 文本里取 Execution Time（毫秒）；取不到返回 null */
export function annPlanExecutionMs(plan: string): number | null {
  const matched = /Execution Time:\s*([\d.]+)\s*ms/u.exec(plan);
  if (matched === null) return null;
  const value: number = Number(matched[1]);
  return Number.isFinite(value) ? value : null;
}

export function planUsesAnnIndex(plan: string): boolean {
  return plan.includes('embedding_ann') && /Index Scan/i.test(plan);
}

export function planBankShare(target: AnnPlanTarget): number {
  return target.total === 0 ? 1 : target.topBankRows / target.total;
}

// ---------------------------------------------------------------------------
// 文案单点：启动日志与体检页共用，改动即同时影响两处（刻意如此）
// ---------------------------------------------------------------------------

export function annDisabledMessage(reason: string): string {
  return `ANN shadow: disabled (${reason})`;
}

export function annColumnMismatchMessage(
  table: string,
  actual: string | undefined,
  expected: string,
): string {
  return (
    `${table}.embedding_ann 实际为 ${actual ?? '(缺失)'}，期望 ${expected}。` +
    '请用 EMBED_ANN_SHADOW=on 重建库（initdb 会回放 deploy/db/local/ann-shadow.sql）'
  );
}

export function annIndexMissingMessage(indexCount: number): string {
  return (
    `有效影子索引 ${indexCount} 个，期望 ${ANN_SHADOW_TABLES.length} 个。` +
    '全新空卷由 initdb 自动建（deploy/db/local/ann-shadow.sql）；已有历史数据的卷不重跑 initdb，' +
    '执行 deploy/db/local/ann-index.sql（游标分批回填 + CREATE INDEX CONCURRENTLY）'
  );
}

export function annPlanSettingMessage(): string {
  return (
    '库级 random_page_cost 不是 1.1：实测默认 4 时 planner 会走 idx_*_bank + Sort ' +
    '（1518ms）绕过 13ms 的 HNSW，且不报错。请执行 deploy/db/local/plan-settings.sql'
  );
}

export function annGapMessage(): string {
  return (
    '存在「有 embedding 但影子列为空」的行：ann-index.sql 的回填尚未跑完，' +
    '这些行不会进入 ANN 候选（精确路径不受影响）'
  );
}

export function annNoVectorsMessage(): string {
  return 'ANN shadow: enabled（表内暂无向量，跳过计划断言）';
}

export function annSmallDataMessage(rows: number): string {
  return (
    `数据量不足以判定计划（${rows} 行，阈值 ${ANN_PLAN_MIN_ROWS}），` +
    '数据量上来后自动生效'
  );
}

export function annIndexDegradedMessage(total: number): string {
  return (
    `ANN shadow: 有 ${total} 行向量但缺 idx_*_embedding_ann，运行期已退回精确扫描` +
    '（全表扫描，2 万行 4096 维约 1.3–1.9s）。执行 deploy/db/local/ann-index.sql 建索引后重启即生效'
  );
}

export function annPlanOkMessage(
  config: AnnShadowConfig,
  share: number,
): string {
  return (
    `ANN shadow: enabled（halfvec(${config.annDims})，K=${config.candidates}，` +
    `ef_search=${config.efSearch}，最大库占比 ${(share * 100).toFixed(1)}% → Index Scan）`
  );
}

export function annPlanDetail(share: number, plan: string): string {
  return `最大库占比 ${(share * 100).toFixed(1)}%，实际计划：\n${plan}`;
}

export function annSmallBankMessage(share: number, plan: string): string {
  return `ANN shadow: enabled（小库走非 HNSW 计划属预期）${annPlanDetail(share, plan)}`;
}

export function annPlanNotUsedMessage(share: number, plan: string): string {
  return (
    `计划未使用 idx_*_embedding_ann：${annPlanDetail(share, plan)}\n` +
    '若 random_page_cost 已为 1.1 仍如此，请 ANALYZE 三张表后重启；' +
    '不要用会话级 SET enable_seqscan（排不掉 btree + Sort）'
  );
}

// ---------------------------------------------------------------------------
// 收集与启动自检
// ---------------------------------------------------------------------------

/**
 * 收集影子列健康度（只读，不执行 ANALYZE/VACUUM）。
 *
 * 遇到 fatal 立即返回：与旧实现「fail() 即抛、后续查询不再发」保持一致的副作用边界
 * （列缺失时继续跑 EXPLAIN 会直接报 SQL 错，错误形态会变）。
 */
export async function collectAnnShadowHealth(
  db: PostgresJsDatabase,
): Promise<AnnShadowHealth> {
  const config: AnnShadowConfig = readAnnShadowConfig();
  const strict: boolean = annShadowStrict();
  const health: AnnShadowHealth = emptyHealth(config, strict);

  if (!config.active) {
    health.issues.push({
      code: 'disabled',
      severity: 'info',
      message: annDisabledMessage(config.reason),
    });
    return health;
  }

  health.columnTypes = await columnTypes(db);
  health.checked.columns = true;
  for (const table of ANN_SHADOW_TABLES) {
    const expected = `halfvec(${config.annDims})`;
    if (health.columnTypes[table] !== expected) {
      health.issues.push({
        code: 'column-mismatch',
        severity: 'fatal',
        message: annColumnMismatchMessage(
          table,
          health.columnTypes[table],
          expected,
        ),
      });
    }
  }
  if (health.issues.some((issue) => issue.severity === 'fatal')) return health;

  health.validIndexCount = await validAnnIndexCount(db);
  health.checked.indexes = true;
  if (health.validIndexCount !== ANN_SHADOW_TABLES.length) {
    health.issues.push({
      code: 'index-missing',
      severity: 'fatal',
      message: annIndexMissingMessage(health.validIndexCount),
    });
    return health;
  }

  health.planSettings = await planSettings(db);
  health.checked.planSettings = true;
  health.hasRandomPageCost = health.planSettings.some(
    (item: string) => item === 'random_page_cost=1.1',
  );
  if (!health.hasRandomPageCost) {
    health.issues.push({
      code: 'plan-setting-missing',
      severity: strict ? 'fatal' : 'warn',
      message: annPlanSettingMessage(),
    });
    if (strict) return health;
  }

  health.annGapCount = await nullGapCount(db);
  if (health.annGapCount > 0) {
    health.issues.push({
      code: 'ann-gaps',
      severity: 'warn',
      message: annGapMessage(),
    });
  }

  const target = await resolveAnnPlanTarget(db);
  health.checked.plan = true;
  if (target === null) {
    health.issues.push({
      code: 'no-vectors',
      severity: 'info',
      message: annNoVectorsMessage(),
    });
    return health;
  }
  if (target.indexCount === 0) {
    health.issues.push({
      code: 'index-degraded',
      severity: 'warn',
      message: annIndexDegradedMessage(target.total),
    });
    return health;
  }

  if (target.total < ANN_PLAN_MIN_ROWS) {
    health.issues.push({
      code: 'plan-small-data',
      severity: 'info',
      message: annSmallDataMessage(target.total),
    });
    return health;
  }

  const rows = (await db.execute(annPlanSql(target, false))) as unknown as Record<
    string,
    unknown
  >[];
  const plan: string = annPlanText(rows);
  health.probe = { ...target, plan };

  const share: number = planBankShare(target);
  if (planUsesAnnIndex(plan)) {
    health.issues.push({
      code: 'plan-ok',
      severity: 'info',
      message: annPlanOkMessage(config, share),
    });
    return health;
  }
  if (share <= 0.5) {
    health.issues.push({
      code: 'plan-small-bank',
      severity: 'info',
      message: annSmallBankMessage(share, plan),
    });
    return health;
  }
  health.issues.push({
    code: 'plan-not-used',
    severity: strict ? 'fatal' : 'warn',
    message: annPlanNotUsedMessage(share, plan),
  });
  return health;
}

/**
 * 自检入口。未启用时只打印一行原因（托管形态必须打印 disabled，便于验收对照）。
 *
 * 逐条按收集顺序输出：fatal → 抛出（与旧实现同一 `[ann-shadow] ` 前缀与文案）。
 */
export async function assertAnnShadowReady(
  deps: AnnShadowCheckDeps,
): Promise<void> {
  const health: AnnShadowHealth = await collectAnnShadowHealth(deps.db);
  for (const issue of health.issues) {
    if (issue.severity === 'fatal') fail(issue.message);
    if (issue.severity === 'warn') {
      deps.warn(issue.message);
      continue;
    }
    deps.log(issue.message);
  }
}

export const annShadowLogger = logger;
