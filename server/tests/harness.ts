/**
 * v1.23.0 单测共享底座：直连应用 PG（复用平台 DrizzleDatabaseManager，
 * 与运行时同一套连接 / token / 结果形态处理），不引入任何新依赖。
 * 所有用例只创建带唯一 run 标记的 [API_TEST] 测试库，结束后级联清理。
 */
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { and, eq } from 'drizzle-orm';
import {
  banks,
  memoryLinks,
  worldFacts,
} from '../database/schema';
import type { PostgresJsDatabase } from '../database/database.provider';
import { deleteBankCascade } from '../modules/memory/bank-cascade.shared';

export interface TestContext {
  db: PostgresJsDatabase;
  manager: TestDatabaseManager;
  runTag: string;
}

/**
 * 单测连接管理器：优先用本地 postgres.js 直连。
 *
 * 历史实现直连平台 `DrizzleDatabaseManager`，这使 `server/tests` 无法离开平台
 * 私有包。现在改为自建连接：托管沙箱与本地版都只靠 `SUDA_DATABASE_URL` /
 * `DATABASE_URL` 就能跑单测，不引平台 SDK。
 */
export class TestDatabaseManager {
  private readonly client: ReturnType<typeof postgres>;
  private readonly database: PostgresJsDatabase;

  constructor(connectionString: string) {
    this.client = postgres(connectionString, { max: 2 });
    this.database = drizzle(this.client) as PostgresJsDatabase;
  }

  getDatabase(): PostgresJsDatabase {
    return this.database;
  }

  async disconnect(): Promise<void> {
    await this.client.end({ timeout: 5 });
  }
}

export async function createTestContext(): Promise<TestContext> {
  const connectionString =
    process.env.SUDA_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      '缺少数据库连接串：请设置 SUDA_DATABASE_URL 或 DATABASE_URL',
    );
  }
  const manager = new TestDatabaseManager(connectionString);
  return {
    db: manager.getDatabase(),
    manager,
    runTag: randomUUID().slice(0, 8),
  };
}

export async function closeTestContext(ctx: TestContext): Promise<void> {
  await ctx.manager.disconnect();
}

export async function createTestBank(
  ctx: TestContext,
  label: string,
): Promise<string> {
  const rows = await ctx.db
    .insert(banks)
    .values({
      name: `[API_TEST] v123-${label}-${ctx.runTag}`,
      background: 'v1.23.0 单测临时库，跑完即删',
    })
    .returning({ id: banks.id });
  const id = rows[0]?.id;
  if (id === undefined) throw new Error('测试库创建失败');
  return id;
}

/** 与生产同一套级联删除表清单（memory/bank-cascade.shared.ts 单点维护） */
export async function deleteTestBank(
  ctx: TestContext,
  bankId: string,
): Promise<void> {
  await deleteBankCascade(ctx.db, bankId);
}

export interface TestFactInput {
  content: string;
  causedBy?: string[];
  occurredAt?: string;
}

export async function insertTestFact(
  ctx: TestContext,
  bankId: string,
  fact: TestFactInput,
): Promise<string> {
  const rows = await ctx.db
    .insert(worldFacts)
    .values({
      bankId,
      content: fact.content,
      source: `v123-unit-${ctx.runTag}`,
      occurredAt: fact.occurredAt === undefined ? null : new Date(fact.occurredAt),
      causedBy: fact.causedBy ?? [],
      bm25Terms: '',
      entitiesBackfilledAt: new Date(),
    })
    .returning({ id: worldFacts.id });
  const id = rows[0]?.id;
  if (id === undefined) throw new Error('测试事实插入失败');
  return id;
}

export async function countCausalEdges(
  ctx: TestContext,
  bankId: string,
): Promise<number> {
  const rows = await ctx.db
    .select({ id: memoryLinks.id })
    .from(memoryLinks)
    .where(
      and(
        eq(memoryLinks.bankId, bankId),
        eq(memoryLinks.linkType, 'caused_by'),
      ),
    );
  return rows.length;
}
