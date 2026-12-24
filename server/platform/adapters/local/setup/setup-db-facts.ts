import { Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

const logger = new Logger('SetupDbFacts');

/** DI 端口：单测传假实现即可覆盖向导链路，不必连真库（与 FIX_DB_PORT 同思路） */
export const SETUP_DB_FACTS_PORT = 'SETUP_DB_FACTS_PORT';

export type SetupDbFactsPort = () => Promise<SetupDbFacts>;

/**
 * 库侧事实的单一读取点（状态接口与安装向导共用）。
 *
 * 为什么抽出来：向导的维度分流必须和 `GET /api/setup/status` 用同一口径判断
 * 「库里有没有数据、列多少维」，两处各写一份 SQL 迟早漂移。
 *
 * 失败语义：查不到不等于报错——未建库的首次部署本来就没有这些表，
 * 调用方据此决定 `needsBootstrap` / `rebuild-volume`。
 */
export interface SetupDbFacts {
  worldFactsExists: boolean;
  banksExists: boolean;
  columnType: string | null;
  /** null = 统计失败（表存在但查不到数） */
  bankCount: number | null;
  /** `vector(4096)` → 4096；无维度或无列 → null */
  dbDims: number | null;
}

/** `vector(4096)` → 4096；无维度（快照丢 typmod）或无列 → null */
export function parseVectorDims(columnType: string | null): number | null {
  if (columnType === null) return null;
  const matched: RegExpMatchArray | null = columnType.match(/vector\((\d+)\)/u);
  if (matched === null) return null;
  const parsed: number = Number.parseInt(matched[1] ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function readSetupDbFacts(
  db: PostgresJsDatabase,
): Promise<SetupDbFacts> {
  const facts: SetupDbFacts = {
    worldFactsExists: false,
    banksExists: false,
    columnType: null,
    bankCount: null,
    dbDims: null,
  };

  try {
    const rows = (await db.execute(sql`
      SELECT to_regclass('public.world_facts') AS wf,
             to_regclass('public.banks') AS banks
    `)) as unknown as { wf: string | null; banks: string | null }[];
    facts.worldFactsExists = (rows[0]?.wf ?? null) !== null;
    facts.banksExists = (rows[0]?.banks ?? null) !== null;
  } catch (error: unknown) {
    logger.warn(`读取库结构失败：${messageOf(error)}`);
    return facts;
  }

  if (facts.worldFactsExists) {
    try {
      const rows = (await db.execute(sql`
        SELECT format_type(a.atttypid, a.atttypmod) AS column_type
        FROM pg_attribute a
        WHERE a.attrelid = to_regclass('public.world_facts')
          AND a.attname = 'embedding'
          AND NOT a.attisdropped
      `)) as unknown as { column_type: string | null }[];
      facts.columnType = rows[0]?.column_type ?? null;
      facts.dbDims = parseVectorDims(facts.columnType);
    } catch (error: unknown) {
      logger.warn(`读取 embedding 列类型失败：${messageOf(error)}`);
    }
  }

  if (facts.banksExists) {
    try {
      const rows = (await db.execute(sql`
        SELECT count(*)::int AS n FROM banks
      `)) as unknown as { n: number }[];
      facts.bankCount = rows[0]?.n ?? 0;
    } catch (error: unknown) {
      logger.warn(`统计记忆库数量失败：${messageOf(error)}`);
    }
  }

  return facts;
}
