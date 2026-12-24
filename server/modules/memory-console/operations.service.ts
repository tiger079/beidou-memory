/**
 * 任务中心统一读写：把写入审计 / 巩固运行 / 建边运行 / 文档导入四类行
 * 映射成同构的 OperationTask，并让 cancel / retry 落到真实状态变更。
 *
 * 列事实（读 schema 确认，无状态列的表据此推断，不臆造列）：
 * - retain_audit.status：processing 排队 / extracting 运行 / ok·degraded 完成 / failed 失败
 * - consolidation_runs：无 status 列，且运行记录只在收口时落库（无在途行），
 *   因此巩固任务恒为终态，只能「重跑」，不能取消
 * - link_build_runs.status：running / ok / failed（孤儿由启动清理置 failed）
 * - documents.status：pending / processing / completed / failed
 *
 * 取消/失败一律落 DB 真实状态；详情里追加 [cancelled] 标记，列表据此回显「已取消」，
 * 保证按钮可用性与落库结果一致。
 */
import {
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
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  banks,
  consolidationRuns,
  documents,
  linkBuildRuns,
  retainAudit,
} from '@server/database/schema';
import {
  isLinkBuildMode,
  LINK_BUILD_MODE_LABELS,
  OPERATION_KINDS,
  type OperationActionReq,
  type OperationActionResult,
  type OperationKind,
  type OperationStatus,
  type OperationTask,
  type OperationTaskList,
  type OperationTaskQuery,
} from '@shared/api.interface';
import { isLinkFamily, LINK_FAMILY_LABELS } from '@shared/relation-taxonomy';
import { ConsolidationService } from '../memory/consolidation.service';
import { parseAsyncEnvelope } from '../memory/retain/acceptance';
import { RetainService } from '../memory/retain.service';
import { LinkBuilderService } from './link-builder.service';
import { toIso, toIsoOrNull } from './serialize.util';

/** 四类各取最近 200 条后合并排序，保证每个请求 SQL 条数与行数无关 */
const SCAN_LIMIT = 200;
const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;
const CANCEL_MARK = '[cancelled]';
const RETAIN_CANCEL_NOTE =
  '\n[cancelled] 控制台取消（在途 LLM 调用无法中断，完成后不再写入审计状态）';
const LINK_CANCEL_NOTE =
  '\n[cancelled] 控制台取消（进程内构建无法中断，后续阶段仍可能落库）';
const DOCUMENT_CANCELLED_ERROR = '已取消';

const TERMINAL_STATUSES: OperationStatus[] = [
  'completed',
  'failed',
  'cancelled',
];

const clip = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text;

const cancelledByDetail = (
  detail: string | null,
  mark: string,
): boolean => detail !== null && detail.includes(mark);

