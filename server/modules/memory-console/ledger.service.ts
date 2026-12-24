import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { count, desc, eq } from 'drizzle-orm';
import { beliefEvents, contentRefs } from '@server/database/schema';
import type {
  BeliefEventItem,
  BeliefEventType,
  ContentRefFulltext,
  ContentRefView,
  PageResult,
} from '@shared/api.interface';
import { loadContentRefFulltext } from '../memory/content-ref.shared';
import {
  gcContentRefs,
  type ContentRefGcResult,
} from '../memory/content-ref.shared';
import { toIso } from './serialize.util';

const toBeliefEventType = (value: string): BeliefEventType =>
  value === 'supersede' ? 'supersede' : 'invalidate';

/** M2 信念账本 + M5 content_refs 读视图 */
@Injectable()
export class LedgerService {
  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
  ) {}

  async listBeliefEvents(
    bankId: string,
    page: number,
    pageSize: number,
  ): Promise<PageResult<BeliefEventItem>> {
    const where = eq(beliefEvents.bankId, bankId);
    const countRows = await this.db
      .select({ count: count() })
      .from(beliefEvents)
      .where(where);
    const total = countRows[0]?.count ?? 0;
    const rows = await this.db
      .select()
      .from(beliefEvents)
      .where(where)
      .orderBy(desc(beliefEvents.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    const items: BeliefEventItem[] = rows.map((row) => ({
      id: row.id,
      bankId: row.bankId,
      subject: row.subject,
      eventType: toBeliefEventType(row.eventType),
      oldId: row.oldId,
      oldHash: row.oldHash,
      newId: row.newId,
      newHash: row.newHash,
      preimage: row.preimage,
      detail: row.detail,
      createdAt: toIso(row.createdAt),
    }));
    return { items, total, page, pageSize };
  }

  async listContentRefs(
    bankId: string,
    page: number,
    pageSize: number,
  ): Promise<PageResult<ContentRefView>> {
    const where = eq(contentRefs.bankId, bankId);
    const countRows = await this.db
      .select({ count: count() })
      .from(contentRefs)
      .where(where);
    const total = countRows[0]?.count ?? 0;
    const rows = await this.db
      .select({
        id: contentRefs.id,
        bankId: contentRefs.bankId,
        refType: contentRefs.refType,
        source: contentRefs.source,
        charCount: contentRefs.charCount,
        tokenEstimate: contentRefs.tokenEstimate,
        createdAt: contentRefs.createdAt,
      })
      .from(contentRefs)
      .where(where)
      .orderBy(desc(contentRefs.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    const items: ContentRefView[] = rows.map((row) => ({
      id: row.id,
      bankId: row.bankId,
      refType: row.refType,
      source: row.source,
      charCount: row.charCount,
      tokenEstimate: row.tokenEstimate,
      createdAt: toIso(row.createdAt),
    }));
    return { items, total, page, pageSize };
  }

  async getContentRefFulltext(
    id: string,
    bankId: string,
  ): Promise<ContentRefFulltext> {
    const ref = await loadContentRefFulltext(this.db, bankId, id);
    if (!ref) throw new NotFoundException('内容引用不存在');
    return ref;
  }

  /** M5 外挂原文回收（手动补跑）：周任务用同一个原语，这里只做入口 */
  async runContentRefsGc(): Promise<ContentRefGcResult> {
    return gcContentRefs(this.db);
  }
}
