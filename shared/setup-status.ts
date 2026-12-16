/**
 * 安装向导状态契约（托管 / 自部署共用，纯类型 + 固定取值，无运行时依赖）。
 *
 * 为什么放 shared：前端向导页（轮 3）与本文件同源，避免两侧各写一套状态字面量；
 * 该文件不 import 任何自部署模块，托管构建引入也零副作用。
 */

export const SETUP_STATES = ['uninitialized', 'configuring', 'initialized'] as const;

export type SetupState = (typeof SETUP_STATES)[number];

export const isSetupState = (value: string): value is SetupState =>
  (SETUP_STATES as readonly string[]).includes(value);

export const SETUP_STATE_LABELS: Record<SetupState, string> = {
  uninitialized: '未初始化',
  configuring: '配置中',
  initialized: '已初始化',
};

/** 维度三方对照：db = 已建库列维度，model = 模型实际输出（未探测为 null） */
export interface SetupDimsStatus {
  db: number | null;
  model: number | null;
  match: boolean | null;
}

/**
 * 向导可用性。
 * `needsToken` 恒为 true：即便预置了 SETUP_URL_TOKEN，页面也必须带 token 解锁。
 */
export interface SetupWizardStatus {
  enabled: boolean;
  needsToken: boolean;
}

/**
 * `GET /api/setup/status` 的响应。
 *
 * 硬约束：只允许出现**键名**与结构化事实，任何配置值都不出现在这里
 * （`missing` 是键名数组，不是值；`configRev` 是哈希前 16 位）。
 */
export interface SetupStatus {
  state: SetupState;
  missing: string[];
  dims: SetupDimsStatus;
  /**
   * 未初始化 / 配置中才有意义：库里是否已有记忆库（决定换维度能否无损重建）。
   *
   * - `true` / `false`：已统计到结果；
   * - `null`：**不适用或未统计**——已初始化后刻意不回传，统计失败同样是 null。
   *
   * 消费方不得把 `null` 当 `false`：需要「有没有数据」时必须另用
   * `WizardDbFacts.banksCount` 的 `null` 分支（无法确认 → 走保守文案）。
   */
  hasBanks: boolean | null;
  /** 库结构缺失（扩展或表不存在）→ 只能 down -v 重建，不在应用内回放 DDL */
  needsBootstrap: boolean;
  wizard: SetupWizardStatus;
  /** runtime.env 内容算出的版本号；与 loadedRev 不等 = 已保存待重启 */
  configRev: string;
  /** 当前进程启动时加载到的版本号 */
  loadedRev: string;
  checkedAt: string;
}
