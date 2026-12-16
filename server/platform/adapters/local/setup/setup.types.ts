/**
 * 部署体检 / 修复的契约（仅自部署形态）。
 *
 * 归属：`local`。只在 `app.local.module.ts` 注册，托管根不引入，
 * 因此 `/api/setup/*` 在托管形态返回 404（页面据此显示「托管形态无此功能」）。
 * 放在 `platform/adapters/local/` 而不是 `server/modules/`：共享层禁止 import
 * 自部署模块（AGENTS v1.57.3），体检要读 `ann-shadow.*` 与 `deploy/db`，
 * 放进共享层会让托管构建也编译它并合法化那条违规依赖。
 */

export const SETUP_CHECK_IDS = [
  'db-connection',
  'schema',
  'vector-contract',
  'triggers',
  'embedding-coverage',
  'ann-columns',
  'ann-indexes',
  'plan-settings',
  'ann-plan',
  'model-connectivity',
  'mcp-endpoint',
  'db-migrations',
  'tls-cookie',
] as const;

export type SetupCheckId = (typeof SETUP_CHECK_IDS)[number];

export const SETUP_CHECK_TITLES: Record<SetupCheckId, string> = {
  'db-connection': '数据库与扩展',
  schema: '表结构',
  'vector-contract': '向量列契约',
  triggers: '触发器完整性',
  'embedding-coverage': '向量覆盖率',
  'ann-columns': '影子列形态与缺口',
  'ann-indexes': '影子索引有效性',
  'plan-settings': '计划参数',
  'ann-plan': 'EXPLAIN 断言',
  'model-connectivity': '模型连通',
  'mcp-endpoint': 'MCP 通道',
  'db-migrations': '数据库升级',
  'tls-cookie': 'TLS 与 Cookie',
};

/**
 * `unknown` 只出现在「该组尚未接入」时，不用于「查不到」——查不到是 fail。
 * `skip` = 功能未启用（如 `MCP_ENABLED=false`），**不是异常也不计入告警**：
 * 关掉通道的部署不应该永远黄（v1.65.0）。
 */
export type SetupCheckStatus = 'ok' | 'warn' | 'fail' | 'unknown' | 'skip';

export const SETUP_FIX_ACTIONS = [
  'create-ann-index',
  'create-ann-index-fast',
  'reindex-ann-invalid',
  'replay-plan-settings',
  'backfill-ann-columns',
  'rebuild-ann-columns',
  'backfill-embeddings',
  'rebuild-triggers',
  'retry-migrations',
] as const;

export type SetupFixAction = (typeof SETUP_FIX_ACTIONS)[number];

export function isSetupFixAction(value: string): value is SetupFixAction {
  return (SETUP_FIX_ACTIONS as readonly string[]).includes(value);
}

/** 破坏性动作：额外要求请求体 `confirm: "<action>"`。 */
export const SETUP_DESTRUCTIVE_ACTIONS: readonly SetupFixAction[] = [
  'rebuild-ann-columns',
  'reindex-ann-invalid',
];

/** 锁写但不删数据：页面必须显式提示，不要求 confirm（维护窗口由运维判断）。 */
export const SETUP_WRITE_LOCKING_ACTIONS: readonly SetupFixAction[] = [
  'create-ann-index-fast',
];

export function isSetupDestructive(action: SetupFixAction): boolean {
  return SETUP_DESTRUCTIVE_ACTIONS.includes(action);
}

export interface SetupFinding {
  code: string;
  message: string;
  severity: 'info' | 'warn' | 'fail';
}

/**
 * 体检的请求事实（v1.78.4）：`tls-cookie` 组要判定「这次请求到底是什么协议」。
 * 由控制器从 Express `Request` 取，服务层只消费这份纯数据——
 * 不要把 `Request` 传进收集器（后台快照/修复任务没有请求，也得能跑）。
 */
