import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Inject,
  Logger,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { and, count, desc, eq, inArray, lt, ne } from 'drizzle-orm';
import { documents } from '@server/database/schema';
import { isPgUniqueViolation } from '@server/common/utils/pg-errors';
import type { DocumentJob, PageResult } from '@shared/api.interface';
import { RetainService } from '../memory/retain.service';
import { CreateDocumentDto } from './dto/document.dto';
import { toIso, toJobStatus } from './serialize.util';

const CHUNK_SIZE = 800;
const CHUNK_LOOKBACK = 200;
/** 卡死回收时限：超过该时间未推进的 pending/processing 任务置 failed 以允许重导 */
const STALE_JOB_MINUTES = 10;

@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
    private readonly retainService: RetainService,
  ) {}

  async create(dto: CreateDocumentDto): Promise<DocumentJob> {
    await this.reclaimStaleJobs(dto.bankId);
    const contentHash: string = createHash('sha256')
      .update(dto.content)
      .digest('hex');
    const duplicate = await this.db
      .select({ id: documents.id })
      .from(documents)
      .where(
        and(
          eq(documents.bankId, dto.bankId),
          eq(documents.contentHash, contentHash),
          ne(documents.status, 'failed'),
        ),
      );
    if (duplicate.length > 0) {
      throw new ConflictException('该文档内容已导入过，请勿重复导入');
    }
    await this.db
      .delete(documents)
      .where(
        and(
          eq(documents.bankId, dto.bankId),
          eq(documents.contentHash, contentHash),
          eq(documents.status, 'failed'),
        ),
      );
    const rows = await this.db
      .insert(documents)
      .values({
        bankId: dto.bankId,
        name: dto.name,
        status: 'pending',
        contentHash,
      })
      .returning()
      .catch((error: unknown): never => {
        // 并发提交同一内容：部分唯一索引 uq_documents_bank_hash_active 兑底，
        // 撞 23505 按重复导入 409 返回；check-then-insert 只作快路径
        if (isPgUniqueViolation(error)) {
          throw new ConflictException('该文档内容已导入过，请勿重复导入');
        }
        throw error;
      });
    const row = rows[0];
    if (!row) throw new BadRequestException('文档任务创建失败');
    const job = this.toJob(row);
    void this.processJob(job.id, dto.content);
    return job;
  }

  async list(
    bankId: string,
    page: number,
    pageSize: number,
  ): Promise<PageResult<DocumentJob>> {
    await this.reclaimStaleJobs(bankId);
    const where = eq(documents.bankId, bankId);
    const countRows = await this.db
      .select({ count: count() })
      .from(documents)
      .where(where);
    const total = countRows[0]?.count ?? 0;
    const rows = await this.db
      .select()
      .from(documents)
      .where(where)
      .orderBy(desc(documents.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    const items: DocumentJob[] = rows.map((row) => this.toJob(row));
    return { items, total, page, pageSize };
  }

  async processJob(jobId: string, content: string): Promise<void> {
    try {
      const started = await this.db
        .update(documents)
        .set({ status: 'processing' })
        .where(eq(documents.id, jobId))
        .returning({
          bankId: documents.bankId,
          name: documents.name,
        });
      const jobInfo = started[0];
      if (!jobInfo) return;
      const chunks = this.splitChunks(content);
      await this.db
        .update(documents)
        .set({ chunkCount: chunks.length })
        .where(eq(documents.id, jobId));
      let retained = 0;
      for (const chunk of chunks) {
        await this.retainService.retain({
          bankId: jobInfo.bankId,
          content: chunk,
          source: jobInfo.name,
        });
        retained += 1;
        await this.db
          .update(documents)
          .set({ retainedCount: retained })
          .where(eq(documents.id, jobId));
      }
      await this.db
        .update(documents)
        .set({ status: 'completed' })
        .where(eq(documents.id, jobId));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `文档处理失败：${message}`,
        error instanceof Error ? error.stack : undefined,
        DocumentsService.name,
      );
      try {
        await this.db
          .update(documents)
          .set({ status: 'failed', error: message })
          .where(eq(documents.id, jobId));
      } catch (updateError) {
        const updateMessage =
          updateError instanceof Error
            ? updateError.message
            : String(updateError);
        this.logger.error(
          `文档失败状态写入异常：${updateMessage}`,
          updateError instanceof Error ? updateError.stack : undefined,
          DocumentsService.name,
        );
      }
    }
  }

  /** 惰性回收：fire-and-forget 失败（进程重启等）后卡在 pending/processing 的任务置 failed */
  private async reclaimStaleJobs(bankId: string): Promise<void> {
    const cutoff: Date = new Date(Date.now() - STALE_JOB_MINUTES * 60 * 1000);
    const reclaimed = await this.db
      .update(documents)
      .set({
        status: 'failed',
        error: `处理超时（${STALE_JOB_MINUTES} 分钟未推进）已回收，可重新导入`,
      })
      .where(
        and(
          eq(documents.bankId, bankId),
          inArray(documents.status, ['pending', 'processing']),
          lt(documents.updatedAt, cutoff),
        ),
      )
      .returning({ id: documents.id });
    if (reclaimed.length > 0) {
      this.logger.warn(
        `文档任务卡死回收 ${reclaimed.length} 条（库 ${bankId}）`,
      );
    }
  }

  private splitChunks(content: string): string[] {
    const chunks: string[] = [];
    let rest = content;
    while (rest.length > 0) {
      if (rest.length <= CHUNK_SIZE) {
        chunks.push(rest);
        break;
      }
      let cut = -1;
      const lookbackStart = Math.max(CHUNK_SIZE - CHUNK_LOOKBACK, 1);
      for (let i = CHUNK_SIZE; i >= lookbackStart; i -= 1) {
        const ch = rest.charAt(i - 1);
        if (ch === '\n' || ch === '。') {
          cut = i;
          break;
        }
      }
      if (cut < 0) cut = CHUNK_SIZE;
      chunks.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    return chunks;
  }

  private toJob(row: typeof documents.$inferSelect): DocumentJob {
    return {
      id: row.id,
      bankId: row.bankId,
      name: row.name,
      status: toJobStatus(row.status),
      chunkCount: row.chunkCount,
      retainedCount: row.retainedCount,
      error: row.error,
      createdAt: toIso(row.createdAt),
    };
  }
}
