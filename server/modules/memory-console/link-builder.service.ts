/**
 * 记忆间链接层构造器（memory_links）——编排层。
 * 四族边：temporal（时间链）/ semantic（语义近邻）/
 * entity（实体关联，无序对）/ causal（caused_by 有向边，src=结果 dst=原因）
 * 全部走唯一表达式索引 (src, dst, link_type, COALESCE(relation,'')) 的 upsert，
 * 重复执行幂等不产生重复行。
 * 分工：构造器在 ./link-builder/*.family.ts，统计在 stats.ts，运行记录在 runs.ts，
 * 本文件只保留对外方法签名与逐库逐族编排。
 */
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { asc, count, eq } from 'drizzle-orm';
import type {
  LinkBuildMode,
  LinkBuildResponse,
  LinkBuildRun,
  LinkBuildSwitches,
  LinkFamilyCount,
  LinkStatsResponse,
  PageResult,
} from '@shared/api.interface';
import type { LinkFamily } from '@shared/relation-taxonomy';
import { banks, relations as relationsTable } from '@server/database/schema';
import {
  buildRelationEdges,
  tagRelations as tagRelationRows,
} from './link-builder/entity-causal.family';
import {
  FAMILY_EXECUTION_ORDER,
  THRESHOLD_FALLBACK,
  type LinkBuildBankRow,
} from './link-builder/link-builder.shared';
import {
  cleanupStaleRuns,
  lastSuccessAt,
  listBuildRuns as listLinkBuildRuns,
  runFamilyStage,
} from './link-builder/runs';
import {
  buildSemanticEdges,
  sampleNearestDistances,
  statsOf,
} from './link-builder/semantic.family';
import {
  computeLinkStats,
  densityPair,
  familyEdgeCount,
  linksByFamily,
  memoryTotal,
} from './link-builder/stats';
import { buildTemporalEdges } from './link-builder/temporal.family';

@Injectable()
export class LinkBuilderService implements OnModuleInit {
  private readonly logger = new Logger(LinkBuilderService.name);

  /** 进程内并发守卫：同进程同时只允许一个构建任务（重启后自然释放） */
  private building = false;

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  async onModuleInit(): Promise<void> {
    await cleanupStaleRuns(this.db, this.logger);
  }

  /** A0：回填存量 relations 的 relation_type / link_family（只处理 IS NULL 行） */
  async tagRelations(): Promise<number> {
    return tagRelationRows(this.db, this.logger);
  }

  /**
   * A3：构建链接层（bankId 省略 = 遍历全部库；families 缺省四族全量）。
   * v1.22.1 异步受理：校验后立即返回，后台按 entity → causal → temporal →
   * semantic 顺序逐族执行，进度/结果看 link_build_runs（重启杀死的阶段由
   * onModuleInit 孤儿清理收尾，重跑幂等可续）。
   */
  async build(
    bankId?: string,
    families?: LinkFamily[],
    mode: LinkBuildMode = 'incremental',
    confirmFull = false,
  ): Promise<LinkBuildResponse> {
    if (mode === 'full' && confirmFull !== true) {
      throw new BadRequestException(
        '单环境应用数据只有一份：全量重建需显式确认（mode=full 且 confirmFull=true），默认请走增量',
      );
    }
    const requested: LinkFamily[] = FAMILY_EXECUTION_ORDER.filter(
      (family: LinkFamily) =>
        families === undefined ||
        families.length === 0 ||
        families.includes(family),
    );
    const empty: LinkBuildResponse = {
      accepted: false,
      mode,
      requestedFamilies: requested,
      banks: [],
      semanticThreshold: {
        sampleSize: 0,
        median: 0,
        p90: 0,
        chosen: THRESHOLD_FALLBACK,
      },
      relationsTagged: 0,
    };
    if (this.building) {
      this.logger.warn('链接层：已有构建任务在跑，本次请求忽略');
      return empty;
    }
    const bankRows: LinkBuildBankRow[] = await this.db
      .select({
        id: banks.id,
        name: banks.name,
        recallGraphEnabled: banks.recallGraphEnabled,
        linkIncrementalOnRetain: banks.linkIncrementalOnRetain,
        linkSemanticThreshold: banks.linkSemanticThreshold,
      })
      .from(banks)
      .where(bankId === undefined ? undefined : eq(banks.id, bankId))
      .orderBy(asc(banks.createdAt));
    if (bankId !== undefined && bankRows.length === 0) {
      throw new NotFoundException('记忆库不存在');
    }
    for (const bank of bankRows) {
      this.logger.log(
        `链接层：目标库 ${bank.name}（${bank.id}）模式 ${mode}，` +
          `graph=${bank.recallGraphEnabled} incrementalOnRetain=${bank.linkIncrementalOnRetain} ` +
          `semanticThreshold=${bank.linkSemanticThreshold ?? 'null'}`,
      );
    }
    this.building = true;
    void this.runBuild(bankRows, requested, mode).finally(() => {
      this.building = false;
    });
    return { ...empty, accepted: true };
  }

