import {
  BadRequestException,
  Injectable,
  Inject,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { and, count, desc, eq, ilike, lt, or, type SQL } from 'drizzle-orm';
import { containsPattern } from '@server/common/utils/like-pattern';
import { mentalModels } from '@server/database/schema';
import type {
  MentalModel,
  MentalModelDryRunResult,
  MentalModelHistoryEntry,
  PageResult,
} from '@shared/api.interface';
import { AiService } from '../memory/ai.service';
import { MentalModelRefreshService } from '../memory/mental-model-refresh.service';
import { appendModelHistory } from '../memory/mental-model-history';
import { sanitizeUtf8 } from '../memory/text-sanitize';
import { toIso, toIsoOrNull } from './serialize.util';
import type { PageCursor } from './page-cursor';

@Injectable()
export class MentalModelsService {
  private readonly logger = new Logger(MentalModelsService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
    private readonly aiService: AiService,
    private readonly refreshService: MentalModelRefreshService,
  ) {}

  async list(
    bankId: string,
    page: number,
    pageSize: number,
    keyword?: string,
    cursor?: PageCursor,
  ): Promise<PageResult<MentalModel>> {
    const conditions: (SQL | undefined)[] = [eq(mentalModels.bankId, bankId)];
    if (keyword) {
      conditions.push(ilike(mentalModels.question, containsPattern(keyword)));
    }
    if (cursor) {
      const at = new Date(cursor.createdAt);
      conditions.push(
        or(
          lt(mentalModels.createdAt, at),
          and(eq(mentalModels.createdAt, at), lt(mentalModels.id, cursor.id)),
        ),
      );
    }
    const where = and(...conditions);
    const total = cursor
      ? 0
      : ((await this.db
          .select({ count: count() })
          .from(mentalModels)
          .where(where))[0]?.count ?? 0);
    const rows = await this.db
      .select()
      .from(mentalModels)
      .where(where)
      .orderBy(desc(mentalModels.createdAt), desc(mentalModels.id))
      .limit(pageSize)
      .offset(cursor ? 0 : (page - 1) * pageSize);
    const items: MentalModel[] = rows.map((row) => this.toModel(row));
    return { items, total, page, pageSize };
  }

  async create(bankId: string, question: string): Promise<MentalModel> {
    const rows = await this.db
      .insert(mentalModels)
      .values({ bankId, question, answer: '' })
      .returning();
    const row = rows[0];
    if (!row) throw new BadRequestException('心智模型创建失败');
    return this.toModel(row);
  }

  async remove(id: string): Promise<void> {
    const deleted = await this.db
      .delete(mentalModels)
      .where(eq(mentalModels.id, id))
      .returning({ id: mentalModels.id });
    if (deleted.length === 0) throw new NotFoundException('心智模型不存在');
  }

  /** 增量水位刷新：核心实现已下沉 memory/mental-model-refresh.service.ts */
  async refreshAllIncremental(
    bankId: string,
    minNewMemories: number = 1,
  ): Promise<{ refreshed: number; skipped: number }> {
    return this.refreshService.refreshAllIncremental(bankId, minNewMemories);
  }

  async refresh(id: string): Promise<MentalModel> {
    const model = await this.loadModel(id);
    const memoryText = await this.refreshService.buildMemoryText(model.bankId);
    let answer = '';
    try {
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
        answer = sanitizeUtf8(output.answer);
      } else {
        throw new Error('插件返回缺少 answer 字段');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `心智模型刷新失败：${message}`,
        error instanceof Error ? error.stack : undefined,
        MentalModelsService.name,
      );
      throw new BadRequestException(`心智模型刷新失败：${message}`);
    }
    const refreshedAt = new Date();
    const rows = await this.db
      .update(mentalModels)
      .set({
        answer,
        refreshedAt,
        history: appendModelHistory(model.history, {
          answer: model.answer,
          refreshedAt: toIsoOrNull(model.refreshedAt),
          capturedAt: refreshedAt.toISOString(),
        }),
      })
      .where(eq(mentalModels.id, id))
      .returning();
    const row = rows[0];
    if (!row) throw new NotFoundException('心智模型不存在');
    return this.toModel(row);
  }

  /**
   * v1.46.0 dry-run（对齐官方 mental_model_refresh dry-run）：
   * 跑与 refresh 同一管线（全量记忆文本 + 同一插件），只跳过写库：
   * answer/history/refreshedAt 均不写，可重复预览。
   */
  async refreshDryRun(id: string): Promise<MentalModelDryRunResult> {
    const model = await this.loadModel(id);
    const [memoryText, newMemoryCount] = await Promise.all([
      this.refreshService.buildMemoryText(model.bankId),
      this.refreshService.countMemoriesSince(
        model.bankId,
        model.refreshedAt ?? model.createdAt,
      ),
    ]);
    let candidateAnswer = '';
    try {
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
        candidateAnswer = sanitizeUtf8(output.answer);
      } else {
        throw new Error('插件返回缺少 answer 字段');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `心智模型 dry-run 失败：${message}`,
        error instanceof Error ? error.stack : undefined,
        MentalModelsService.name,
      );
      throw new BadRequestException(`心智模型预览失败：${message}`);
    }
    return {
      modelId: model.id,
      bankId: model.bankId,
      question: model.question,
      currentAnswer: model.answer,
      candidateAnswer,
      newMemoryCount,
      changed: candidateAnswer !== model.answer,
    };
  }

  private async loadModel(
    id: string,
  ): Promise<typeof mentalModels.$inferSelect> {
    const found = await this.db
      .select()
      .from(mentalModels)
      .where(eq(mentalModels.id, id));
    const model = found[0];
    if (!model) throw new NotFoundException('心智模型不存在');
    return model;
  }

  private toModel(row: typeof mentalModels.$inferSelect): MentalModel {
    return {
      id: row.id,
      bankId: row.bankId,
      question: row.question,
      answer: row.answer,
      refreshedAt: toIsoOrNull(row.refreshedAt),
      history: Array.isArray(row.history)
        ? (row.history as MentalModelHistoryEntry[]).filter(
            (entry: MentalModelHistoryEntry) =>
              typeof entry === 'object' &&
              entry !== null &&
              typeof entry.answer === 'string' &&
              typeof entry.capturedAt === 'string',
          )
        : [],
      speaker: null,
      context: row.context ?? null,
      tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
      createdAt: toIso(row.createdAt),
    };
  }
}
