import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { readIntEnv } from '@server/common/utils/env';
import { and, count, desc, eq } from 'drizzle-orm';
import {
  windowLedgerRevisions,
  windowLedgers,
} from '@server/database/schema';
import type {
  LedgerHistoryResult,
  LedgerListResult,
  LedgerMode,
  LedgerPatchMode,
  LedgerPatchResult,
  LedgerRevisionItem,
  LedgerRollbackResult,
  LedgerView,
} from '@shared/api.interface';
import {
  appendLedgerText,
  CanvasMarkdownError,
  replaceLedgerSnippet,
  setMarkdownSection,
} from './canvas/canvas-markdown';

const DEFAULT_LEDGER_MAX_CHARS = 8000;
const HISTORY_LIMIT_MAX = 100;
const DEFAULT_HISTORY_LIMIT = 50;
const WINDOW_KEY_MAX = 100;

/** 窗口小账本：按 windowKey 保存进度/结论/避坑点，带硬预算、版本 CAS 与命令幂等 */
@Injectable()
export class WindowLedgerService {
  private readonly logger = new Logger(WindowLedgerService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
  ) {}

  maxChars(): number {
    return readIntEnv('LEDGER_MAX_CHARS', DEFAULT_LEDGER_MAX_CHARS);
  }

  private normalizeWindowKey(raw?: string): string {
    const key = (raw ?? '').trim();
    if (key.length === 0) return 'default';
    if (key.length > WINDOW_KEY_MAX) {
      throw new BadRequestException(`windowKey 最长 ${WINDOW_KEY_MAX} 字符`);
    }
    return key;
  }

  async list(bankId: string): Promise<LedgerListResult> {
    const rows = await this.db
      .select()
      .from(windowLedgers)
      .where(eq(windowLedgers.bankId, bankId))
      .orderBy(desc(windowLedgers.updatedAt))
      .limit(100);
    return {
      items: rows.map((row) => ({
        windowKey: row.windowKey,
        revision: row.revision,
        usedChars: row.content.length,
        maxChars: row.maxChars,
        updatedAt: row.updatedAt.toISOString(),
      })),
    };
  }

