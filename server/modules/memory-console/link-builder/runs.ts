/**
 * 链接层运行记录（link_build_runs）：孤儿清理、增量水位读取、
 * 逐族阶段留痕包装（成功/失败都落库）、控制台分页查询。
 */
import type { Logger } from '@nestjs/common';
import type { PostgresJsDatabase } from '@server/database/database.provider';
import { and, count, desc, eq, sql } from 'drizzle-orm';
import {
  isLinkBuildMode,
  type LinkBuildMode,
  type LinkBuildRun,
  type LinkBuildRunStatus,
  type LinkBuildSwitches,
  type PageResult,
} from '@shared/api.interface';
import {
  isLinkFamily,
  type LinkFamily,
} from '@shared/relation-taxonomy';
import { linkBuildRuns } from '@server/database/schema';
import { pgSqlStateOf, pgConstraintOf } from '@server/common/utils/pg-errors';
import { toIsoOrNull } from '../serialize.util';
import {
  STALE_RUN_MINUTES,
  staleRunMinutesOf,
  isLinkBuildSwitches,
} from './link-builder.shared';

/** 启动时把心跳停止超族阈值的 running 孤儿置 failed（热重载/重启杀死构建的留痕收尾）；
 * 判龄用 _updated_at（批内心跳续期），semantic 等长跑族按各自阈值，不再统一 10 分钟误杀；
 * DB 抖动只降级不中止启动（生产态 abortOnError=true），清理留给下次重启 */
