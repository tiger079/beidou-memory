/**
 * `/api/setup/*` 的响应类型（自部署专属）。
 *
 * 服务端类型在 `server/platform/adapters/local/setup/setup.types.ts`，
 * 前端不能 import 服务端代码，故此处镜像一份；字段改动必须两处同步
 * （一期第 2 轮起由单测的 JSON 样例兜住）。
 */

export type SetupCheckStatus = 'ok' | 'warn' | 'fail' | 'unknown' | 'skip';
export type SetupAuthMode = 'session' | 'header-confirm';

export interface SetupFinding {
  code: string;
  message: string;
  severity: 'info' | 'warn' | 'fail';
}

export interface SetupCheckGroup {
  id: string;
  title: string;
  status: SetupCheckStatus;
  /** 一句话结论，与服务端任务快照 headline 同源（v1.59.0） */
  headline: string;
  findings: SetupFinding[];
  fixActions: string[];
  detail?: Record<string, unknown>;
}

export interface SetupGuardInfo {
  authMode: SetupAuthMode;
  tokenRequired: boolean;
  explainTimeoutMs: number;
  destructiveActions: string[];
  writeLockingActions: string[];
  /** 动作清单与文案（服务端单一来源，页面不另维护一份） */
  actions: SetupFixActionInfo[];
}

/** 动作元信息：`destructive` 决定要不要二次确认，`longRunning` 决定提示要等多久 */
export interface SetupFixActionInfo {
  id: string;
  label: string;
  description: string;
  destructive: boolean;
  writeLocking: boolean;
  longRunning: boolean;
  relatedChecks: string[];
}

export type SetupFixPhase = 'running' | 'succeeded' | 'failed';

/** 任务态里的组快照：只留判据（红 → 绿），不含整份 findings */
export interface SetupFixGroupSnapshot {
  id: string;
  title: string;
  status: SetupCheckStatus;
  headline: string;
}

export interface SetupFixStep {
  name: string;
  kind: 'sql' | 'app';
  concurrent: boolean;
  durationMs: number;
  rows: number;
  note: string;
}

export interface SetupFixError {
  code: string;
  message: string;
  hint: string | null;
}

/** 异步修复任务态（`POST /api/setup/fix` 返回，`GET /api/setup/fix/:jobId` 轮询） */
export interface SetupFixJob {
  jobId: string;
  action: string;
  phase: SetupFixPhase;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  before: SetupFixGroupSnapshot[];
  after: SetupFixGroupSnapshot[] | null;
  improved: boolean | null;
  steps: SetupFixStep[];
  error: SetupFixError | null;
  note: string | null;
}

export interface SetupHealthSummary {
  ok: number;
  warn: number;
  fail: number;
  unknown: number;
  /** 功能未启用而跳过（`skip`），不计入告警 */
  skipped: number;
}

export interface SetupHealthResult {
  generatedAt: string;
  mode: 'local';
  summary: SetupHealthSummary;
  guard: SetupGuardInfo;
  groups: SetupCheckGroup[];
}

/**
 * `available: false` 表示当前形态没有体检能力（托管：`/api/setup/*` 未注册 → 404）。
 * 这是形态判定，不是错误态。
 */
export type SetupHealthAvailability =
  | { available: true; data: SetupHealthResult }
  | { available: false };
