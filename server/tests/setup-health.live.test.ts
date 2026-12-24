import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import postgres from 'postgres';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { pgSqlStateOf } from '@server/common/utils/pg-errors';
import { SetupHealthService } from '@server/platform/adapters/local/setup/setup-health.service';
import {
  SETUP_CHECK_IDS,
  type SetupCheckStatus,
  type SetupHealthResult,
} from '@server/platform/adapters/local/setup/setup.types';

/**
 * 真实库体检冒烟（v1.57.6 一期第 2 轮）。
 *
 * 目的不是断言具体红绿（那取决于部署状态），而是：
 * 1. 十个收集器在真实 catalog 上都能跑通（SQL 列名/类型没错）；
 * 2. 响应结构完整（组顺序、状态枚举、summary 对账）；
 * 3. 顺带把一份脱敏样例写到 `tmp/setup-health-sample.json`，供验收方写断言。
 *
 * 无数据库连接串时跳过（CI 不该因此失败）。
 */

const SAMPLE_PATH = join('tmp', 'setup-health-sample.json');
const VALID_STATUS: SetupCheckStatus[] = ['ok', 'warn', 'fail', 'unknown'];

function databaseUrl(): string {
  return (process.env.SUDA_DATABASE_URL ?? process.env.DATABASE_URL ?? '').trim();
}

/** 脱敏：库名替换为占位符，避免样例里出现客户环境标识 */
function redact(result: SetupHealthResult): SetupHealthResult {
  return {
    ...result,
    groups: result.groups.map((group) => {
      if (group.detail === undefined) return group;
      const detail: Record<string, unknown> = { ...group.detail };
      if (typeof detail.database === 'string') detail.database = '<database>';
      if (typeof detail.rawSettings === 'object') detail.rawSettings = '<omitted>';
      return { ...group, detail };
    }),
  };
}

test('真实库体检：10 组结构完整、状态合法、可落盘样例', async (t) => {
  const url: string = databaseUrl();
  if (url === '') {
    t.skip('无 SUDA_DATABASE_URL / DATABASE_URL，跳过真实库冒烟');
    return;
  }

  const client = postgres(url, { max: 2, onnotice: () => undefined });
  try {
    const db = drizzle(client) as unknown as PostgresJsDatabase;
    const result: SetupHealthResult = await new SetupHealthService(db).collect();

    assert.equal(result.mode, 'local');
    assert.deepEqual(
      result.groups.map((group) => group.id),
      [...SETUP_CHECK_IDS],
    );
    for (const group of result.groups) {
      assert.ok(
        VALID_STATUS.includes(group.status),
        `${group.id} 状态 ${group.status} 非法`,
      );
      assert.ok(group.title.length > 0);
      assert.ok(Array.isArray(group.findings));
      for (const finding of group.findings) {
        assert.ok(finding.code.length > 0, `${group.id} 有 finding 缺 code`);
        assert.ok(finding.message.length > 0, `${group.id} 有 finding 缺 message`);
        assert.ok(['info', 'warn', 'fail'].includes(finding.severity));
      }
    }

    assert.equal(
      result.summary.ok +
        result.summary.warn +
        result.summary.fail +
        result.summary.unknown,
      result.groups.length,
    );
    assert.equal(Number.isNaN(Date.parse(result.generatedAt)), false);

    const json: string = JSON.stringify(result);
    for (const forbidden of ['passwordHash', 'password":', 'LLM_API_KEY=', 'Bearer ']) {
      assert.equal(json.includes(forbidden), false, `体检结果不应包含 ${forbidden}`);
    }

    const sample: string = `${JSON.stringify(redact(result), null, 2)}\n`;
    mkdirSync(dirname(SAMPLE_PATH), { recursive: true });
    writeFileSync(SAMPLE_PATH, sample);
  } finally {
    await client.end({ timeout: 5 });
  }
});

/**
 * EXPLAIN ANALYZE 超时降级的机制前提：事务内 `SET LOCAL statement_timeout`
 * 能真的取消长查询且返回 SQLSTATE 57014。用 pg_sleep 代替真实慢查询验证，
 * 不依赖表的大小。
 */
test('事务内 SET LOCAL statement_timeout 能取消长查询（57014）', async (t) => {
  const url: string = databaseUrl();
  if (url === '') {
    t.skip('无 SUDA_DATABASE_URL / DATABASE_URL，跳过超时机制验证');
    return;
  }

  const client = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    const db = drizzle(client) as unknown as PostgresJsDatabase;
    let state: string | undefined;
    try {
      await db.transaction(async (tx): Promise<void> => {
        await tx.execute(sql.raw('SET LOCAL statement_timeout = 200'));
        await tx.execute(sql`SELECT pg_sleep(2)`);
      });
    } catch (error) {
      state = pgSqlStateOf(error);
    }
    assert.equal(state, '57014', '超时必须以 57014 报出，降级分支才认得');
  } finally {
    await client.end({ timeout: 5 });
  }
});
