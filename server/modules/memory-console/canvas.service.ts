import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { readIntEnv } from '@server/common/utils/env';
import { and, count, desc, eq, inArray } from 'drizzle-orm';
import {
  experiences,
  memoryCanvas,
  memoryCanvasRevisions,
  mentalModels,
  observations,
  skillCards,
  worldFacts,
} from '@server/database/schema';
import type {
  CanvasAction,
  CanvasHistoryResult,
  CanvasPatchResult,
  CanvasRevisionItem,
  CanvasRollbackResult,
  CanvasView,
} from '@shared/api.interface';
import {
  attachSourceRef,
  CanvasMarkdownError,
  extractCanvasRefs,
  insertIntoCanvas,
  replaceOnCanvas,
} from './canvas/canvas-markdown';

const DEFAULT_CANVAS_MAX_CHARS = 16000;
const HISTORY_LIMIT_MAX = 100;
const DEFAULT_HISTORY_LIMIT = 50;

const toStringArray = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item: unknown): item is string => typeof item === 'string')
    : [];

const normalizeRef = (raw: string): string => {
  const clean = raw.trim().replace(/^\[|\]$/g, '');
  const sep = clean.indexOf(':');
  if (sep <= 0) return clean;
  return `${clean.slice(0, sep).toLowerCase()}:${clean.slice(sep + 1).toLowerCase()}`;
};

/** 常驻小画布（SELF 画布）：每库一份，带硬字符预算、修订快照与引用校验 */
@Injectable()
export class CanvasService {
  private readonly logger = new Logger(CanvasService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
  ) {}

  maxChars(): number {
    return readIntEnv('CANVAS_MAX_CHARS', DEFAULT_CANVAS_MAX_CHARS);
  }

