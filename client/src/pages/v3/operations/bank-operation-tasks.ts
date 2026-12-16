import type {
  ConsolidationRun,
  DocumentJob,
  LinkBuildRun,
  RetainAudit,
} from '@shared/api.interface';

export type BankOperationKind = 'retain' | 'document' | 'consolidate' | 'link_build';
export type BankOperationStatus = 'running' | 'queued' | 'completed' | 'failed';

export type BankOperationRaw =
  | {
      kind: 'retain';
      auditStatus: string;
      source: string;
      rawDigest: string;
      hash: string;
      detail: string | null;
    }
  | {
      kind: 'document';
      name: string;
      chunkCount: number;
      retainedCount: number;
      error: string | null;
    }
  | {
      kind: 'consolidate';
      candidates: number;
      merged: number;
      invalidated: number;
      detail: string | null;
    }
  | {
      kind: 'link_build';
      family: string;
      mode: string;
      edges: number;
      error: string | null;
    };

export interface BankOperationTask {
  id: string;
  kind: BankOperationKind;
  title: string;
  status: BankOperationStatus;
  /** 审计的原始状态（ok/degraded/failed/processing/extracting），其它类型沿用 status */
  rawStatus: string;
  degraded: boolean;
  progress: number | null;
  startedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  itemsDone: number | null;
  itemsTotal: number | null;
  source: string | null;
  error: string | null;
  detail: string | null;
  raw: BankOperationRaw;
}

const RETAIN_STATUS: Record<string, BankOperationStatus> = {
  processing: 'queued',
  extracting: 'running',
  ok: 'completed',
  degraded: 'completed',
  failed: 'failed',
};

const documentStatus = (status: DocumentJob['status']): BankOperationStatus => {
  if (status === 'pending') return 'queued';
  if (status === 'processing') return 'running';
  if (status === 'failed') return 'failed';
  return 'completed';
};

const durationOf = (startedAt: string, endedAt: string | null): number | null => {
  if (endedAt === null) return null;
  const duration: number = new Date(endedAt).getTime() - new Date(startedAt).getTime();
  return Number.isFinite(duration) ? Math.max(0, duration) : null;
};

const progressOf = (
  status: BankOperationStatus,
  itemsDone: number | null,
  itemsTotal: number | null,
): number | null => {
  if (itemsTotal !== null && itemsTotal > 0 && itemsDone !== null) {
    return Math.round((Math.min(itemsDone, itemsTotal) / itemsTotal) * 100);
  }
  if (status === 'completed') return 100;
  if (status === 'queued') return 0;
  return null;
};

export const buildBankOperationTasks = (
  audits: RetainAudit[],
  documents: DocumentJob[],
  runs: ConsolidationRun[],
  links: LinkBuildRun[],
): BankOperationTask[] => {
  const rows: BankOperationTask[] = [];

  audits.forEach((audit: RetainAudit) => {
    const status: BankOperationStatus = RETAIN_STATUS[audit.status] ?? 'completed';
    const degraded: boolean = audit.status === 'degraded';
    const itemsTotal: number = 1;
    const itemsDone: number = status === 'completed' ? 1 : 0;
    rows.push({
      id: audit.id,
      kind: 'retain',
      title: audit.source || '写入受理',
      status,
      rawStatus: audit.status,
      degraded,
      progress: progressOf(status, itemsDone, itemsTotal),
      startedAt: audit.createdAt,
      endedAt: null,
      durationMs: null,
      itemsDone,
      itemsTotal,
      source: audit.source,
      error: audit.status === 'failed' ? (audit.detail ?? '写入失败') : null,
      detail: audit.detail,
      raw: {
        kind: 'retain',
        auditStatus: audit.status,
        source: audit.source,
        rawDigest: audit.rawDigest,
        hash: audit.hash,
        detail: audit.detail,
      },
    });
  });

  documents.forEach((job: DocumentJob) => {
    const status: BankOperationStatus = documentStatus(job.status);
    rows.push({
      id: job.id,
      kind: 'document',
      title: `导入 · ${job.name}`,
      status,
      rawStatus: job.status,
      degraded: false,
      progress: progressOf(status, job.retainedCount, job.chunkCount),
      startedAt: job.createdAt,
      endedAt: null,
      durationMs: null,
      itemsDone: job.retainedCount,
      itemsTotal: job.chunkCount,
      source: job.name,
      error: job.status === 'failed' ? (job.error ?? '导入失败') : job.error,
      detail: job.error,
      raw: {
        kind: 'document',
        name: job.name,
        chunkCount: job.chunkCount,
        retainedCount: job.retainedCount,
        error: job.error,
      },
    });
  });

  runs.forEach((run: ConsolidationRun) => {
    rows.push({
      id: run.id,
      kind: 'consolidate',
      title: '巩固分诊',
      status: 'completed',
      rawStatus: '—',
      degraded: false,
      progress: 100,
      startedAt: run.createdAt,
      endedAt: null,
      durationMs: null,
      itemsDone: run.candidates,
      itemsTotal: run.candidates,
      source: null,
      error: null,
      detail: run.detail,
      raw: {
        kind: 'consolidate',
        candidates: run.candidates,
        merged: run.merged,
        invalidated: run.invalidated,
        detail: run.detail,
      },
    });
  });

  links.forEach((run: LinkBuildRun) => {
    const status: BankOperationStatus =
      run.status === 'ok' ? 'completed' : run.status === 'failed' ? 'failed' : 'running';
    rows.push({
      id: run.id,
      kind: 'link_build',
      title: `建边 · ${run.family}`,
      status,
      rawStatus: run.status,
      degraded: false,
      progress: status === 'completed' ? 100 : null,
      startedAt: run.startedAt,
      endedAt: run.finishedAt,
      durationMs: durationOf(run.startedAt, run.finishedAt),
      itemsDone: run.edges,
      itemsTotal: null,
      source: null,
      error: run.error,
      detail: run.error ?? `${run.mode} · ${run.edges} 条边`,
      raw: {
        kind: 'link_build',
        family: run.family,
        mode: run.mode,
        edges: run.edges,
        error: run.error,
      },
    });
  });

  return rows.sort(
    (a: BankOperationTask, b: BankOperationTask) =>
      new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
  );
};

export const OPERATION_KIND_LABELS: Record<BankOperationKind, string> = {
  retain: '写入',
  document: '文档导入',
  consolidate: '巩固',
  link_build: '建边',
};

export const OPERATION_STATUS_LABELS: Record<BankOperationStatus, string> = {
  running: '运行中',
  queued: '排队中',
  completed: '已完成',
  failed: '失败',
};

export const RETAIN_AUDIT_STATUS_LABELS: Record<string, string> = {
  processing: '受理中',
  extracting: '提取中',
  ok: '成功',
  degraded: '降级完成',
  failed: '失败',
};