@Injectable()
export class OperationsService {
  private readonly logger = new Logger(OperationsService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE)
    private readonly db: PostgresJsDatabase,
    private readonly retainService: RetainService,
    private readonly consolidationService: ConsolidationService,
    private readonly linkBuilder: LinkBuilderService,
  ) {}

  async list(query: OperationTaskQuery): Promise<OperationTaskList> {
    const bankId: string | undefined =
      query.bankId === undefined || query.bankId === ''
        ? undefined
        : query.bankId;
    const pageSize: number = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, query.pageSize ?? DEFAULT_PAGE_SIZE),
    );
    const wantedKinds: OperationKind[] =
      query.kind === undefined ? [...OPERATION_KINDS] : [query.kind];

    const groups: OperationTask[][] = await Promise.all(
      wantedKinds.map(
        (kind: OperationKind) => this.loadKind(kind, bankId),
      ),
    );
    const merged: OperationTask[] = groups.reduce(
      (all: OperationTask[], group: OperationTask[]) => all.concat(group),
      [],
    );
    const filtered: OperationTask[] =
      query.status === undefined
        ? merged
        : merged.filter((task: OperationTask) => task.status === query.status);
    filtered.sort((a: OperationTask, b: OperationTask) =>
      b.startedAt.localeCompare(a.startedAt),
    );
    const page: OperationTask[] = filtered.slice(0, pageSize);
    const bankNames: Map<string, string> = await this.bankNamesOf(
      page.map((task: OperationTask) => task.bankId),
    );
    const items: OperationTask[] = page.map((task: OperationTask) => {
      const bankName: string | undefined = bankNames.get(task.bankId);
      return bankName === undefined || bankName === ''
        ? task
        : { ...task, bankName };
    });
    return { items, total: filtered.length };
  }

  async cancel(req: OperationActionReq): Promise<OperationActionResult> {
    if (req.kind === 'retain') return this.cancelRetain(req);
    if (req.kind === 'document') return this.cancelDocument(req);
    if (req.kind === 'link_build') return this.cancelLinkBuild(req);
    // 巩固运行记录只在收口时落库，库里没有「运行中」行可供取消
    throw new ConflictException(
      '巩固运行记录只在结束时落库，没有可取消的在途任务',
    );
  }

  async retry(req: OperationActionReq): Promise<OperationActionResult> {
    if (req.kind === 'retain') return this.retryRetain(req);
    if (req.kind === 'document') return this.retryDocument(req);
    if (req.kind === 'link_build') return this.retryLinkBuild(req);
    return this.retryConsolidate(req);
  }

  // ---------------------------------------------------------------- 读取

  private async loadKind(
    kind: OperationKind,
    bankId: string | undefined,
  ): Promise<OperationTask[]> {
    if (kind === 'retain') return this.loadRetainTasks(bankId);
    if (kind === 'document') return this.loadDocumentTasks(bankId);
    if (kind === 'link_build') return this.loadLinkBuildTasks(bankId);
    return this.loadConsolidationTasks(bankId);
  }

  private async loadRetainTasks(
    bankId: string | undefined,
  ): Promise<OperationTask[]> {
    const rows = await this.db
      .select({
        id: retainAudit.id,
        bankId: retainAudit.bankId,
        source: retainAudit.source,
        status: retainAudit.status,
        detail: retainAudit.detail,
        createdAt: retainAudit.createdAt,
        updatedAt: retainAudit.updatedAt,
      })
      .from(retainAudit)
      .where(bankId === undefined ? undefined : eq(retainAudit.bankId, bankId))
      .orderBy(desc(retainAudit.createdAt))
      .limit(SCAN_LIMIT);
    return rows.map((row): OperationTask => {
      const status: OperationStatus = retainStatusOf(row.status, row.detail);
      return {
        id: row.id,
        kind: 'retain',
        bankId: row.bankId,
        bankName: '',
        title: `写入提取 · ${clip(row.source, 60)}`,
        status,
        startedAt: toIso(row.createdAt),
        endedAt: TERMINAL_STATUSES.includes(status)
          ? toIso(row.updatedAt)
          : null,
        detail: clip(row.detail ?? '', 200),
        itemsDone: status === 'completed' ? 1 : 0,
        itemsTotal: 1,
        cancellable:
          row.status === 'processing' || row.status === 'extracting',
        // 重放要靠审计行里的载荷信封；同步通道失败行不存正文，重试会 409
        retryable:
          (row.status === 'failed' || row.status === 'degraded') &&
          parseAsyncEnvelope(row.detail) !== null,
      };
    });
  }

  private async loadDocumentTasks(
    bankId: string | undefined,
  ): Promise<OperationTask[]> {
    const rows = await this.db
      .select({
        id: documents.id,
        bankId: documents.bankId,
        name: documents.name,
        status: documents.status,
        chunkCount: documents.chunkCount,
        retainedCount: documents.retainedCount,
        error: documents.error,
        createdAt: documents.createdAt,
        updatedAt: documents.updatedAt,
      })
      .from(documents)
      .where(bankId === undefined ? undefined : eq(documents.bankId, bankId))
      .orderBy(desc(documents.createdAt))
      .limit(SCAN_LIMIT);
    return rows.map((row): OperationTask => {
      const status: OperationStatus = documentStatusOf(row.status, row.error);
      const progress: string =
        row.chunkCount > 0
          ? `已写入 ${row.retainedCount}/${row.chunkCount} 块`
          : '尚未切块';
      return {
        id: row.id,
        kind: 'document',
        bankId: row.bankId,
        bankName: '',
        title: `文档导入 · ${clip(row.name, 60)}`,
        status,
        startedAt: toIso(row.createdAt),
        endedAt: TERMINAL_STATUSES.includes(status)
          ? toIso(row.updatedAt)
          : null,
        detail: clip(row.error ?? progress, 200),
        itemsDone: row.retainedCount,
        itemsTotal: row.chunkCount,
        cancellable: row.status === 'pending' || row.status === 'processing',
        retryable: row.status === 'failed',
      };
    });
  }

  private async loadConsolidationTasks(
    bankId: string | undefined,
  ): Promise<OperationTask[]> {
    const rows = await this.db
      .select({
        id: consolidationRuns.id,
        bankId: consolidationRuns.bankId,
        candidates: consolidationRuns.candidates,
        merged: consolidationRuns.merged,
        invalidated: consolidationRuns.invalidated,
        detail: consolidationRuns.detail,
        createdAt: consolidationRuns.createdAt,
      })
      .from(consolidationRuns)
      .where(
        bankId === undefined
          ? undefined
          : eq(consolidationRuns.bankId, bankId),
      )
      .orderBy(desc(consolidationRuns.createdAt))
      .limit(SCAN_LIMIT);
    return rows.map((row): OperationTask => {
      const at: string = toIso(row.createdAt);
      const summary: string =
        `候选 ${row.candidates} · 合并 ${row.merged} · 撤回 ${row.invalidated}`;
      return {
        id: row.id,
        kind: 'consolidate',
        bankId: row.bankId,
        bankName: '',
        title: `巩固分诊 · ${summary}`,
        status: 'completed',
        startedAt: at,
        endedAt: at,
        detail: clip(row.detail ?? summary, 200),
        itemsDone: row.candidates,
        itemsTotal: row.candidates,
        // 无在途行（见文件头），取消无意义；重跑增量巩固是唯一的后续动作
        cancellable: false,
        retryable: true,
      };
    });
  }

  private async loadLinkBuildTasks(
    bankId: string | undefined,
  ): Promise<OperationTask[]> {
    const rows = await this.db
      .select({
        id: linkBuildRuns.id,
        bankId: linkBuildRuns.bankId,
        bankName: linkBuildRuns.bankName,
        family: linkBuildRuns.family,
        mode: linkBuildRuns.mode,
        startedAt: linkBuildRuns.startedAt,
        finishedAt: linkBuildRuns.finishedAt,
        edges: linkBuildRuns.edges,
        status: linkBuildRuns.status,
        error: linkBuildRuns.error,
      })
      .from(linkBuildRuns)
      .where(
        bankId === undefined ? undefined : eq(linkBuildRuns.bankId, bankId),
      )
      .orderBy(desc(linkBuildRuns.startedAt))
      .limit(SCAN_LIMIT);
    return rows.map((row): OperationTask => {
      const status: OperationStatus = linkStatusOf(row.status, row.error);
      const summary: string = `${familyLabelOf(row.family)} · ${
        modeLabelOf(row.mode)
      } · ${row.edges} 条边`;
      return {
        id: row.id,
        kind: 'link_build',
        bankId: row.bankId,
        bankName: row.bankName,
        title: `建边 · ${familyLabelOf(row.family)}`,
        status,
        startedAt: toIso(row.startedAt),
        endedAt: toIsoOrNull(row.finishedAt),
        detail: clip(row.error ?? summary, 200),
        itemsDone: row.edges,
        itemsTotal: TERMINAL_STATUSES.includes(status) ? row.edges : 0,
        cancellable: row.status === 'running',
        retryable: row.status === 'failed',
      };
    });
  }

  /** 一次查询拿齐本页涉及的库名，禁止逐行回查（N+1） */
  private async bankNamesOf(bankIds: string[]): Promise<Map<string, string>> {
    const uniqueIds: string[] = [
      ...new Set(bankIds.filter((id: string) => id.length > 0)),
    ];
    if (uniqueIds.length === 0) return new Map<string, string>();
    const rows = await this.db
      .select({ id: banks.id, name: banks.name })
      .from(banks)
      .where(inArray(banks.id, uniqueIds));
    return new Map<string, string>(
      rows.map((row): [string, string] => [row.id, row.name]),
    );
  }

  // ---------------------------------------------------------------- 取消

  private async cancelRetain(
    req: OperationActionReq,
  ): Promise<OperationActionResult> {
    const updated = await this.db
      .update(retainAudit)
      .set({
        status: 'failed',
        detail: sql`coalesce(${retainAudit.detail}, '') || ${RETAIN_CANCEL_NOTE}`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(retainAudit.id, req.id),
          eq(retainAudit.bankId, req.bankId),
          inArray(retainAudit.status, ['processing', 'extracting']),
        ),
      )
      .returning({ id: retainAudit.id });
    if (updated.length === 0) {
      throw new ConflictException('该写入任务已结束，无法取消');
    }
    return {
      kind: 'retain',
      id: req.id,
      status: 'cancelled',
      note: '已标记取消；在途 LLM 调用无法中断，完成后不再写入审计状态',
    };
  }

  private async cancelDocument(
    req: OperationActionReq,
  ): Promise<OperationActionResult> {
    const updated = await this.db
      .update(documents)
      .set({ status: 'failed', error: DOCUMENT_CANCELLED_ERROR })
      .where(
        and(
          eq(documents.id, req.id),
          eq(documents.bankId, req.bankId),
          inArray(documents.status, ['pending', 'processing']),
        ),
      )
      .returning({ id: documents.id });
    if (updated.length === 0) {
      throw new ConflictException('该文档任务已结束，无法取消');
    }
    return {
      kind: 'document',
      id: req.id,
      status: 'cancelled',
      note: '已标记失败；进程内分块处理无法中断，导入正文不入库需重新发起导入',
    };
  }

  private async cancelLinkBuild(
    req: OperationActionReq,
  ): Promise<OperationActionResult> {
    const updated = await this.db
      .update(linkBuildRuns)
      .set({
        status: 'failed',
        error: sql`coalesce(${linkBuildRuns.error}, '') || ${LINK_CANCEL_NOTE}`,
        finishedAt: new Date(),
      })
      .where(
        and(
          eq(linkBuildRuns.id, req.id),
          eq(linkBuildRuns.bankId, req.bankId),
          eq(linkBuildRuns.status, 'running'),
        ),
      )
      .returning({ id: linkBuildRuns.id });
    if (updated.length === 0) {
      throw new ConflictException('该建边任务已结束，无法取消');
    }
    return {
      kind: 'link_build',
      id: req.id,
      status: 'cancelled',
      note: '已标记失败；进程内构建无法中断，后续阶段仍可能落库',
    };
  }

  // ---------------------------------------------------------------- 重试

  private async retryRetain(
    req: OperationActionReq,
  ): Promise<OperationActionResult> {
    const rows = await this.db
      .select({ status: retainAudit.status, detail: retainAudit.detail })
      .from(retainAudit)
      .where(
        and(
          eq(retainAudit.id, req.id),
          eq(retainAudit.bankId, req.bankId),
        ),
      )
      .limit(1);
    const row = rows[0];
    if (row === undefined) throw new NotFoundException('审计记录不存在');
    if (row.status !== 'failed' && row.status !== 'degraded') {
      throw new ConflictException('该写入任务当前状态不可重试');
    }
    // detail 必须逐字保留载荷信封：追加任何文本都会让 drainOne 解析失败
    if (parseAsyncEnvelope(row.detail) === null) {
      throw new ConflictException(
        '该写入任务未保留可重放正文（同步通道失败行不存正文），请重新发起写入',
      );
    }
    const queued = await this.db
      .update(retainAudit)
      .set({ status: 'processing', updatedAt: new Date() })
      .where(
        and(
          eq(retainAudit.id, req.id),
          eq(retainAudit.bankId, req.bankId),
          inArray(retainAudit.status, ['failed', 'degraded']),
        ),
      )
      .returning({ id: retainAudit.id });
    if (queued.length === 0) {
      throw new ConflictException('该写入任务当前状态不可重试');
    }
    void this.retainService
      .drainOne(req.id)
      .catch((error: unknown) => this.logAsyncFailure('重新排空写入任务', error));
    return {
      kind: 'retain',
      id: req.id,
      status: 'queued',
      note: '已重新排队并触发后台排空（正文取自审计行信封）',
    };
  }

  private async retryDocument(
    req: OperationActionReq,
  ): Promise<OperationActionResult> {
    const updated = await this.db
      .update(documents)
      .set({ status: 'pending', error: null, retainedCount: 0 })
      .where(
        and(
          eq(documents.id, req.id),
          eq(documents.bankId, req.bankId),
          eq(documents.status, 'failed'),
        ),
      )
      .returning({ id: documents.id });
    if (updated.length === 0) {
      throw new ConflictException('该文档任务当前状态不可重试');
    }
    // 导入正文只在发起时随请求传入、不入库，服务端无法自行续跑
    return {
      kind: 'document',
      id: req.id,
      status: 'queued',
      note: '已重置为待处理；导入正文不入库，需重新发起导入才会真正执行',
    };
  }

  private async retryLinkBuild(
    req: OperationActionReq,
  ): Promise<OperationActionResult> {
    const rows = await this.db
      .select({
        status: linkBuildRuns.status,
        family: linkBuildRuns.family,
      })
      .from(linkBuildRuns)
      .where(
        and(
          eq(linkBuildRuns.id, req.id),
          eq(linkBuildRuns.bankId, req.bankId),
        ),
      )
      .limit(1);
    const row = rows[0];
    if (row === undefined) throw new NotFoundException('建边运行记录不存在');
    if (row.status !== 'failed') {
      throw new ConflictException('该建边任务当前状态不可重试');
    }
    const family = isLinkFamily(row.family) ? row.family : null;
    if (family === null) {
      throw new ConflictException('运行记录缺少可重跑的边族，请到运维页重建');
    }
    void this.linkBuilder
      .build(req.bankId, [family], 'incremental', false)
      .catch((error: unknown) => this.logAsyncFailure('重新提交建边', error));
    return {
      kind: 'link_build',
      id: req.id,
      status: 'queued',
      note: `已重新提交建边（族 ${LINK_FAMILY_LABELS[family]}，增量），进度看运行记录`,
    };
  }

  private async retryConsolidate(
    req: OperationActionReq,
  ): Promise<OperationActionResult> {
    const rows = await this.db
      .select({ id: consolidationRuns.id })
      .from(consolidationRuns)
      .where(
        and(
          eq(consolidationRuns.id, req.id),
          eq(consolidationRuns.bankId, req.bankId),
        ),
      )
      .limit(1);
    if (rows[0] === undefined) {
      throw new NotFoundException('巩固运行记录不存在');
    }
    void this.consolidationService
      .consolidate(req.bankId, undefined, { incremental: true })
      .catch((error: unknown) => this.logAsyncFailure('重跑增量巩固', error));
    return {
      kind: 'consolidate',
      id: req.id,
      status: 'queued',
      note: '已重新提交增量巩固（后台执行，完成后再落一条运行记录）',
    };
  }

  private logAsyncFailure(label: string, error: unknown): void {
    this.logger.error(
      `${label}失败：${error instanceof Error ? error.message : String(error)}`,
      error instanceof Error ? error.stack : undefined,
    );
  }
}