export interface SetupRequestFacts {
  /** `req.protocol`（trust proxy 开启时来自 X-Forwarded-Proto） */
  protocol: string;
  secure: boolean;
  host: string | null;
  forwardedProto: string | null;
  forwardedFor: string | null;
}

export interface SetupCheckGroup {
  id: SetupCheckId;
  title: string;
  status: SetupCheckStatus;
  /** 一句话结论（v1.59.0）：与任务快照 `headlineOf` 同源，页面直接展示不再自行推导 */
  headline: string;
  findings: SetupFinding[];
  fixActions: SetupFixAction[];
  detail?: Record<string, unknown>;
}

/** 单个检查组收集器的返回（id/title 由服务层补齐，避免各收集器重复写字面量） */
export interface SetupGroupResult {
  status: SetupCheckStatus;
  findings: SetupFinding[];
  fixActions: SetupFixAction[];
  detail?: Record<string, unknown>;
}

/** 按 findings 推导组状态：有 fail → fail，有 warn → warn，否则 ok */
export function statusOfFindings(findings: SetupFinding[]): SetupCheckStatus {
  if (findings.some((item) => item.severity === 'fail')) return 'fail';
  if (findings.some((item) => item.severity === 'warn')) return 'warn';
  return 'ok';
}

export type SetupAuthMode = 'session' | 'header-confirm';

export interface SetupGuardInfo {
  authMode: SetupAuthMode;
  tokenRequired: boolean;
  explainTimeoutMs: number;
  destructiveActions: SetupFixAction[];
  writeLockingActions: SetupFixAction[];
  /** 动作清单与文案：前端按需渲染按钮，不另维护一份（避免两处漂移） */
  actions: SetupFixActionInfo[];
}

/** 动作元信息的对外形状（与 `SetupActionMeta` 同源，去掉内部字段） */
export interface SetupFixActionInfo {
  id: SetupFixAction;
  label: string;
  description: string;
  destructive: boolean;
  writeLocking: boolean;
  longRunning: boolean;
  relatedChecks: SetupCheckId[];
}

export interface SetupHealthSummary {
  ok: number;
  warn: number;
  fail: number;
  unknown: number;
  /** 因功能未启用而跳过（现在只有 `mcp-endpoint` 会走到） */
  skipped: number;
}

export interface SetupHealthResult {
  generatedAt: string;
  mode: 'local';
  summary: SetupHealthSummary;
  guard: SetupGuardInfo;
  groups: SetupCheckGroup[];
}

/** 动作元数据：关联组决定「修完复检哪几组」，也是页面文案与二次确认的唯一来源 */
export interface SetupActionMeta {
  label: string;
  description: string;
  /** 会改数据 / 重建列：必须 body `confirm: "<action>"` */
  destructive: boolean;
  /** 改结构但不删数据：页面需显式提示维护窗口，不要求 confirm */
  writeLocking: boolean;
  /** 执行完自动复检的组（before / after 用同一批） */
  relatedChecks: SetupCheckId[];
  /** 长耗时提示（建索引 / 回填可能分钟级） */
  longRunning: boolean;
}

