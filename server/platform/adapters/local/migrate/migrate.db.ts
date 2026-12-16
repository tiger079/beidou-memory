import type postgres from 'postgres';

import type { MigrationDb, MigrationParam } from './migrate.runner';

type SqlClient = ReturnType<typeof postgres>;

/**
 * postgres.js → 迁移端口（自部署专属，v1.67.0）。
 *
 * 为什么不用 drizzle：迁移文件是**多语句脚本**，drizzle 的 `execute(sql.raw(...))`
 * 走预处理协议、一条语句一次；postgres.js 的 `unsafe()` 在无参数时走简单协议，
 * 可以整文件一次执行。`CONCURRENTLY` 这类必须在事务外跑的语句由 runner 预检拒绝 ——
 * 预检看的是**剥掉注释与字符串字面量后的骨架**（`migrate.sql-text.ts`），所以注释里
 * 提到这个词不会被误判，而真语句一定会被拦。
 *
 * 输入值一律参数化（版本号来自文件名、错误文本来自数据库，都不拼进 SQL）。
 */

type UnsafeExecutor = (
  query: string,
  params?: (string | number | boolean | null)[],
) => Promise<unknown>;

export function asRecords(rows: unknown): Record<string, unknown>[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter(
      (row: unknown): row is Record<string, unknown> =>
        typeof row === 'object' && row !== null,
    )
    .map((row: Record<string, unknown>) => ({ ...row }));
}

function buildDb(unsafe: UnsafeExecutor): MigrationDb {
  return {
    async query(
      text: string,
      params?: readonly MigrationParam[],
    ): Promise<Record<string, unknown>[]> {
      const values: MigrationParam[] | undefined =
        params === undefined ? undefined : [...params];
      const rows: unknown = await unsafe(text, values);
      return asRecords(rows);
    },
    async script(text: string): Promise<void> {
      // 无参数 → 简单协议，允许一个文件里多条语句
      await unsafe(text);
    },
    async transaction(work: (tx: MigrationDb) => Promise<void>): Promise<void> {
      await work(this);
    },
    async tryAdvisoryLock(): Promise<boolean> {
      throw new Error('事务内不能获取迁移锁（runner 只在最外层加锁）');
    },
    async unlockAdvisory(): Promise<void> {
      throw new Error('事务内不能释放迁移锁');
    },
  };
}

export function createMigrationDb(client: SqlClient): MigrationDb {
  const outer: MigrationDb = buildDb(
    (query: string, params?: (string | number | boolean | null)[]): Promise<unknown> =>
      params === undefined ? client.unsafe(query) : client.unsafe(query, params),
  );
  return {
    ...outer,
    async transaction(work: (tx: MigrationDb) => Promise<void>): Promise<void> {
      await client.begin(async (tx): Promise<void> => {
        const inner: MigrationDb = buildDb(
          (
            query: string,
            params?: (string | number | boolean | null)[],
          ): Promise<unknown> =>
            params === undefined ? tx.unsafe(query) : tx.unsafe(query, params),
        );
        await work(inner);
      });
    },
    async tryAdvisoryLock(key: string): Promise<boolean> {
      const rows: Record<string, unknown>[] = await outer.query(
        'SELECT pg_try_advisory_lock($1::bigint) AS locked',
        [key],
      );
      return rows[0]?.locked === true;
    },
    async unlockAdvisory(key: string): Promise<void> {
      await outer.query('SELECT pg_advisory_unlock($1::bigint)', [key]);
    },
  };
}