  async getView(bankId: string, windowKeyRaw?: string): Promise<LedgerView> {
    const windowKey = this.normalizeWindowKey(windowKeyRaw);
    const maxChars = this.maxChars();
    const rows = await this.db
      .select()
      .from(windowLedgers)
      .where(
        and(
          eq(windowLedgers.bankId, bankId),
          eq(windowLedgers.windowKey, windowKey),
        ),
      )
      .limit(1);
    const row = rows[0];
    if (!row) {
      return {
        bankId,
        windowKey,
        content: '',
        revision: 0,
        usedChars: 0,
        maxChars,
        updatedAt: null,
      };
    }
    return {
      bankId,
      windowKey,
      content: row.content,
      revision: row.revision,
      usedChars: row.content.length,
      maxChars: row.maxChars,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async history(
    bankId: string,
    windowKeyRaw?: string,
    limit = DEFAULT_HISTORY_LIMIT,
  ): Promise<LedgerHistoryResult> {
    const windowKey = this.normalizeWindowKey(windowKeyRaw);
    const cap = Math.min(Math.max(1, Math.floor(limit)), HISTORY_LIMIT_MAX);
    const [totalRow] = await this.db
      .select({ total: count() })
      .from(windowLedgerRevisions)
      .where(
        and(
          eq(windowLedgerRevisions.bankId, bankId),
          eq(windowLedgerRevisions.windowKey, windowKey),
        ),
      );
    const rows = await this.db
      .select()
      .from(windowLedgerRevisions)
      .where(
        and(
          eq(windowLedgerRevisions.bankId, bankId),
          eq(windowLedgerRevisions.windowKey, windowKey),
        ),
      )
      .orderBy(desc(windowLedgerRevisions.revision))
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
      windowKey?: string;
      mode: LedgerPatchMode;
      section?: string;
      oldText?: string;
      newText: string;
      summary?: string;
      reason?: string;
      expectedVersion?: number;
      commandId?: string;
    },
  ): Promise<LedgerPatchResult> {
    const windowKey = this.normalizeWindowKey(input.windowKey);
    const maxChars = this.maxChars();
    const mode = input.mode;
    const section = (input.section ?? '').trim();
    const oldText = (input.oldText ?? '').trim();
    const newText = input.newText ?? '';
    const commandId = input.commandId?.trim() || null;
    if (mode === 'set' && section.length === 0) {
      throw new BadRequestException('mode=set 需要 section');
    }
    if (mode === 'append' && newText.trim().length === 0) {
      throw new BadRequestException('append 需要非空 newText');
    }

    return this.db.transaction(async (tx) => {
      await tx
        .insert(windowLedgers)
        .values({ bankId, windowKey, content: '', revision: 0, maxChars })
        .onConflictDoNothing();
      const rows = await tx
        .select()
        .from(windowLedgers)
        .where(
          and(
            eq(windowLedgers.bankId, bankId),
            eq(windowLedgers.windowKey, windowKey),
          ),
        )
        .limit(1)
        .for('update');
      const current = rows[0];
      if (!current) throw new BadRequestException('小账本初始化失败');

      if (commandId !== null) {
        const prior = await tx
          .select()
          .from(windowLedgerRevisions)
          .where(
            and(
              eq(windowLedgerRevisions.bankId, bankId),
              eq(windowLedgerRevisions.windowKey, windowKey),
              eq(windowLedgerRevisions.commandId, commandId),
            ),
          )
          .limit(1);
        if (prior.length > 0) {
          const row = prior[0];
          const usedChars = row.content.length;
          return {
            bankId,
            windowKey,
            mode: isLedgerPatchModeValue(row.mode) ? row.mode : mode,
            revision: row.revision,
            previousRevision: Math.max(0, row.revision - 1),
            content: row.content,
            usedChars,
            maxChars,
            remainingChars: Math.max(0, maxChars - usedChars),
            changed: true,
            replayed: true,
          };
        }
      }

      if (
        input.expectedVersion !== undefined &&
        input.expectedVersion !== current.revision
      ) {
        throw new ConflictException(
          `小账本版本已变化（当前 r${current.revision}，期望 r${input.expectedVersion}），请刷新后重试`,
        );
      }

      const base = current.content;
      let updated: string;
      try {
        if (mode === 'set') {
          updated = setMarkdownSection(base, section, newText);
        } else if (mode === 'append') {
          updated = appendLedgerText(base, newText);
        } else if (oldText.length === 0 || oldText === '*') {
          const trimmed = newText.replace(/\r\n/g, '\n').trim();
          updated = trimmed.length > 0 ? `${trimmed}\n` : '';
        } else {
          updated = replaceLedgerSnippet(base, oldText, newText);
        }
      } catch (error) {
        if (error instanceof CanvasMarkdownError) {
          throw new BadRequestException(error.message);
        }
        throw error;
      }

      const usedChars = updated.length;
      if (usedChars > maxChars) {
        throw new BadRequestException(
          `小账本将达到 ${usedChars} 字（上限 ${maxChars} 字）；请精简，或把细节收进记忆/画布`,
        );
      }
      if (updated === base) {
        return {
          bankId,
          windowKey,
          mode,
          revision: current.revision,
          previousRevision: current.revision,
          content: base,
          usedChars,
          maxChars,
          remainingChars: Math.max(0, maxChars - usedChars),
          changed: false,
          replayed: false,
        };
      }

      const nextRevision = current.revision + 1;
      await tx.insert(windowLedgerRevisions).values({
        bankId,
        windowKey,
        revision: nextRevision,
        mode,
        section: section.length > 0 ? section : null,
        summary: input.summary?.trim() || null,
        reason: input.reason?.trim() || null,
        previousContent: base,
        content: updated,
        commandId,
      });
      await tx
        .update(windowLedgers)
        .set({ content: updated, revision: nextRevision, updatedAt: new Date() })
        .where(eq(windowLedgers.id, current.id));
      this.logger.log(
        `窗口小账本 ${mode} bank=${bankId} window=${windowKey} r${current.revision}→r${nextRevision} ${usedChars}/${maxChars} 字`,
      );
      return {
        bankId,
        windowKey,
        mode,
        revision: nextRevision,
        previousRevision: current.revision,
        content: updated,
        usedChars,
        maxChars,
        remainingChars: Math.max(0, maxChars - usedChars),
        changed: true,
        replayed: false,
      };
    });
  }

  async rollback(
    bankId: string,
    windowKeyRaw: string | undefined,
    revision: number,
    reason?: string,
  ): Promise<LedgerRollbackResult> {
    const windowKey = this.normalizeWindowKey(windowKeyRaw);
    const maxChars = this.maxChars();
    return this.db.transaction(async (tx) => {
      await tx
        .insert(windowLedgers)
        .values({ bankId, windowKey, content: '', revision: 0, maxChars })
        .onConflictDoNothing();
      const rows = await tx
        .select()
        .from(windowLedgers)
        .where(
          and(
            eq(windowLedgers.bankId, bankId),
            eq(windowLedgers.windowKey, windowKey),
          ),
        )
        .limit(1)
        .for('update');
      const current = rows[0];
      if (!current) throw new BadRequestException('小账本尚未创建');
      const targetRows = await tx
        .select()
        .from(windowLedgerRevisions)
        .where(
          and(
            eq(windowLedgerRevisions.bankId, bankId),
            eq(windowLedgerRevisions.windowKey, windowKey),
            eq(windowLedgerRevisions.revision, revision),
          ),
        )
        .limit(1);
      const target = targetRows[0];
      if (!target) {
        throw new NotFoundException(`小账本版本 r${revision} 不存在`);
      }
      if (current.content === target.content) {
        throw new BadRequestException('当前小账本内容与该版本一致，无需回滚');
      }
      const nextRevision = current.revision + 1;
      await tx.insert(windowLedgerRevisions).values({
        bankId,
        windowKey,
        revision: nextRevision,
        mode: 'rollback',
        section: null,
        summary: null,
        reason: reason?.trim() || `回滚到 r${revision}`,
        previousContent: current.content,
        content: target.content,
        commandId: null,
      });
      await tx
        .update(windowLedgers)
        .set({
          content: target.content,
          revision: nextRevision,
          updatedAt: new Date(),
        })
        .where(eq(windowLedgers.id, current.id));
      this.logger.log(
        `窗口小账本回滚 bank=${bankId} window=${windowKey} r${current.revision}→r${nextRevision}（还原 r${revision}）`,
      );
      return {
        bankId,
        windowKey,
        revision: nextRevision,
        rolledBackTo: revision,
        content: target.content,
        usedChars: target.content.length,
        maxChars,
      };
    });
  }

  private toRevisionItem(
    row: typeof windowLedgerRevisions.$inferSelect,
  ): LedgerRevisionItem {
    return {
      id: row.id,
      revision: row.revision,
      mode: isLedgerModeValue(row.mode) ? row.mode : 'set',
      section: row.section,
      summary: row.summary,
      reason: row.reason,
      commandId: row.commandId,
      createdAt: row.createdAt.toISOString(),
    };
  }
}

function isLedgerModeValue(value: string): value is LedgerMode {
  return (
    value === 'set' ||
    value === 'append' ||
    value === 'replace' ||
    value === 'rollback'
  );
}

function isLedgerPatchModeValue(value: string): value is LedgerPatchMode {
  return value === 'set' || value === 'append' || value === 'replace';
}
