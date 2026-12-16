/**
 * v1.46.0 提取预览（官方 POST memories/dry-run-extract 的对应实现）：
 * 复用 retain 主链路的分块 + 二分提取原语，只提取不落库——
 * 不写网络表/审计/content_refs，不动幂等键，不触发观察整合与建边。
 * 供调提取提示词、库三特质时做 A/B 对照，避免「真写入再撤」。
 */
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { eq } from 'drizzle-orm';
import { banks } from '@server/database/schema';
import type {
  ExtractPreviewFact,
  ExtractPreviewResult,
} from '@shared/api.interface';
import { AiService, type ExtractedFact } from '../memory/ai.service';
import {
  BankDispositionService,
  type BankDisposition,
} from '../memory/bank-disposition';
import { chunkText } from '../memory/chunk-text';
import {
  extractInChunks,
  type FoldedExtraction,
} from '../memory/retain/degraded-path';

const CHUNK_THRESHOLD = 3000;
const CHUNK_MAX_CHARS = 2500;

@Injectable()
export class ExtractPreviewService {
  private readonly logger = new Logger(ExtractPreviewService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
    private readonly aiService: AiService,
    private readonly dispositionService: BankDispositionService,
  ) {}

  async preview(
    bankId: string,
    content: string,
  ): Promise<ExtractPreviewResult> {
    const bankRows = await this.db
      .select({ id: banks.id })
      .from(banks)
      .where(eq(banks.id, bankId));
    if (bankRows.length === 0) {
      throw new BadRequestException(`记忆库不存在: ${bankId}`);
    }
    const startedAt = Date.now();
    const disposition: BankDisposition =
      await this.dispositionService.resolve(bankId);
    const chunks: string[] =
      content.length > CHUNK_THRESHOLD
        ? chunkText(content, CHUNK_MAX_CHARS)
        : [content];
    const folded: FoldedExtraction = await extractInChunks(
      { aiService: this.aiService, logger: this.logger },
      chunks,
      disposition,
    );
    if (folded.merged === null) {
      throw new BadRequestException(
        '提取全部失败（预览不落库，无可展示结果）：' +
          (folded.lastError instanceof Error
            ? folded.lastError.message
            : String(folded.lastError ?? '插件无输出')),
      );
    }
    const facts: ExtractPreviewFact[] = folded.merged.facts.map(
      (fact: ExtractedFact): ExtractPreviewFact => ({
        content: fact.content,
        occurredAt: fact.occurredAt.length > 0 ? fact.occurredAt : null,
        occurredEnd: fact.occurredEnd.length > 0 ? fact.occurredEnd : null,
        datePrecision: fact.datePrecision ?? null,
        entities: fact.entities,
        causedBy: fact.causedBy,
        speaker: fact.speaker.length > 0 ? fact.speaker : null,
      }),
    );
    return {
      bankId,
      chunks: chunks.length,
      degradedChunks: folded.degradedChunkTexts.length,
      facts,
      experiences: folded.merged.experiences,
      entities: folded.merged.entities,
      relations: folded.merged.relations,
      occurredAt: folded.merged.occurredAt,
      durationMs: Date.now() - startedAt,
    };
  }
}
