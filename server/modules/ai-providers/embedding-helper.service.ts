import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import type { EmbeddingTable } from '@shared/api.interface';
import { readIntEnv } from '@server/common/utils/env';
import {
  EMBEDDING_PROVIDER,
  type AiProviderKind,
  type EmbeddingProvider,
} from './ai-providers.types';

/**
 * 嵌入应用层助手：向量生成/回填的统一出口。
 *
 * 回填策略按 Provider 分型：
 * - hosted：沿用 DB 侧集合式 SQL（fn_memory_backfill_embed），与历史行为一致；
 *   平台托管模式下写入侧向量由 DB 触发器同步生成，本助手只兜底失败行。
 * - openai-compat：应用侧循环（SELECT 空行 → Provider 批量嵌入 → UPDATE 回写）。
 *   自部署分支没有 rds_ai 触发器，新记忆的向量由 EMBED_SWEEP_MINUTES 驱动的
 *   应用内周期扫描补齐（关键词/实体/BM25 通道不受影响，写入即实时）。
 */
@Injectable()
export class EmbeddingHelperService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(EmbeddingHelperService.name);
  private sweepTimer: NodeJS.Timeout | null = null;
  private sweepRunning = false;

  constructor(
    @Inject(EMBEDDING_PROVIDER)
    private readonly provider: EmbeddingProvider,
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  get providerKind(): AiProviderKind {
    return this.provider.kind;
  }

  /** 查询侧嵌入：返回向量字符串形态（供 `${vec}::vector` SQL 复用既有写法） */
  async embedTextAsVectorString(text: string): Promise<string | null> {
    const vector = await this.provider.embedText(text);
    if (!vector || vector.length === 0) return null;
    return JSON.stringify(vector);
  }

  /** 裸向量（数值数组）：技能卡聚簇等需本地算余弦的场景用；失败返回 null 由调用方降级 */
  async embedVector(text: string): Promise<number[] | null> {
    const vector = await this.provider.embedText(text);
    return vector && vector.length > 0 ? vector : null;
  }

  /** 单表回填；返回本次补齐行数（hosted SQL 集合路径无法精确计数时返回 -1） */
  async backfillTable(
    table: EmbeddingTable,
    batchSize: number,
  ): Promise<number> {
    if (this.provider.kind === 'hosted') {
      await this.backfillViaDbFunction(table, batchSize);
      return -1;
    }
    return this.backfillViaProvider(table, batchSize);
  }

  /**
   * 单表向量升级重生成（v1.37.0）：已有向量按增强文本原地 UPDATE，
   * 不经 NULL 中转无可见性空窗；降级占位行（[ref:前缀）不参与。
   * 游标 afterId 推进，嵌入失败留 NULL 的行由既有回填入口兜底，不会卡住批次。
   * 返回本批实际处理行数与剩余未升级行数（remaining 按游标后计数）。
   */
  async refreshTable(
    table: EmbeddingTable,
    batchSize: number,
    afterId?: string,
  ): Promise<{ refreshed: number; remaining: number; lastId: string | null }> {
    const textCol = table === 'observations' ? 'statement' : 'content';
    const cursor = afterId ?? '00000000-0000-0000-0000-000000000000';
    const eligible = sql`embedding IS NOT NULL
      AND nullif(trim(${sql.raw(textCol)}), '') IS NOT NULL
      AND ${sql.raw(textCol)} NOT LIKE '[ref:%'`;
    const batchRaw = await this.db.execute(sql`
      SELECT id FROM ${sql.raw(table)}
      WHERE ${eligible} AND id > ${cursor}::uuid
      ORDER BY id
      LIMIT ${batchSize}
    `);
    const batchRows = batchRaw as unknown as { id?: unknown }[];
    const ids: string[] = [];
    for (const row of batchRows) {
      if (typeof row.id === 'string') ids.push(row.id);
    }
    if (ids.length === 0) {
      return { refreshed: 0, remaining: 0, lastId: null };
    }
    const lastId = ids[ids.length - 1];
    if (this.provider.kind === 'hosted') {
      await this.db.execute(sql`
        UPDATE ${sql.raw(table)} t
        SET embedding = fn_memory_backfill_embed(
          fn_memory_embed_input(t.${sql.raw(textCol)}, t.occurred_at, t.entities)
        )
        WHERE t.id IN (${sql.join(ids.map((id: string) => sql`${id}::uuid`), sql`, `)})
      `);
    } else {
      const rows = await this.db.execute(sql`
        SELECT id,
          trim(concat_ws(' ',
            to_char(occurred_at, 'YYYY-MM-DD'),
            (SELECT string_agg(elem, ' ')
             FROM jsonb_array_elements_text(coalesce(entities, '[]'::jsonb)) AS elem),
            ${sql.raw(textCol)}
          )) AS "text"
        FROM ${sql.raw(table)}
        WHERE id IN (${sql.join(ids.map((id: string) => sql`${id}::uuid`), sql`, `)})
      `);
      const list = rows as unknown as { id?: unknown; text?: unknown }[];
      const texts: { id: string; text: string }[] = [];
      for (const item of list) {
        if (typeof item.id === 'string' && typeof item.text === 'string') {
          texts.push({ id: item.id, text: item.text });
        }
      }
      const vectors = await this.provider.embedTexts(
        texts.map((row: { text: string }) => row.text),
      );
      for (let i = 0; i < texts.length; i += 1) {
        const vector = vectors[i];
        if (!vector) continue;
        const literal = JSON.stringify(vector);
        await this.db.execute(
          sql`UPDATE ${sql.raw(table)} SET embedding = ${literal}::vector WHERE id = ${texts[i].id}`,
        );
      }
    }
    const remainingRaw = await this.db.execute(sql`
      SELECT count(*)::int AS remaining FROM ${sql.raw(table)}
      WHERE ${eligible} AND id > ${lastId}::uuid
    `);
    const remainingRows = remainingRaw as unknown as { remaining?: unknown }[];
    const remaining = Number(remainingRows[0]?.remaining ?? 0);
    return { refreshed: ids.length, remaining, lastId };
  }

  onModuleInit(): void {
    const minutes: number = readIntEnv('EMBED_SWEEP_MINUTES', 0);
    if (minutes <= 0) return;
    const intervalMs = Math.max(1, minutes) * 60_000;
    this.sweepTimer = setInterval(() => {
      void this.runSweep();
    }, intervalMs);
    this.logger.log(
      `应用侧嵌入扫描已启用：每 ${minutes} 分钟一次（provider=${this.provider.kind}）`,
    );
  }

  onModuleDestroy(): void {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
  }

  private async runSweep(): Promise<void> {
    if (this.sweepRunning) return;
    this.sweepRunning = true;
    try {
      const tables: EmbeddingTable[] = [
        'world_facts',
        'experiences',
        'observations',
      ];
      for (const table of tables) {
        const filled = await this.backfillTable(table, 200);
        if (filled > 0) {
          this.logger.log(`嵌入扫描：${table} 补齐 ${filled} 行`);
        }
      }
    } catch (error) {
      this.logger.error(
        '嵌入扫描失败（不阻断后续周期）',
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.sweepRunning = false;
    }
  }

  /** hosted 路径：DB 函数集合式回填 */
  private async backfillViaDbFunction(
    table: EmbeddingTable,
    batchSize: number,
  ): Promise<void> {
    if (table === 'world_facts') {
      await this.db.execute(sql`
        WITH batch AS (
          SELECT id
          FROM world_facts
          WHERE embedding IS NULL AND nullif(trim(content), '') IS NOT NULL
          ORDER BY id
          LIMIT ${batchSize}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE world_facts w
        SET embedding = fn_memory_backfill_embed(
          fn_memory_embed_input(w.content, w.occurred_at, w.entities)
        )
        FROM batch b
        WHERE w.id = b.id
      `);
      return;
    }
    if (table === 'experiences') {
      await this.db.execute(sql`
        WITH batch AS (
          SELECT id
          FROM experiences
          WHERE embedding IS NULL AND nullif(trim(content), '') IS NOT NULL
          ORDER BY id
          LIMIT ${batchSize}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE experiences e
        SET embedding = fn_memory_backfill_embed(
          fn_memory_embed_input(e.content, e.occurred_at, e.entities)
        )
        FROM batch b
        WHERE e.id = b.id
      `);
      return;
    }
    await this.db.execute(sql`
      WITH batch AS (
        SELECT id
        FROM observations
        WHERE embedding IS NULL AND nullif(trim(statement), '') IS NOT NULL
        ORDER BY id
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE observations o
      SET embedding = fn_memory_backfill_embed(
        fn_memory_embed_input(o.statement, o.occurred_at, o.entities)
      )
      FROM batch b
      WHERE o.id = b.id
    `);
  }

  /** openai-compat 路径：应用侧取空行 → 批量嵌入 → 逐行回写 */
  private async backfillViaProvider(
    table: EmbeddingTable,
    batchSize: number,
  ): Promise<number> {
    const rows = await this.selectMissingRows(table, batchSize);
    if (rows.length === 0) return 0;
    const vectors = await this.provider.embedTexts(
      rows.map((row: { text: string }) => row.text),
    );
    let filled = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const vector = vectors[i];
      if (!vector) continue;
      const vectorLiteral = JSON.stringify(vector);
      const rowId = rows[i].id;
      if (table === 'world_facts') {
        await this.db.execute(
          sql`UPDATE world_facts SET embedding = ${vectorLiteral}::vector WHERE id = ${rowId}`,
        );
      } else if (table === 'experiences') {
        await this.db.execute(
          sql`UPDATE experiences SET embedding = ${vectorLiteral}::vector WHERE id = ${rowId}`,
        );
      } else {
        await this.db.execute(
          sql`UPDATE observations SET embedding = ${vectorLiteral}::vector WHERE id = ${rowId}`,
        );
      }
      filled += 1;
    }
    return filled;
  }

  private async selectMissingRows(
    table: EmbeddingTable,
    batchSize: number,
  ): Promise<{ id: string; text: string }[]> {
    const raw =
      table === 'world_facts'
        ? await this.db.execute(sql`
            SELECT id,
              trim(concat_ws(' ',
                to_char(occurred_at, 'YYYY-MM-DD'),
                (SELECT string_agg(elem, ' ')
                 FROM jsonb_array_elements_text(coalesce(entities, '[]'::jsonb)) AS elem),
                content
              )) AS "text"
            FROM world_facts
            WHERE embedding IS NULL AND nullif(trim(content), '') IS NOT NULL
            ORDER BY id
            LIMIT ${batchSize}
            FOR UPDATE SKIP LOCKED
          `)
        : table === 'experiences'
          ? await this.db.execute(sql`
              SELECT id,
                trim(concat_ws(' ',
                  to_char(occurred_at, 'YYYY-MM-DD'),
                  (SELECT string_agg(elem, ' ')
                   FROM jsonb_array_elements_text(coalesce(entities, '[]'::jsonb)) AS elem),
                  content
                )) AS "text"
              FROM experiences
              WHERE embedding IS NULL AND nullif(trim(content), '') IS NOT NULL
              ORDER BY id
              LIMIT ${batchSize}
              FOR UPDATE SKIP LOCKED
            `)
          : await this.db.execute(sql`
              SELECT id,
                trim(concat_ws(' ',
                  to_char(occurred_at, 'YYYY-MM-DD'),
                  (SELECT string_agg(elem, ' ')
                   FROM jsonb_array_elements_text(coalesce(entities, '[]'::jsonb)) AS elem),
                  statement
                )) AS "text"
              FROM observations
              WHERE embedding IS NULL AND nullif(trim(statement), '') IS NOT NULL
              ORDER BY id
              LIMIT ${batchSize}
              FOR UPDATE SKIP LOCKED
            `);
    const list = raw as unknown as { id?: unknown; text?: unknown }[];
    const rows: { id: string; text: string }[] = [];
    for (const item of list) {
      if (typeof item.id === 'string' && typeof item.text === 'string') {
        rows.push({ id: item.id, text: item.text });
      }
    }
    return rows;
  }
}
