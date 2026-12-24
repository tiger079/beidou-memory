import { Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { BankProbe } from './setup-state';

const logger = new Logger('SetupBankProbe');

/**
 * `banks` 存在性探针：状态判定的最后一个信号（「库里已经有数据」= 已在使用）。
 *
 * 两条查询而不是一条：`banks` 不存在时 `select ... from banks` 会在解析期报错，
 * 不能与 `to_regclass` 合并成一条（同 `setup-status.service.ts` 的处理）。
 */
export function createBankProbe(db: PostgresJsDatabase): BankProbe {
  return {
    async hasAnyBank(): Promise<boolean | null> {
      try {
        const tables = (await db.execute(sql`
          SELECT to_regclass('public.banks') AS banks
        `)) as unknown as { banks: string | null }[];
        if ((tables[0]?.banks ?? null) === null) return false;

        const rows = (await db.execute(sql`
          SELECT 1 AS hit FROM banks LIMIT 1
        `)) as unknown as { hit: number }[];
        return rows.length > 0;
      } catch (error: unknown) {
        // null = 不可达：调用侧按已初始化处理（fail-closed），绝不因此弹向导
        logger.warn(
          `banks 存在性探测失败（按已初始化处理）：${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        return null;
      }
    },
  };
}
