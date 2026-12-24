/**
 * 安装向导请求/响应契约（托管 / 自部署共用，纯类型，无运行时依赖）。
 *
 * 硬约束（用户明确要求）：
 * - 任何响应都**不回显** `apiKey`，只回掩码后的提示；
 * - `apply` 只回 `savedKeys` / `configRev` / 重启提示，不回配置值；
 * - 维度不一致时必须给出可执行的处置方向（重建卷 / 迁移），而不是一句"失败"。
 */
import type { SetupDimsStatus, SetupState } from './setup-status';

/** 校验问题的归属字段（前端据此把提示挂到对应输入框） */
export const WIZARD_FIELDS = [
  'baseUrl',
  'apiKey',
  'embedBaseUrl',
  'embedApiKey',
  'chatModel',
  'embedModel',
  'consoleUsers',
  'dims',
  'general',
] as const;

export type WizardField = (typeof WIZARD_FIELDS)[number];

export const WIZARD_ISSUE_CODES = [
  'required',
  'invalid_url',
  'too_long',
  'invalid_accounts',
  'dims_mismatch',
  'denied_key',
  'model_unreachable',
  'saved_key_missing',
  'sample_password',
] as const;

export type WizardIssueCode = (typeof WIZARD_ISSUE_CODES)[number];

export interface WizardIssue {
  field: WizardField;
  level: 'error' | 'warn';
  code: WizardIssueCode;
  message: string;
}

/** 密钥来源提示（只回掩码，不回显原文）。 */
export interface WizardKeyHint {
  /** 本次请求是否带了解锁用的密钥（不是 apiKey） */
  unlocked: boolean;
  /** apiKey 来源：请求体 / 已保存配置 / 都没有 */
  source: 'request' | 'saved' | 'none';
  /** 形如 `sk-…ab12`；空字符串表示没有可用密钥 */
  masked: string;
}

/**
 * 向导写入的值。`apiKey` / `embedApiKey` 留空 = 沿用已保存的值（页面不回显
 * 密钥，因此不能要求用户每次重填）；`sameService=false` 时嵌入服务使用
 * `embedBaseUrl` / `embedApiKey`，缺省回落到对话服务。
 */
export interface WizardValues {
  baseUrl: string;
  apiKey?: string;
  /** 可选：与对话服务不同的嵌入服务地址 */
  embedBaseUrl?: string;
  /** 可选：与对话服务不同的嵌入服务密钥 */
  embedApiKey?: string;
  /** 缺省 true；false 时启用两个独立的 OpenAI 兼容服务 */
  sameService?: boolean;
  chatModel: string;
  embedModel: string;
  consoleUsers?: string;
}

/** 库侧事实：向导拿它决定「要不要拦、拦了给什么建议」 */
export interface WizardDbFacts {
  banksExists: boolean;
  /** null = 统计失败 */
  banksCount: number | null;
  /** world_facts.embedding 的声明维度；null = 列不存在或跑快照丢了 typmod */
  dbDims: number | null;
}

/** 维度不一致时的处置方向（都是手工步骤，向导不自动改维度） */
export const WIZARD_DIMS_GUIDANCE = ['rebuild-volume', 'migrate'] as const;

export type WizardDimsGuidance = (typeof WIZARD_DIMS_GUIDANCE)[number];

export const PROBE_ERROR_KINDS = [
  'timeout',
  'connect',
  'http',
  'shape',
  'config',
  'other',
] as const;

export type ProbeErrorKind = (typeof PROBE_ERROR_KINDS)[number];

/** 失败分类的展示名：页面用它给提示定调，不靠解析 error 文案 */
export const PROBE_ERROR_KIND_LABELS: Record<ProbeErrorKind, string> = {
  timeout: '探测超时',
  connect: '连接失败',
  http: 'HTTP 错误',
  shape: '响应格式不符',
  config: '配置缺失',
  other: '其他错误',
};

export interface WizardProbeStep {
  ok: boolean;
  status: number | null;
  latencyMs: number | null;
  error: string | null;
  /** 失败分类：`timeout` 可先重试；`connect`/`config` 要先改配置；成功为 null */
  errorKind: ProbeErrorKind | null;
  /** 本次探测实际请求的服务地址；拆分服务时据此区分哪一侧失败 */
  baseUrl: string;
}

export interface WizardProbeChatStep extends WizardProbeStep {
  model: string;
}

export interface WizardProbeEmbedStep extends WizardProbeStep {
  model: string;
  dims: number | null;
}

