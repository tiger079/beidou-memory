/**
 * 心智模型刷新核心（v1.33.0）：增量水位刷新与记忆文本构建原语，
 * 归记忆核心域所有；控制台 MentalModelsService 与周任务均委托本服务，
 * 避免核心域反向依赖控制台。
 */
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { and, desc, eq, gt, lt } from 'drizzle-orm';
import {
  banks,
  experiences,
  mentalModels,
  observations,
  worldFacts,
} from '@server/database/schema';
import { toIsoOrNull } from '@server/common/utils/serialize';
import { countNetworkRows } from './memory-primitives';
import { AiService } from './ai.service';
import { appendModelHistory } from './mental-model-history';
import { sanitizeUtf8 } from './text-sanitize';

const MEMORY_TEXT_LIMIT = 6000;

@Injectable()
export class MentalModelRefreshService {
  private readonly logger = new Logger(MentalModelRefreshService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
    private readonly aiService: AiService,
  ) {}

  /**
   * 增量水位刷新（对齐官方 mental_model_refresh）：
   * 每个模型以其 refreshedAt（未刷新过则 createdAt）为水位，
   * 水位后无新记忆则跳过；有新记忆时新记忆优先、旧记忆补足后重算答案。
   */
  async refreshAllIncremental(
    bankId: string,
    minNewMemories: number = 1,
  ): Promise<{ refreshed: number; skipped: number }> {
    const models = await this.db
      .select()
      .from(mentalModels)
      .where(eq(mentalModels.bankId, bankId));
    let refreshed = 0;
    let skipped = 0;
    for (const model of models) {
      const watermark: Date = model.refreshedAt ?? model.createdAt;
      const newCountRows = await this.countMemoriesSince(bankId, watermark);
      if (newCountRows < minNewMemories) {
        skipped += 1;
        continue;
      }
      try {
        const memoryText = await this.buildMemoryText(
          model.bankId,
          watermark,
        );
        const output: unknown = await this.aiService.mentalModelRefresh(
          model.question,
          memoryText,
        );
        if (
          typeof output === 'object' &&
          output !== null &&
          'answer' in output &&
          typeof output.answer === 'string'
        ) {
          const refreshedAt = new Date();
          await this.db
            .update(mentalModels)
            .set({
              answer: sanitizeUtf8(output.answer),
              refreshedAt,
              history: appendModelHistory(model.history, {
                answer: model.answer,
                refreshedAt: toIsoOrNull(model.refreshedAt),
                capturedAt: refreshedAt.toISOString(),
              }),
            })
            .where(eq(mentalModels.id, model.id));
          refreshed += 1;
        } else {
          skipped += 1;
          this.logger.warn(
            `心智模型 ${model.id} 增量刷新返回缺少 answer 字段`,
          );
        }
      } catch (error) {
        skipped += 1;
        this.logger.error(
          `心智模型 ${model.id} 增量刷新失败（不阻断其余模型）`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    return { refreshed, skipped };
  }

  async countMemoriesSince(
    bankId: string,
    watermark: Date,
  ): Promise<number> {
    return countNetworkRows(this.db, bankId, watermark);
  }

  /** 构建记忆文本；传入水位时新记忆置顶，旧记忆补足 */
  async buildMemoryText(
    bankId: string,
    watermark?: Date,
  ): Promise<string> {
    const factRows =
      watermark === undefined
        ? await this.db
            .select({ content: worldFacts.content })
            .from(worldFacts)
            .where(eq(worldFacts.bankId, bankId))
            .orderBy(desc(worldFacts.createdAt), desc(worldFacts.id))
            .limit(50)
        : [
            ...(await this.db
              .select({ content: worldFacts.content })
              .from(worldFacts)
              .where(
                and(
                  eq(worldFacts.bankId, bankId),
                  gt(worldFacts.createdAt, watermark),
                ),
              )
              .orderBy(desc(worldFacts.createdAt), desc(worldFacts.id))
              .limit(50)),
            ...(await this.db
              .select({ content: worldFacts.content })
              .from(worldFacts)
              .where(
                and(
                  eq(worldFacts.bankId, bankId),
                  lt(worldFacts.createdAt, watermark),
                ),
              )
              .orderBy(desc(worldFacts.createdAt), desc(worldFacts.id))
              .limit(50)),
          ];
    const expRows =
      watermark === undefined
        ? await this.db
            .select({ content: experiences.content })
            .from(experiences)
            .where(eq(experiences.bankId, bankId))
            .orderBy(desc(experiences.createdAt), desc(experiences.id))
            .limit(50)
        : [
            ...(await this.db
              .select({ content: experiences.content })
              .from(experiences)
              .where(
                and(
                  eq(experiences.bankId, bankId),
                  gt(experiences.createdAt, watermark),
                ),
              )
              .orderBy(desc(experiences.createdAt), desc(experiences.id))
              .limit(50)),
            ...(await this.db
              .select({ content: experiences.content })
              .from(experiences)
              .where(
                and(
                  eq(experiences.bankId, bankId),
                  lt(experiences.createdAt, watermark),
                ),
              )
              .orderBy(desc(experiences.createdAt), desc(experiences.id))
              .limit(50)),
          ];
    const obsRows =
      watermark === undefined
        ? await this.db
            .select({ statement: observations.statement })
            .from(observations)
            .where(eq(observations.bankId, bankId))
            .orderBy(desc(observations.createdAt), desc(observations.id))
            .limit(30)
        : [
            ...(await this.db
              .select({ statement: observations.statement })
              .from(observations)
              .where(
                and(
                  eq(observations.bankId, bankId),
                  gt(observations.createdAt, watermark),
                ),
              )
              .orderBy(desc(observations.createdAt), desc(observations.id))
              .limit(30)),
            ...(await this.db
              .select({ statement: observations.statement })
              .from(observations)
              .where(
                and(
                  eq(observations.bankId, bankId),
                  lt(observations.createdAt, watermark),
                ),
              )
              .orderBy(desc(observations.createdAt), desc(observations.id))
              .limit(30)),
          ];
    const bankRows = await this.db
      .select({ name: banks.name, background: banks.background })
      .from(banks)
      .where(eq(banks.id, bankId));
    const bank = bankRows[0];
    const lines: string[] = [];
    if (bank) {
      lines.push(
        `[智能体自介（库档案，权威身份来源）] ${bank.name}：${bank.background}`,
      );
    }
    for (const fact of factRows) lines.push(`[事实] ${fact.content}`);
    for (const exp of expRows) lines.push(`[经验] ${exp.content}`);
    for (const obs of obsRows) lines.push(`[观察] ${obs.statement}`);
    return lines.join('\n').slice(0, MEMORY_TEXT_LIMIT);
  }
}