export async function cleanupStaleRuns(
  db: PostgresJsDatabase,
  logger: Logger,
): Promise<void> {
  try {
    const stale = await db
      .update(linkBuildRuns)
      .set({
        status: 'failed',
        error: 'stale，服务重启导致',
        finishedAt: new Date(),
      })
      .where(
        and(
          eq(linkBuildRuns.status, 'running'),
          sql`_updated_at < now() - (case family
            when 'semantic' then ${staleRunMinutesOf('semantic')}
            else ${STALE_RUN_MINUTES}
          end || ' minutes')::interval`,
        ),
      )
      .returning({ id: linkBuildRuns.id });
    if (stale.length > 0) {
      logger.warn(
        `链接层：启动清理孤儿运行记录 ${stale.length} 条（running 心跳停止超族阈值 → failed；` +
          `semantic ${staleRunMinutesOf('semantic')} 分钟、其余 ${STALE_RUN_MINUTES} 分钟）`,
      );
    }
  } catch (err: unknown) {
    logger.warn(
      `链接层：启动清理孤儿运行记录失败，留待下次重启重试：${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}

/**
 * 批内心跳续期：把 running 行的 _updated_at 推到当前时刻，
 * 证明构建进程仍存活，使长跑族（semantic 实测 32 分钟）不被孤儿判定误杀。
 * 心跳失败只 warn 不阻断构建（判龄兜底仍有族阈值）。
 */
export async function refreshRunHeartbeat(
  db: PostgresJsDatabase,
  logger: Logger,
  runId: string,
): Promise<void> {
  try {
    await db
      .update(linkBuildRuns)
      .set({ updatedAt: new Date() })
      .where(
        and(eq(linkBuildRuns.id, runId), eq(linkBuildRuns.status, 'running')),
      );
  } catch (err: unknown) {
    logger.warn(
      `链接层：运行 ${runId} 心跳续期失败（不影响构建）：${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}

/** 增量水位：该库该族最近一次成功运行的阶段开始时刻（旧记录无则回退完成时间；都没有则 null 等同全量）。
 * 取开始时刻而非完成时刻：构建期间新写入的行 updatedAt 晚于开始时刻，下轮仍能命中 */
export async function lastSuccessAt(
  db: PostgresJsDatabase,
  bankId: string,
  family: LinkFamily,
): Promise<Date | null> {
  const rows = await db
    .select({
      startedAt: linkBuildRuns.startedAt,
      finishedAt: linkBuildRuns.finishedAt,
    })
    .from(linkBuildRuns)
    .where(
      and(
        eq(linkBuildRuns.bankId, bankId),
        eq(linkBuildRuns.family, family),
        eq(linkBuildRuns.status, 'ok'),
      ),
    )
    .orderBy(desc(linkBuildRuns.finishedAt))
    .limit(1);
  const startedAt: Date | null = rows[0]?.startedAt ?? null;
  if (startedAt !== null) return new Date(startedAt);
  const finishedAt: Date | null = rows[0]?.finishedAt ?? null;
  return finishedAt === null ? null : new Date(finishedAt);
}

/**
 * 逐族阶段包装：写 running 运行记录 + 阶段日志，失败写 failed/error 后继续下一族。
 * edges 统一口径：阶段完成后该族在 memory_links 的实际行数 COUNT（含历史存量），
 * 与 link-stats / ops 同源；构造器返回的处理条数不再作为留痕值
 */
export async function runFamilyStage(
  db: PostgresJsDatabase,
  logger: Logger,
  bankId: string,
  bankName: string,
  family: LinkFamily,
  mode: LinkBuildMode,
  switches: LinkBuildSwitches,
  fn: (heartbeat: () => Promise<void>) => Promise<number>,
): Promise<number> {
  const [run] = await db
    .insert(linkBuildRuns)
    .values({ bankId, bankName, family, mode, switches, status: 'running' })
    .returning({ id: linkBuildRuns.id });
  logger.log(
    `链接层：库 ${bankName}（${bankId}）族 ${family} 开始构建，模式 ${mode}`,
  );
  try {
    const edges = await fn((): Promise<void> =>
      refreshRunHeartbeat(db, logger, run.id),
    );
    await db
      .update(linkBuildRuns)
      .set({ status: 'ok', edges, finishedAt: new Date() })
      .where(eq(linkBuildRuns.id, run.id));
    logger.log(`链接层：库 ${bankId} 族 ${family} 完成，边数 ${edges}`);
    return edges;
  } catch (error) {
    let message = error instanceof Error ? error.message : String(error);
    // 沿 cause 链取 PostgreSQL SQLSTATE 与约束诊断（drizzle 包装后顶层无 code）
    const sqlState: string | undefined = pgSqlStateOf(error);
    if (sqlState !== undefined) {
      message = `[SQLSTATE ${sqlState}] ${message}`;
    }
    const diagnostics: string = pgConstraintOf(error);
    if (diagnostics !== '') {
      message = `${message} {${diagnostics}}`;
    }
    await db
      .update(linkBuildRuns)
      .set({ status: 'failed', error: message, finishedAt: new Date() })
      .where(eq(linkBuildRuns.id, run.id));
    logger.error(
      `链接层：库 ${bankId} 族 ${family} 构建失败：${message}`,
      error instanceof Error ? error.stack : undefined,
    );
    return 0;
  }
}

/** 运行记录分页（控制台可查，含失败留痕） */
export async function listBuildRuns(
  db: PostgresJsDatabase,
  bankId: string,
  page: number,
  pageSize: number,
): Promise<PageResult<LinkBuildRun>> {
  const where = eq(linkBuildRuns.bankId, bankId);
  const countRows = await db
    .select({ total: count() })
    .from(linkBuildRuns)
    .where(where);
  const rows = await db
    .select()
    .from(linkBuildRuns)
    .where(where)
    .orderBy(desc(linkBuildRuns.startedAt))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  const items: LinkBuildRun[] = rows.map((row) => ({
    id: row.id,
    bankId: row.bankId,
    bankName: row.bankName,
    mode: isLinkBuildMode(row.mode) ? row.mode : 'incremental',
    switches: isLinkBuildSwitches(row.switches) ? row.switches : null,
    family: isLinkFamily(row.family) ? row.family : 'entity',
    startedAt: toIsoOrNull(row.startedAt) ?? '',
    finishedAt: toIsoOrNull(row.finishedAt),
    edges: row.edges,
    status: (['running', 'ok', 'failed'] as const).includes(
      row.status as LinkBuildRunStatus,
    )
      ? (row.status as LinkBuildRunStatus)
      : 'failed',
    error: row.error,
  }));
  return {
    items,
    total: Number(countRows[0]?.total ?? 0),
    page,
    pageSize,
  };
}