/** `POST /api/setup/wizard/probe-model` 响应（keys 只出现在提示里，掩码显示） */
export interface WizardProbeResult {
  chat: WizardProbeChatStep;
  embed: WizardProbeEmbedStep;
  keyHint: WizardKeyHint;
  /** 拆分服务时嵌入侧独立的密钥来源；同服务时与 keyHint 相同 */
  embedKeyHint: WizardKeyHint;
  probedAt: string;
}

/** `POST /api/setup/wizard/list-models` 响应 */
export interface WizardModelsResult {
  ok: boolean;
  status: number | null;
  /** 已去重、排序的模型 id；空数组表示端点可用但没有返回模型 */
  models: string[];
  error: string | null;
  errorKind: ProbeErrorKind | null;
}

/** `POST /api/setup/wizard/probe-embedding` 响应（只探嵌入，不额外调用 chat） */
export interface WizardEmbedProbeResult extends WizardProbeStep {
  model: string;
  dims: number | null;
}

export interface WizardValidateRequest extends WizardValues {
  /** 页面刚探测到的模型输出维度；缺省时不做模型侧比对（只比库列） */
  modelDims?: number | null;
}

export interface WizardValidateResult {
  ok: boolean;
  issues: WizardIssue[];
  dims: SetupDimsStatus;
  dimsGuidance: WizardDimsGuidance | null;
  /** 处置步骤的人话说明（前端直接渲染，不再自己拼） */
  dimsGuidanceText: string | null;
  /** 当前 runtime.env 版本（未 apply 时是上一次保存的） */
  configRev: string;
  facts: WizardDbFacts;
}

export interface WizardApplyRequest extends WizardValues {
  /** probe 得到的模型维度；缺省时 apply 自己再探一次（安全优先） */
  modelDims?: number | null;
}

export interface WizardApplyResult {
  state: SetupState;
  /** 实际写入 runtime.env 的键名（不含值） */
  savedKeys: string[];
  configRev: string;
  restartRequired: boolean;
  /** 服务端会在响应落地后主动退出进程，交给容器重启策略拉起新进程 */
  autoRestart: boolean;
  /** 自动重启前的延迟（毫秒）；`autoRestart=false` 时为 0 */
  restartDelayMs: number;
  /** 给人看的下一条命令；只在自动重启不可用时需要执行 */
  restartHint: string;
}

export const WIZARD_RESTART_HINT = 'docker compose restart app';

/** 向导写接口的鉴权失败码（前端据此决定「弹解锁框」还是「提示已初始化」） */
export const WIZARD_ACCESS_CODES = [
  'wizard_disabled',
  'already_initialized',
  'unlock_required',
  'invalid_token',
  'token_unavailable',
  'too_many_attempts',
] as const;

export type WizardAccessCode = (typeof WIZARD_ACCESS_CODES)[number];

/** 模型维度的出处：本次探测 / 服务端已保存配置 */
export type WizardDimsSource = 'probed' | 'saved';

export const WIZARD_DIMS_SOURCE_LABELS: Record<WizardDimsSource, string> = {
  probed: '本次探测',
  saved: '已保存配置',
};

export interface WizardDisplayDims {
  db: number | null;
  model: number | null;
  match: boolean | null;
  /** null = 两侧都没有维度，才是真的「未探测」 */
  modelSource: WizardDimsSource | null;
}

function matchOf(db: number | null, model: number | null): boolean | null {
  if (db === null || model === null) return null;
  return db === model;
}

/**
 * 维度展示的唯一口径（v1.63.0）。
 *
 * 背景：v1.62.0 的第 5 步（可选项）直接读 `GET /api/setup/status` 的
 * `dims.model`（服务端**已保存配置**），所以第 2 步刚探测成功，第 5 步仍显示
 * 「未探测」。优先级：校验结果 > 本次探测（未过期）> 已保存配置。
 */
export function resolveDisplayDims(input: {
  statusDbDims: number | null;
  statusModelDims: number | null;
  probeModelDims: number | null;
  probeStale: boolean;
  validated: SetupDimsStatus | null;
}): WizardDisplayDims {
  if (input.validated !== null) {
    return {
      db: input.validated.db,
      model: input.validated.model,
      match: input.validated.match,
      modelSource: input.validated.model === null ? null : 'probed',
    };
  }

  const freshProbe: number | null = input.probeStale
    ? null
    : input.probeModelDims;
  if (freshProbe !== null) {
    return {
      db: input.statusDbDims,
      model: freshProbe,
      match: matchOf(input.statusDbDims, freshProbe),
      modelSource: 'probed',
    };
  }

  if (input.statusModelDims !== null) {
    return {
      db: input.statusDbDims,
      model: input.statusModelDims,
      match: matchOf(input.statusDbDims, input.statusModelDims),
      modelSource: 'saved',
    };
  }

  return { db: input.statusDbDims, model: null, match: null, modelSource: null };
}
