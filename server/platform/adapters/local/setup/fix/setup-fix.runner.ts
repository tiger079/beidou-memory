import { sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import type { FixExecution, FixSqlStep } from './setup-fix.sql';

/**
 * 执行器（自部署专属，v1.58.0）。
 *
 * **唯一的硬边界都在这一个文件里**：`execution` 决定语句是否进事务。
 * - `concurrent` / `autocommit` → `db.execute`（自动提交，事务块外）：CONCURRENTLY 只能这样跑，
 *   否则 Postgres 报 `25001 CREATE INDEX CONCURRENTLY cannot run inside a transaction block`；
 * - `transaction` → `db.transaction`，`sessionSettings` 用 `SET LOCAL` 只在事务内生效
 *   （禁止会话级 SET：drizzle 连接来自池，用完不 RESET 会污染后续查询）。
 *
 * 为了能对这条硬边界做确定性单测（真实 CONCURRENTLY 要真库 + 真有数据），
 * 这里通过 `FixDbPort` 接数据库，测试用假实现断言「concurrent 步骤从不进 transaction」。
 */

export interface FixDbPort {
  execute(statement: string): Promise<unknown>;
  transaction(statements: string[]): Promise<unknown>;
}

/** 注入 token：Service 只依赖端口，不直接摸 drizzle 实例（本地单测可传假实现） */
export const FIX_DB_PORT = 'FIX_DB_PORT';

export interface StepOutcome {
  durationMs: number;
  rows: number;
}

export function createFixDb(db: PostgresJsDatabase): FixDbPort {
  return {
    execute: (statement: string): Promise<unknown> =>
      db.execute(sql.raw(statement)),
    transaction: (statements: string[]): Promise<unknown> =>
      db.transaction(async (tx): Promise<unknown> => {
        let last: unknown = null;
        for (const statement of statements) {
          last = await tx.execute(sql.raw(statement));
        }
        return last;
      }),
  };
}

/** postgres.js 的 RowList 带 `count`（受影响行数）；普通结果集退回数组长度 */
export function rowCountOf(result: unknown): number {
  if (typeof result === 'object' && result !== null) {
    const count: unknown = (result as { count?: unknown }).count;
    if (typeof count === 'number') return count;
  }
  return Array.isArray(result) ? result.length : 0;
}

export function usesTransaction(execution: FixExecution): boolean {
  return execution === 'transaction';
}

export async function runFixStep(
  db: FixDbPort,
  step: FixSqlStep,
): Promise<StepOutcome> {
  const startedAt: number = Date.now();
  const result: unknown = usesTransaction(step.execution)
    ? await db.transaction([
        ...(step.sessionSettings ?? []),
        step.statement,
      ])
    : await db.execute(step.statement);
  return {
    durationMs: Date.now() - startedAt,
    rows: rowCountOf(result),
  };
}

/** 简单查询取第一行（索引有效性、库名、gap 计数等） */
export async function queryFirstRow(
  db: FixDbPort,
  statement: string,
): Promise<Record<string, unknown> | null> {
  const result: unknown = await db.execute(statement);
  if (!Array.isArray(result) || result.length === 0) return null;
  const first: unknown = result[0];
  if (typeof first !== 'object' || first === null) return null;
  return first as Record<string, unknown>;
}

export async function queryRows(
  db: FixDbPort,
  statement: string,
): Promise<Record<string, unknown>[]> {
  const result: unknown = await db.execute(statement);
  if (!Array.isArray(result)) return [];
  return result.filter(
    (row): row is Record<string, unknown> =>
      typeof row === 'object' && row !== null,
  );
}