export const SETUP_ACTION_META: Record<SetupFixAction, SetupActionMeta> = {
  'create-ann-index': {
    label: '建影子索引（并发）',
    description:
      'CREATE INDEX CONCURRENTLY，不阻塞读写但较慢；已存在无效索引时先 DROP INDEX CONCURRENTLY 再重建',
    destructive: false,
    writeLocking: false,
    relatedChecks: ['ann-columns', 'ann-indexes', 'ann-plan'],
    longRunning: true,
  },
  'create-ann-index-fast': {
    label: '建影子索引（快速）',
    description:
      '非并发建索引：快得多，但建索引期间阻塞该表写入，需维护窗口',
    destructive: false,
    writeLocking: true,
    relatedChecks: ['ann-columns', 'ann-indexes', 'ann-plan'],
    longRunning: true,
  },
  'reindex-ann-invalid': {
    label: '重建无效索引',
    description:
      'REINDEX INDEX CONCURRENTLY：只处理 indisvalid=false 的影子索引；大索引上耗时与建索引同量级，需二次确认',
    destructive: true,
    writeLocking: false,
    relatedChecks: ['ann-indexes', 'ann-plan'],
    longRunning: true,
  },
  'replay-plan-settings': {
    label: '重放计划参数',
    description:
      'ALTER DATABASE SET random_page_cost / effective_cache_size，只对新连接生效',
    destructive: false,
    writeLocking: false,
    relatedChecks: ['plan-settings', 'ann-plan'],
    longRunning: false,
  },
  'backfill-ann-columns': {
    label: '回填影子列',
    description:
      '按批（每批 2000 行独立提交）补 embedding_ann，避免长事务与 WAL 膨胀',
    destructive: false,
    writeLocking: false,
    relatedChecks: ['ann-columns', 'ann-indexes', 'ann-plan'],
    longRunning: true,
  },
  'rebuild-ann-columns': {
    label: '重建影子列',
    description:
      '仅补建缺失的影子列与触发器；列已存在但类型不符时**只报错不 DROP**，需人工处置',
    destructive: true,
    writeLocking: true,
    relatedChecks: ['ann-columns', 'ann-indexes', 'plan-settings', 'ann-plan'],
    longRunning: true,
  },
  'backfill-embeddings': {
    label: '回填向量',
    description:
      '对 embedding 为空的行按批生成向量（自部署走应用侧 Provider，托管走 DB 函数）',
    destructive: false,
    writeLocking: false,
    relatedChecks: [
      'embedding-coverage',
      'vector-contract',
      'ann-columns',
      'ann-indexes',
    ],
    longRunning: true,
  },
  'rebuild-triggers': {
    label: '重建嵌入触发器',
    description: '重建 tg_*_embedding 三条触发器（幂等，不动数据）',
    destructive: false,
    writeLocking: true,
    relatedChecks: ['triggers', 'embedding-coverage', 'ann-columns'],
    longRunning: false,
  },
  'retry-migrations': {
    label: '重跑未应用的迁移',
    description:
      '只执行 deploy/db/migrations 里尚未应用的版本（与重启 app 同一套逻辑，含 advisory lock 与迁移前备份）；不改已应用版本',
    destructive: false,
    writeLocking: true,
    relatedChecks: ['db-migrations'],
    longRunning: false,
  },
};

/** 修复任务阶段（一次性异步任务，失败也落终态，不留 running） */
export const SETUP_FIX_PHASES = ['running', 'succeeded', 'failed'] as const;
export type SetupFixPhase = (typeof SETUP_FIX_PHASES)[number];

/** 任务态里的组快照：只留判据，不留整份 findings（页面要的是「红 → 绿」） */
export interface SetupFixGroupSnapshot {
  id: SetupCheckId;
  title: string;
  status: SetupCheckStatus;
  /** 首个 fail/warn 文案首行，否则首个 finding 文案首行 */
  headline: string;
}

export type SetupFixStepKind = 'sql' | 'app';

/** 单步执行记录：并发标记是硬要求的审计痕迹（CONCURRENTLY 不得进事务） */
export interface SetupFixStep {
  name: string;
  kind: SetupFixStepKind;
  concurrent: boolean;
  durationMs: number;
  rows: number;
  note: string;
}

export interface SetupFixError {
  code: string;
  message: string;
  /** 人工处置指引（如列类型不符时的 ALTER 步骤） */
  hint: string | null;
}

/** 异步修复任务态：`before / after` 是验收「红 → 修 → 绿」的唯一依据 */
export interface SetupFixJob {
  jobId: string;
  action: SetupFixAction;
  phase: SetupFixPhase;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  before: SetupFixGroupSnapshot[];
  after: SetupFixGroupSnapshot[] | null;
  /** after 里不再有 fail 且之间至少一项由 fail/warn 变 ok/warn 为 true */
  improved: boolean | null;
  steps: SetupFixStep[];
  error: SetupFixError | null;
  note: string | null;
}
