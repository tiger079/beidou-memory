/**
 * temporal 族构造器：库内按业务日（Asia/Shanghai）分区成链，
 * 同表日内相邻两条记忆建一条无向边，权重 exp(-Δt/30d) 下限 0.1。
 */
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { sql } from 'drizzle-orm';
import { BUSINESS_TIMEZONE } from '../../memory/link-edges.shared';
import { MEMORY_TABLES } from './link-builder.shared';

export async function buildTemporalEdges(
  db: PostgresJsDatabase,
  bankId: string,
  sinceIso: string | null,
): Promise<void> {
  for (const table of MEMORY_TABLES) {
    await db.execute(sql`
      WITH ordered AS (
        SELECT id,
               bank_id,
               occurred_at,
               lag(id) OVER day_win AS prev_id,
               lag(occurred_at) OVER day_win AS prev_occurred_at
        FROM ${sql.raw(table.sqlName)}
        WHERE bank_id = ${bankId}
          AND occurred_at IS NOT NULL
        WINDOW day_win AS (
          PARTITION BY bank_id,
            date_trunc(
              'day',
              occurred_at AT TIME ZONE ${BUSINESS_TIMEZONE}::text
            )
          ORDER BY occurred_at, id
        )
      )
      INSERT INTO memory_links (
        bank_id, src_memory_id, dst_memory_id, src_network, dst_network,
        link_family, link_type, relation, weight, valid_from
      )
      SELECT bank_id,
             LEAST(prev_id, id),
             GREATEST(prev_id, id),
             ${table.network},
             ${table.network},
             'temporal',
             'temporal',
             NULL,
             GREATEST(
               0.1,
               ROUND(
                 exp(-abs(extract(epoch FROM (occurred_at - prev_occurred_at)))
                     / 86400.0 / 30.0)::numeric,
                 4
               )::float8
             ),
             GREATEST(prev_occurred_at, occurred_at)
      FROM ordered
      WHERE prev_id IS NOT NULL
      ${
        sinceIso === null
          ? sql``
          : sql`AND id IN (
              SELECT id FROM ${sql.raw(table.sqlName)}
              WHERE bank_id = ${bankId}
                AND _updated_at >= ${sinceIso}::timestamptz
            )`
      }
      ON CONFLICT (
        src_memory_id, dst_memory_id, link_type, COALESCE(relation, '')
      )
      DO UPDATE SET
        weight = EXCLUDED.weight,
        valid_from = EXCLUDED.valid_from,
        _updated_at = CURRENT_TIMESTAMP
    `);
  }
}