  /** 后台执行体：逐库逐族串行，单族失败留痕不阻断后续 */
  private async runBuild(
    bankRows: LinkBuildBankRow[],
    requested: LinkFamily[],
    mode: LinkBuildMode,
  ): Promise<void> {
    try {
      await this.tagRelations();
      for (const bank of bankRows) {
        let threshold: number | null = null;
        if (requested.includes('semantic')) {
          const samples = await sampleNearestDistances(
            this.db,
            this.logger,
            bank.id,
          );
          threshold = statsOf(samples).chosen;
          // 持久化实测阈值，供 retain 增量建边复用同一语义口径
          await this.db
            .update(banks)
            .set({ linkSemanticThreshold: threshold })
            .where(eq(banks.id, bank.id));
        } else {
          const rows = await this.db
            .select({ value: banks.linkSemanticThreshold })
            .from(banks)
            .where(eq(banks.id, bank.id));
          threshold = rows[0]?.value ?? THRESHOLD_FALLBACK;
        }
        this.logger.log(
          `链接层：库 ${bank.name}（${bank.id}）开始构建，` +
            `族 ${requested.join(',')}，语义阈值 ${threshold}`,
        );
        const switches: LinkBuildSwitches = {
          recallGraphEnabled: bank.recallGraphEnabled,
          linkIncrementalOnRetain: bank.linkIncrementalOnRetain,
          linkSemanticThreshold: bank.linkSemanticThreshold,
        };
        await this.runStages(
          bank.id,
          bank.name,
          requested,
          threshold,
          mode,
          switches,
        );
      }
    } catch (error) {
      this.logger.error(
        '链接层：后台构建异常终止',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /** 按执行序跑指定族；每族独立留痕，失败继续下一族 */
  private async runStages(
    bankId: string,
    bankName: string,
    requested: LinkFamily[],
    threshold: number,
    mode: LinkBuildMode,
    switches: LinkBuildSwitches,
  ): Promise<void> {
    const counts = new Map<LinkFamily, number>();
    for (const family of FAMILY_EXECUTION_ORDER) {
      if (!requested.includes(family)) continue;
      const watermark: Date | null =
        mode === 'incremental'
          ? await lastSuccessAt(this.db, bankId, family)
          : null;
      const sinceIso: string | null = watermark
        ? watermark.toISOString()
        : null;
      if (mode === 'incremental' && sinceIso === null) {
        this.logger.warn(
          `链接层：库 ${bankName} 族 ${family} 无上次成功水位，本次增量等同全量`,
        );
      } else if (sinceIso !== null) {
        this.logger.log(
          `链接层：库 ${bankName} 族 ${family} 增量水位 ${sinceIso}`,
        );
      }
      const stageMode: LinkBuildMode =
        mode === 'incremental' && sinceIso === null ? 'full' : mode;
      const edges = await runFamilyStage(
        this.db,
        this.logger,
        bankId,
        bankName,
        family,
        stageMode,
        switches,
        async (heartbeat: () => Promise<void>) => {
          if (family === 'entity' || family === 'causal') {
            await buildRelationEdges(
              this.db,
              this.logger,
              bankId,
              family,
              sinceIso,
            );
          } else if (family === 'temporal') {
            await buildTemporalEdges(this.db, bankId, sinceIso);
          } else {
            await buildSemanticEdges(
              this.db,
              this.logger,
              bankId,
              threshold,
              sinceIso,
              heartbeat,
            );
          }
          return familyEdgeCount(this.db, bankId, family);
        },
      );
      counts.set(family, edges);
    }
    await this.reportBankResult(bankId, bankName, counts);
  }

  private async reportBankResult(
    bankId: string,
    bankName: string,
    counts: Map<LinkFamily, number>,
  ): Promise<void> {
    const edges = await linksByFamily(this.db, bankId);
    const total = await memoryTotal(this.db, bankId);
    const [entityTotalRow] = await this.db
      .select({ total: count() })
      .from(relationsTable)
      .where(eq(relationsTable.bankId, bankId));
    const entityLinkTotal = Number(entityTotalRow?.total ?? 0);
    const totalEdges = edges.reduce(
      (sum: number, item: LinkFamilyCount) => sum + item.count,
      0,
    );
    const density = densityPair(totalEdges, entityLinkTotal, total);
    this.logger.log(
      `链接层：库 ${bankName} 完成，` +
        [...counts]
          .map(([family, n]: [LinkFamily, number]) => `${family} ${n}`)
          .join('、') +
        `，库内链接总数 ${totalEdges}，密度 ${density.densityUnitLinks}`,
    );
  }

  /** 运行记录分页（控制台可查，含失败留痕） */
  async listBuildRuns(
    bankId: string,
    page: number,
    pageSize: number,
  ): Promise<PageResult<LinkBuildRun>> {
    return listLinkBuildRuns(this.db, bankId, page, pageSize);
  }

  /** A4：链接层统计（记忆级 + 实体级双口径） */
  async linkStats(bankId: string): Promise<LinkStatsResponse> {
    return computeLinkStats(this.db, this.logger, bankId);
  }
}