function retainStatusOf(
  status: string,
  detail: string | null,
): OperationStatus {
  if (cancelledByDetail(detail, CANCEL_MARK)) return 'cancelled';
  if (status === 'processing') return 'queued';
  if (status === 'extracting') return 'running';
  if (status === 'ok' || status === 'degraded') return 'completed';
  return 'failed';
}

function documentStatusOf(
  status: string,
  error: string | null,
): OperationStatus {
  if (error !== null && error.includes(DOCUMENT_CANCELLED_ERROR)) {
    return 'cancelled';
  }
  if (status === 'pending') return 'queued';
  if (status === 'processing') return 'running';
  if (status === 'completed') return 'completed';
  return 'failed';
}

function linkStatusOf(
  status: string,
  error: string | null,
): OperationStatus {
  if (cancelledByDetail(error, CANCEL_MARK)) return 'cancelled';
  if (status === 'running') return 'running';
  if (status === 'ok') return 'completed';
  return 'failed';
}

function modeLabelOf(mode: string): string {
  return isLinkBuildMode(mode) ? LINK_BUILD_MODE_LABELS[mode] : mode;
}

function familyLabelOf(family: string): string {
  return isLinkFamily(family)
    ? LINK_FAMILY_LABELS[family]
    : family || '未知边族';
}