  async getView(bankId: string): Promise<CanvasView> {
    const rows = await this.db
      .select()
      .from(memoryCanvas)
      .where(eq(memoryCanvas.bankId, bankId))
      .limit(1);
    const maxChars = rows[0]?.maxChars ?? this.maxChars();
    if (!rows[0]) {
      return {
        bankId,
        content: '',
        revision: 0,
        usedChars: 0,
        maxChars,
        updatedAt: null,
      };
    }
    const row = rows[0];
    return {
      bankId,
      content: row.content,
      revision: row.revision,
      usedChars: row.content.length,
      maxChars,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async history(
    bankId: string,
    limit = DEFAULT_HISTORY_LIMIT,
  ): Promise<CanvasHistoryResult> {
    const cap = Math.min(Math.max(1, Math.floor(limit)), HISTORY_LIMIT_MAX);
    const [totalRow] = await this.db
      .select({ total: count() })
      .from(memoryCanvasRevisions)
      .where(eq(memoryCanvasRevisions.bankId, bankId));
    const rows = await this.db
      .select()
      .from(memoryCanvasRevisions)
      .where(eq(memoryCanvasRevisions.bankId, bankId))
      .orderBy(desc(memoryCanvasRevisions.revision))
      .limit(cap);
    return {
      items: rows.map((row) => this.toRevisionItem(row)),
      total: Number(totalRow?.total ?? 0),
      maxChars: this.maxChars(),
    };
  }

  async patch(
    bankId: string,
    input: {
      action: 'promote' | 'rewrite' | 'evict';
      heading?: string;
      oldText?: string;
      newText?: string;
      reason?: string;
      sourceRef?: string;
      leavePointer?: string;
      operationId?: string;
    },
  ): Promise<CanvasPatchResult> {
    const maxChars = this.maxChars();
    const action: CanvasAction = input.action;
    const oldText = (input.oldText ?? '').trim();
    const newText = (input.newText ?? '').trim();
    if (action === 'promote' && newText.length === 0) {
      throw new BadRequestException('promote 需要非空 newText');
    }
    if (action !== 'promote' && oldText.length === 0) {
      throw new BadRequestException(`${action} 需要 oldText`);
    }
    if (action === 'rewrite' && newText.length === 0) {
      throw new BadRequestException('rewrite 需要非空 newText');
    }

    const sourceRef = input.sourceRef?.trim() || null;
    const candidateRefs = [
      ...new Set([
        ...extractCanvasRefs(`${newText}\n${input.leavePointer ?? ''}`),
        ...(sourceRef !== null ? [normalizeRef(sourceRef)] : []),
      ]),
    ];
    const { verified, unverified } = await this.verifyRefs(bankId, candidateRefs);
    const operationId = input.operationId?.trim() || randomUUID();

    try {
      return await this.db.transaction(async (tx) => {
        const prior = await tx
          .select()
          .from(memoryCanvasRevisions)
          .where(
            and(
              eq(memoryCanvasRevisions.bankId, bankId),
              eq(memoryCanvasRevisions.operationId, operationId),
            ),
          )
          .limit(1);
        if (prior.length > 0) {
          const row = prior[0];
          const usedChars = row.content.length;
          return {
            action: isCanvasActionValue(row.action) ? row.action : action,
            revision: row.revision,
            usedChars,
            maxChars,
            remainingChars: Math.max(0, maxChars - usedChars),
            refs: toStringArray(row.refsJson),
            unverifiedRefs: toStringArray(row.unverifiedRefsJson),
            replayed: true,
          };
        }

        await tx
          .insert(memoryCanvas)
          .values({ bankId, content: '', revision: 0, maxChars })
          .onConflictDoNothing();
        const currentRows = await tx
          .select()
          .from(memoryCanvas)
          .where(eq(memoryCanvas.bankId, bankId))
          .limit(1)
          .for('update');
        const current = currentRows[0];
        if (!current) throw new BadRequestException('画布初始化失败');

        const nextRevision = current.revision + 1;
        let updatedContent: string;
        let previousText: string | null = null;
        let appliedNew: string | null = null;
        if (action === 'promote') {
          const baseLine = /^[-*#]\s/.test(newText) ? newText : `- ${newText}`;
          const line = attachSourceRef(baseLine, sourceRef ?? undefined, unverified);
          updatedContent = insertIntoCanvas(
            current.content,
            input.heading ?? '',
            line,
          );
          appliedNew = line;
        } else if (action === 'rewrite') {
          const replacement = attachSourceRef(
            newText,
            sourceRef ?? undefined,
            unverified,
          );
          updatedContent = replaceOnCanvas(current.content, oldText, replacement);
          previousText = oldText;
          appliedNew = replacement;
        } else {
          const pointer = input.leavePointer?.trim() ?? '';
          const replacement =
            pointer.length > 0
              ? `- ${pointer} [archived:canvas-r${nextRevision}]`
              : '';
          updatedContent = replaceOnCanvas(current.content, oldText, replacement);
          previousText = oldText;
          appliedNew = replacement.length > 0 ? replacement : null;
        }

        const usedChars = updatedContent.length;
        if (action !== 'evict' && usedChars > maxChars) {
          throw new BadRequestException(
            `画布将达到 ${usedChars} 字（上限 ${maxChars} 字），请先 evict 或精简表述`,
          );
        }

        await tx.insert(memoryCanvasRevisions).values({
          bankId,
          revision: nextRevision,
          action,
          section: input.heading?.trim() || null,
          previousText,
          newText: appliedNew,
          content: updatedContent,
          reason: input.reason?.trim() || null,
          sourceRef,
          refsJson: verified,
          unverifiedRefsJson: unverified,
          operationId,
        });
        await tx
          .update(memoryCanvas)
          .set({
            content: updatedContent,
            revision: nextRevision,
            updatedAt: new Date(),
          })
          .where(eq(memoryCanvas.id, current.id));

        this.logger.log(
          `常驻画布 ${action} bank=${bankId} r${current.revision}→r${nextRevision} ` +
            `${usedChars}/${maxChars} 字 未验证引用=${unverified.length}`,
        );
        return {
          action,
          revision: nextRevision,
          usedChars,
          maxChars,
          remainingChars: Math.max(0, maxChars - usedChars),
          refs: verified,
          unverifiedRefs: unverified,
          replayed: false,
        };
      });
    } catch (error) {
      if (error instanceof CanvasMarkdownError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  async rollback(
    bankId: string,
    revision: number,
    reason?: string,
  ): Promise<CanvasRollbackResult> {
    const maxChars = this.maxChars();
    return this.db.transaction(async (tx) => {
      await tx
        .insert(memoryCanvas)
        .values({ bankId, content: '', revision: 0, maxChars })
        .onConflictDoNothing();
      const currentRows = await tx
        .select()
        .from(memoryCanvas)
        .where(eq(memoryCanvas.bankId, bankId))
        .limit(1)
        .for('update');
      const current = currentRows[0];
      if (!current) throw new BadRequestException('画布尚未创建');
      const targetRows = await tx
        .select()
        .from(memoryCanvasRevisions)
        .where(
          and(
            eq(memoryCanvasRevisions.bankId, bankId),
            eq(memoryCanvasRevisions.revision, revision),
          ),
        )
        .limit(1);
      const target = targetRows[0];
      if (!target) throw new NotFoundException(`画布版本 r${revision} 不存在`);
      if (current.content === target.content) {
        throw new BadRequestException('当前画布内容与该版本一致，无需回滚');
      }
      const nextRevision = current.revision + 1;
      await tx.insert(memoryCanvasRevisions).values({
        bankId,
        revision: nextRevision,
        action: 'rollback',
        section: null,
        previousText: null,
        newText: `回滚到 r${revision}`,
        content: target.content,
        reason: reason?.trim() || `回滚到 r${revision}`,
        sourceRef: null,
        refsJson: [],
        unverifiedRefsJson: [],
        operationId: null,
      });
      await tx
        .update(memoryCanvas)
        .set({
          content: target.content,
          revision: nextRevision,
          updatedAt: new Date(),
        })
        .where(eq(memoryCanvas.id, current.id));
      this.logger.log(
        `常驻画布回滚 bank=${bankId} r${current.revision}→r${nextRevision}（还原 r${revision}）`,
      );
      return {
        revision: nextRevision,
        rolledBackTo: revision,
        usedChars: target.content.length,
        maxChars,
      };
    });
  }

  private toRevisionItem(
    row: typeof memoryCanvasRevisions.$inferSelect,
  ): CanvasRevisionItem {
    return {
      id: row.id,
      revision: row.revision,
      action: isCanvasActionValue(row.action) ? row.action : 'promote',
      section: row.section,
      previousText: row.previousText,
      newText: row.newText,
      reason: row.reason,
      sourceRef: row.sourceRef,
      refs: toStringArray(row.refsJson),
      unverifiedRefs: toStringArray(row.unverifiedRefsJson),
      operationId: row.operationId,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async verifyRefs(
    bankId: string,
    refs: string[],
  ): Promise<{ verified: string[]; unverified: string[] }> {
    if (refs.length === 0) return { verified: [], unverified: [] };
    const memIds = refs
      .filter((ref) => ref.startsWith('mem:'))
      .map((ref) => ref.slice(4));
    const skillIds = refs
      .filter((ref) => ref.startsWith('skill:'))
      .map((ref) => ref.slice(6));
    const found = new Set<string>();
    if (memIds.length > 0) {
      const [wf, ex, ob, mm] = await Promise.all([
        this.db
          .select({ id: worldFacts.id })
          .from(worldFacts)
          .where(and(eq(worldFacts.bankId, bankId), inArray(worldFacts.id, memIds))),
        this.db
          .select({ id: experiences.id })
          .from(experiences)
          .where(and(eq(experiences.bankId, bankId), inArray(experiences.id, memIds))),
        this.db
          .select({ id: observations.id })
          .from(observations)
          .where(and(eq(observations.bankId, bankId), inArray(observations.id, memIds))),
        this.db
          .select({ id: mentalModels.id })
          .from(mentalModels)
          .where(and(eq(mentalModels.bankId, bankId), inArray(mentalModels.id, memIds))),
      ]);
      for (const row of [...wf, ...ex, ...ob, ...mm]) {
        found.add(`mem:${row.id.toLowerCase()}`);
      }
    }
    if (skillIds.length > 0) {
      const rows = await this.db
        .select({ id: skillCards.id })
        .from(skillCards)
        .where(and(eq(skillCards.bankId, bankId), inArray(skillCards.id, skillIds)));
      for (const row of rows) found.add(`skill:${row.id.toLowerCase()}`);
    }
    return {
      verified: refs.filter((ref) => found.has(ref)),
      unverified: refs.filter((ref) => !found.has(ref)),
    };
  }
}

function isCanvasActionValue(value: string): value is CanvasAction {
  return (
    value === 'promote' ||
    value === 'rewrite' ||
    value === 'evict' ||
    value === 'rollback'
  );
}

