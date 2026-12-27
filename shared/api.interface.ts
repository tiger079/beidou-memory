/**
 * 北斗 · 前后端共享契约
 * 四网络：world_facts（世界事实）/ experiences（经验）/ observations（观察）/ mental_models（心智模型）
 * 三操作：retain / recall / reflect
 */

export type AgentType = 'partner' | 'native' | 'assistant' | 'other';
/**
 * 接入通道。A/B 内测不开放（存量智能体保留），C 为 REST/OpenAPI，
 * D 为自部署原生 MCP（`/mcp/<agentId>` 单库、`/mcp` 多库）。
 * 新增通道只改这里：DTO 校验、服务端 `toChannel`、前端下拉均从本常量取。
 */
export const AGENT_CHANNELS = ['A', 'B', 'C', 'D'] as const;

export type AgentChannel = (typeof AGENT_CHANNELS)[number];

export const isAgentChannel = (value: string): value is AgentChannel =>
  (AGENT_CHANNELS as readonly string[]).includes(value);
export type AgentStatus = 'pending' | 'active' | 'disabled';
export const MEMORY_NETWORKS = [
  'world_fact',
  'experience',
  'observation',
  'mental_model',
] as const;
export type MemoryNetworkType = (typeof MEMORY_NETWORKS)[number];
export const isMemoryNetwork = (v: string): v is MemoryNetworkType =>
  (MEMORY_NETWORKS as readonly string[]).includes(v);
export const MEMORY_NETWORK_LABELS: Record<MemoryNetworkType, string> = {
  world_fact: '事实',
  experience: '经验',
  observation: '观察',
  mental_model: '心智模型',
};

/** 结构化说话人（v1.94.0）：记忆是谁说的（user/assistant/system/tool/external），而非靠自由文本 context 自述 */
export const SPEAKERS = [
  'user',
  'assistant',
  'system',
  'tool',
  'external',
] as const;
export type Speaker = (typeof SPEAKERS)[number];
export const isSpeaker = (v: string): v is Speaker =>
  (SPEAKERS as readonly string[]).includes(v);
export const SPEAKER_LABELS: Record<Speaker, string> = {
  user: '用户',
  assistant: '智能体',
  system: '系统',
  tool: '工具',
  external: '外部',
};

/** 对话轮次角色：与 Speaker 同名（tool = 工具返回），external 只能由单值 speaker 表达 */
export const RETAIN_MESSAGE_ROLES = [
  'user',
  'assistant',
  'system',
  'tool',
] as const;
export type RetainMessageRole = (typeof RETAIN_MESSAGE_ROLES)[number];
export const isRetainMessageRole = (v: string): v is RetainMessageRole =>
  (RETAIN_MESSAGE_ROLES as readonly string[]).includes(v);

/** 结构化对话轮次：服务端拼成 `[role] content` 的带标记原文，并保留角色用于提取归属 */
export interface RetainMessage {
  role: RetainMessageRole;
  content: string;
  /** 该轮发生时间（ISO 8601），只作元信息，不进入正文 */
  at?: string;
}
export type RecallChannel = 'keyword' | 'entity' | 'time' | 'vector' | 'bm25' | 'graph';
export type DocumentJobStatus = 'pending' | 'processing' | 'completed' | 'failed';

/** 链接层统计：族维度计数（单层：memory_links 或 relations，不合并） */
export interface LinkFamilyCount {
  family: import('./relation-taxonomy').LinkFamily;
  count: number;
}

/** 链接层统计：谓语维度细分（仅 relations 表） */
export interface RelationTypeCount {
  type: import('./relation-taxonomy').RelationType;
  count: number;
}

export interface LinkStatsResponse {
  bankId: string;
  /** 四族计数：memory_links 该族实际行数（与 link_build_runs.edges 同源同口径） */
  byFamily: LinkFamilyCount[];
  /** 实体级四族分布：relations 表 link_family 非空行的族计数（与 byFamily 分层不合并） */
  entityByFamily: LinkFamilyCount[];
  /** 11 类受控谓语细分计数 */
  types: RelationTypeCount[];
  /** 谓语细分未覆盖的实体关系行数（relation_type 为空或不在受控枚举内） */
  unclassifiedRelations: number;
  /** 实体级链接总数（relations 表行数） */
  entityLinkTotal: number;
  /** 记忆级链接总数（memory_links 表行数） */
  unitLinkTotal: number;
  /** 三网络记忆总数（world_facts + experiences + observations） */
  memoryTotal: number;
  /** 记忆级链接密度 = unitLinkTotal / memoryTotal，保留 2 位 */
  densityUnitLinks: number;
  /** 全链接密度 = (entityLinkTotal + unitLinkTotal) / memoryTotal，保留 2 位 */
  densityAllLinks: number;
  /** 至少出现在一条记忆级链接端点的记忆数（按 network + id 去重） */
  linkedMemories: number;
  /** 覆盖率 = linkedMemories / memoryTotal × 100，保留 1 位 */
  coverage: number;
  /** 兼容别名 = densityUnitLinks（v1.21.1 前的唯一密度字段） */
  densityPerMemory: number;
  /** 覆盖率告警：memoryTotal > 0 且 coverage < 90 时返回，否则缺省 */
  coverageWarning?: LinkCoverageWarning;
}

export interface LinkCoverageWarning {
  coverage: number;
  memoryTotal: number;
  linkedMemories: number;
  /** 建议动作文案 */
  action: string;
}

export interface LinkBuildBankResult {
  bankId: string;
  bankName: string;
  edges: LinkFamilyCount[];
  /** 记忆级链接总数（memory_links 表行数） */
  totalEdges: number;
  memoryTotal: number;
  /** 记忆级链接密度 = totalEdges / memoryTotal，保留 2 位 */
  densityUnitLinks: number;
  /** 全链接密度 = (实体级 relations + 记忆级 memory_links) / memoryTotal，保留 2 位 */
  densityAllLinks: number;
  /** 兼容别名 = densityUnitLinks */
  densityPerMemory: number;
  /** 本库是否建出时间链（库内有发生时间记忆且成链） */
  temporalCovered: boolean;
}

/** 链接层构造运行记录状态 */
export const LINK_BUILD_RUN_STATUSES = ['running', 'ok', 'failed'] as const;
export type LinkBuildRunStatus = (typeof LINK_BUILD_RUN_STATUSES)[number];
export const LINK_BUILD_RUN_STATUS_LABELS: Record<LinkBuildRunStatus, string> = {
  running: '进行中',
  ok: '完成',
  failed: '失败',
};

/** 链接层构建模式：单环境应用数据只有一份，全量重建需显式确认 */
export const LINK_BUILD_MODES = ['incremental', 'full'] as const;
export type LinkBuildMode = (typeof LINK_BUILD_MODES)[number];
export const isLinkBuildMode = (v: string): v is LinkBuildMode =>
  (LINK_BUILD_MODES as readonly string[]).includes(v);
export const LINK_BUILD_MODE_LABELS: Record<LinkBuildMode, string> = {
  incremental: '增量',
  full: '全量',
};

/** 构建触发时的目标库开关快照 */
export interface LinkBuildSwitches {
  recallGraphEnabled: boolean;
  linkIncrementalOnRetain: boolean;
  linkSemanticThreshold: number | null;
}

/** 链接层构造运行记录（每库每族一条，失败留痕） */
export interface LinkBuildRun {
  id: string;
  bankId: string;
  /** 触发时目标库名快照 */
  bankName: string;
  /** 本次构建模式（历史行缺省 incremental） */
  mode: LinkBuildMode;
  /** 触发时开关快照；历史行为 null */
  switches: LinkBuildSwitches | null;
  family: import('./relation-taxonomy').LinkFamily;
  startedAt: string;
  finishedAt: string | null;
  /** 阶段完成后该族在 memory_links 的实际行数 COUNT（含历史存量，四族统一口径，与 link-stats byFamily 同源） */
  edges: number;
  status: LinkBuildRunStatus;
  error: string | null;
}

export interface LinkBuildResponse {
  /** v1.22.1 异步受理：true=已后台排队（banks 为空，进度看 link-build-runs）；false=已有构建在跑，本次忽略 */
  accepted: boolean;
  /** 本次构建模式（缺省 incremental；全量需请求显式 mode=full + confirmFull=true） */
  mode: LinkBuildMode;
  /** mode=full 但未带 confirmFull=true 时为 true，未执行任何构建 */
  confirmationRequired?: boolean;
  /** 本次请求的族集合（执行序：entity → causal → temporal → semantic） */
  requestedFamilies: import('./relation-taxonomy').LinkFamily[];
  banks: LinkBuildBankResult[];
  /** 语义阈值实测：样本数、最近邻距离中位、P90、最终取值（未设环境变量时取 P90） */
  semanticThreshold: {
    sampleSize: number;
    median: number;
    p90: number;
    chosen: number;
  };
  /** 本次回填的存量 relations 谓语标注数（relation_type 为空的行） */
  relationsTagged: number;
}

/** 记忆库（bank） */
export interface MemoryBank {
  id: string;
  name: string;
  background: string;
  /** 特质：怀疑度 0-100 */
  skepticism: number;
  /** 特质：字面度 0-100 */
  literalism: number;
  /** 特质：共情度 0-100 */
  empathy: number;
  /** 召回排序：重排后剪除未被 LLM 返回的候选 */
  recallPruneEnabled: boolean;
  /** 召回排序：近似重复候选去重（仅保留排名更高者） */
  recallDedupEnabled: boolean;
  /** 召回排序：偏好观察，过滤已被观察吸收的原始事实 */
  preferObservations: boolean;
  /** 召回相关度门槛：开启后重排低分候选显式标记返回（不静默丢弃） */
  recallGateEnabled: boolean;
  /** 召回相关度阈值 0-1，null 表示用全局默认 0.35（门槛开启时生效） */
  recallMinScore: number | null;
  /** L1 技能门控：开启后召回仅返回 status∈(candidate,active) 且 η≥minEtaForRetrieval 的技能卡；默认关闭 */
  recallSkillGateEnabled: boolean;
  /** 召回第六路 graph 通道：沿 memory_links 记忆间链接一跳扩散，默认关闭（生产库验证后开启） */
  recallGraphEnabled: boolean;
  /** 链接构建实测语义阈值（导出导入保真字段；null=未跑过构建，导入后 semantic 增量需重跑一次） */
  linkSemanticThreshold?: number | null;
  /** retain 写入路径增量建边（temporal/semantic），默认关闭；失败不影响记忆写入 */
  linkIncrementalOnRetain: boolean;
  isShared: boolean;
  createdAt: string;
}

export interface BankListItem extends MemoryBank {
  agentCount: number;
}

export interface CreateBankReq {
  name: string;
  background?: string;
  skepticism?: number;
  literalism?: number;
  empathy?: number;
  isShared?: boolean;
  recallPruneEnabled?: boolean;
  recallDedupEnabled?: boolean;
  preferObservations?: boolean;
  recallGateEnabled?: boolean;
  recallMinScore?: number | null;
  recallSkillGateEnabled?: boolean;
  recallGraphEnabled?: boolean;
  linkIncrementalOnRetain?: boolean;
}

export interface UpdateBankReq {
  name?: string;
  background?: string;
  skepticism?: number;
  literalism?: number;
  empathy?: number;
  recallPruneEnabled?: boolean;
  recallDedupEnabled?: boolean;
  preferObservations?: boolean;
  recallGateEnabled?: boolean;
  recallMinScore?: number | null;
  recallSkillGateEnabled?: boolean;
  recallGraphEnabled?: boolean;
  linkIncrementalOnRetain?: boolean;
}

/** 智能体注册表 */
export interface AgentRecord {
  id: string;
  agentName: string;
  agentType: AgentType;
  bankId: string;
  channel: AgentChannel;
  status: AgentStatus;
  skepticism: number;
  literalism: number;
  empathy: number;
  onboardedAt: string;
  /** 登记持有的 OpenAPI Key 标识（仅标识，非密钥本身） */
  apiKeyRef: string | null;
}

export interface CreateAgentReq {
  agentName: string;
  agentType: AgentType;
  channel: AgentChannel;
  background?: string;
  skepticism?: number;
  literalism?: number;
  empathy?: number;
}

export interface UpdateAgentReq {
  channel?: AgentChannel;
  status?: AgentStatus;
  /** 空字符串表示清空登记 */
  apiKeyRef?: string;
}

export interface DeleteAgentResp {
  id: string;
}

/** 接入卡（SOP 第 2 步） */
export interface AccessCard {
  agentId: string;
  bankId: string;
  bankName: string;
  agentName: string;
  channel: AgentChannel;
  apiKeyRef: string | null;
  /** 通道操作说明（A：db-execute SQL 样例；B：数据表交接说明；C：REST 调用样例） */
  channelGuide: string;
  retainFieldsSpec: string;
  recallInjectionSpec: string;
  recallExample: string;
}

/** 四网络条目 */
export interface WorldFact {
  id: string;
  bankId: string;
  content: string;
  source: string;
  occurredAt: string | null;
  entities: string[];
  /** v1.23.0 因果链接：导致该事实的原因描述列表（AI 提取），无因果为空数组 */
  causedBy: string[];
  /** M5 大块 offload：降级原文整存条目指向 content_refs 的引用 id（非降级为空） */
  refId?: string | null;
  /** 日期精度 day/month/year（粗日期 recency 封顶），导出导入保真字段 */
  datePrecision?: string | null;
  /** v1.47.0 跨期事件区间终点：空=单点事件；非空时与 occurredAt 构成闭区间，temporal 召回按区间重叠判定 */
  occurredEnd?: string | null;
  /** v1.94.0 说话人归属（未标注为 null） */
  speaker?: Speaker | null;
  /** v1.94.0 写入时的自由上下文 */
  context?: string | null;
  /** v1.94.0 标签（召回可按标签过滤，支持 `前缀:*` 通配） */
  tags?: string[];
  createdAt: string;
}

export interface Experience {
  id: string;
  bankId: string;
  content: string;
  agent: string;
  taskId: string | null;
  occurredAt: string | null;
  entities: string[];
  /** M5 大块 offload：降级原文整存条目指向 content_refs 的引用 id（非降级为空） */
  refId?: string | null;
  /** v1.47.0 跨期事件区间终点（与 WorldFact 同构，提取链路暂不产出） */
  occurredEnd?: string | null;
  /** v1.94.0 说话人归属（未标注为 null） */
  speaker?: Speaker | null;
  context?: string | null;
  tags?: string[];
  createdAt: string;
}

export interface Observation {
  id: string;
  bankId: string;
  statement: string;
  /** 置信度 0-1 */
  confidence: number;
  evidence: string[];
  proofCount: number;
  /** 该观察吸收的源记忆 id（world_facts 等） */
  sourceIds?: string[];
  /** 观察实体打标（导出导入保真字段，旧载荷可缺省） */
  entities?: string[];
  /** 发生时间：按源记忆上卷（v1.21.0 回填），无源时间时为空 */
  occurredAt: string | null;
  /** v1.94.0 说话人归属：源记忆 speaker 一致时继承，多值时为 null（观察是归纳，不硬归给某一人） */
  speaker?: Speaker | null;
  context?: string | null;
  tags?: string[];
  createdAt: string;
  updatedAt: string;
}

/** 心智模型答案覆盖前像（v1.23.0，最多保留最近 20 条） */
export interface MentalModelHistoryEntry {
  answer: string;
  refreshedAt: string | null;
  capturedAt: string;
}

export interface MentalModel {
  id: string;
  bankId: string;
  question: string;
  answer: string;
  refreshedAt: string | null;
  /** 覆盖前历史（倒序，最新在前）；旧行无历史时为空数组 */
  history: MentalModelHistoryEntry[];
  /** v1.94.0 心智模型是系统归纳的答案，speaker 恒为 null（保留列以统一形状） */
  speaker?: Speaker | null;
  context?: string | null;
  tags?: string[];
  createdAt: string;
}

/** 实体与关系图 */
export interface EntityListItem {
  id: string;
  bankId: string;
  name: string;
  aliases: string[];
  refCount: number;
  /** 图接口标注：该实体是技能卡名（前端专属样式），其他消费方可缺省 */
  isSkillCard?: boolean;
}

export interface RelationEdge {
  id: string;
  bankId: string;
  src: string;
  dst: string;
  relation: string;
  validFrom: string | null;
  /** 受控谓语双轴（导出导入保真字段，旧载荷可缺省） */
  relationType?: string | null;
  linkFamily?: string | null;
}

/** 设备/系统类实体识别（图保底席位用）：命中关键词且不含流程/数据物词 */
export const OPS_ENTITY_INCLUDE_RE =
  '防火墙|F1020|OpManager|UPS|温湿度|动环|交换机|路由器|服务器|巡检机|Ubuntu|出口链路|堡垒机';
export const OPS_ENTITY_EXCLUDE_RE =
  '表|流程|任务|批次|会话|附件|轮次|日记|清单|指令|命令|方案|报告|记录|反思|封禁|巡检(?!机)';
export const isOpsEntityName = (name: string): boolean =>
  new RegExp(OPS_ENTITY_INCLUDE_RE, 'i').test(name) &&
  !new RegExp(OPS_ENTITY_EXCLUDE_RE).test(name);

/** 实体存量合并：人工确认簇后物理归并（变体入 aliases，引用改写） */
export interface EntityMergeCluster {
  canonical: string;
  variants: string[];
}

/** 候选簇分级：writing=纯书写变体 / decorative=装饰剥离 / caution=需警惕 */
export const ENTITY_MERGE_TIERS = ['writing', 'decorative', 'caution'] as const;
export type EntityMergeTier = (typeof ENTITY_MERGE_TIERS)[number];
export const isEntityMergeTier = (v: string): v is EntityMergeTier =>
  (ENTITY_MERGE_TIERS as readonly string[]).includes(v);
export const ENTITY_MERGE_TIER_LABELS: Record<EntityMergeTier, string> = {
  writing: '书写变体',
  decorative: '装饰剥离',
  caution: '需警惕',
};

/** 风险标记：说明这一簇为什么可疑，供人工核验时定位争点 */
export const ENTITY_MERGE_RISKS = [
  'vendor_one_side',
  'generic_core',
  'path_symbol',
  'wildcard',
  'category_diff',
  'ip_one_side',
  'high_impact',
  'length_gap',
] as const;
export type EntityMergeRisk = (typeof ENTITY_MERGE_RISKS)[number];
export const isEntityMergeRisk = (v: string): v is EntityMergeRisk =>
  (ENTITY_MERGE_RISKS as readonly string[]).includes(v);
export const ENTITY_MERGE_RISK_LABELS: Record<EntityMergeRisk, string> = {
  vendor_one_side: '单侧厂商词',
  generic_core: '剥后为泛词',
  path_symbol: '路径/前缀符号差异',
  wildcard: '通配或模糊名',
  category_diff: '设备类别词不同',
  ip_one_side: '单侧带 IP',
  high_impact: '影响行数大',
  length_gap: '名称长度悬殊',
};

/** 单个成员的证据：引用次数 + 别名 + 引用原文样本 + 关系边样本 */
export interface EntityMergeMemberEvidence {
  name: string;
  refCount: number;
  aliases: string[];
  createdAt: string;
  /** 引用该实体的记忆原文样本（含所属网络） */
  samples: { network: string; content: string }[];
  /** 该实体参与的关系边样本（方向 + 谓语 + 对端） */
  relations: { direction: 'out' | 'in'; relation: string; peer: string }[];
}

export interface EntityMergePreviewCluster {
  canonical: string;
  variants: string[];
  /** 受影响行数：relations + 三网络 entities 数组 */
  affectedRows: number;
  tier: EntityMergeTier;
  risks: EntityMergeRisk[];
  /** 簇成员证据（规范名在首位），懒加载时可缺省 */
  members?: EntityMergeMemberEvidence[];
  /** 合并影响预估，懒加载时可缺省 */
  impact?: EntityMergeImpact;
}

/** 合并前的确定性影响预估（只读，与 merge 实际改写口径一致） */
export interface EntityMergeImpact {
  entitiesToDelete: number;
  relationsToRewrite: number;
  relationsToDedup: number;
  memoriesToRetag: number;
  /** 别名合并后规范名将持有的别名总数 */
  aliasesAfter: number;
}

export interface EntityMergePreviewResult {
  clusters: EntityMergePreviewCluster[];
  /** 已否决而不再入队的簇数 */
  dismissedCount: number;
  /** 技能卡名豁免出簇的实体数 */
  exemptSkillNames: number;
}

/** 实体合并裁决状态：dismissed 否决 / merged 已合并 / restored 已还原 */
export const ENTITY_MERGE_DECISION_STATUSES = [
  'dismissed',
  'merged',
  'restored',
] as const;
export type EntityMergeDecisionStatus =
  (typeof ENTITY_MERGE_DECISION_STATUSES)[number];
export const isEntityMergeDecisionStatus = (
  v: string,
): v is EntityMergeDecisionStatus =>
  (ENTITY_MERGE_DECISION_STATUSES as readonly string[]).includes(v);
export const ENTITY_MERGE_DECISION_STATUS_LABELS: Record<
  EntityMergeDecisionStatus,
  string
> = {
  dismissed: '已否决',
  merged: '已合并',
  restored: '已还原',
};

export interface EntityMergeDecisionItem {
  id: string;
  canonical: string;
  variants: string[];
  status: EntityMergeDecisionStatus;
  reason: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  result: EntityMergeResult | null;
  /** 前像不完整（超限截断）时为 false，此时不可还原 */
  preimageComplete: boolean;
  canRestore: boolean;
}

export interface EntityMergeDecisionListResult {
  items: EntityMergeDecisionItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface EntityMergeDismissReq {
  bankId: string;
  canonical: string;
  variants: string[];
  reason?: string;
}

export interface EntityMergeRestoreResult {
  entitiesRestored: number;
  relationsRestored: number;
  memoriesRestored: number;
}

export interface EntityMergeReq {
  bankId: string;
  clusters: EntityMergeCluster[];
  /** 人工裁决理由，落审计与裁决留痕 */
  reason?: string;
}

export interface EntityMergeResult {
  /** 删除的变体实体行数 */
  entitiesMerged: number;
  /** 改写端点的关系行数 */
  relationsRewritten: number;
  /** 三元组重复而删除的关系行数 */
  relationsDeduped: number;
  /** entities 数组发生改写的记忆行数（三网络合计） */
  memoriesRetagged: number;
}

/** 统一图接口：edge-first 实体子图 + 可选四网络记忆节点 */
export interface MemoryGraphMemoryNode {
  network: MemoryNetworkType;
  id: string;
  /** wf/exp=content，obs=statement，mm=question */
  content: string;
  /** 仅 wf/exp 有值；obs/mm 为空数组 */
  entities: string[];
  /** v1.94.0 说话人归属（未标注为 null） */
  speaker?: Speaker | null;
}

export interface MemoryGraphResponse {
  /** 仅入选关系的端点实体（含 refCount），无孤立实体 */
  entities: EntityListItem[];
  /** 按端点 refCount 之和降序的 top-N，两端保证都在 entities 内 */
  relations: RelationEdge[];
  /** withMemories=false 时为空数组 */
  memories: MemoryGraphMemoryNode[];
}

/** 审计 */
export interface RetainAudit {
  id: string;
  bankId: string;
  source: string;
  rawDigest: string;
  hash: string;
  /** ok / degraded / failed / processing / extracting（在途 = processing + extracting） */
  status: string;
  detail: string | null;
  createdAt: string;
}

/** 三操作 */
export interface RetainReq {
  bankId: string;
  /** 原文；给出 messages 时可省略（由服务端拼装带标记原文） */
  content: string;
  source: string;
  taskId?: string;
  occurredAt?: string;
  /** 批量迁移场景置 true：跳过观察整合 LLM 调用，避免迁移期观察层抖动 */
  skipIntegration?: boolean;
  /** L1 技能卡：携带时跳过通用文本抽取，结构化写入 skill_cards（content 仍照常写网络表） */
  skillCard?: RetainSkillCardReq;
  /** v1.94.0 单说话人：整段内容都由该说话人输出；与 messages 互斥 */
  speaker?: Speaker;
  /** v1.94.0 结构化对话轮次：服务端拼成 `[role] content` 原文并逐条归属角色；与 speaker 互斥 */
  messages?: RetainMessage[];
  /** v1.94.0 自由上下文（如「来自运维群」），落记忆行与 content_refs，不参与向量 */
  context?: string;
  /** v1.94.0 标签，落记忆行与 content_refs；召回可按标签过滤 */
  tags?: string[];
}

export type EmbeddingTable = 'world_facts' | 'experiences' | 'observations';

/** 向量回填结果：三张网络表各自剩余未回填条数 */
export interface EmbeddingBackfillResult {
  worldFacts: number;
  experiences: number;
  observations: number;
}

/** 向量升级重生成（v1.37.0）：已有向量按增强文本（日期+实体+正文）原地重生成 */
export interface EmbeddingRefreshResult {
  /** 本次实际重生成行数 */
  refreshed: number;
  /** 剩余未升级行数（供前端再次触发，降级占位行不计入） */
  remaining: number;
  /** 本批末行 id；下次请求作为 afterId 传入推进游标，空批为 null */
  lastId: string | null;
}

/** BM25 词元回填结果：结构与向量回填结果一致 */
export type Bm25BackfillResult = EmbeddingBackfillResult;

/** 实体回填/重打标请求 */
export interface EntitiesBackfillReq {
  /** 单批扫描行数，默认 200 */
  batchSize?: number;
  /** 目标表，缺省 observations；world_facts/experiences 为存量重打标（只收窄不新增） */
  table?: 'observations' | 'world_facts' | 'experiences';
}

/** 观察实体回填结果（哨兵列 entities_backfilled_at 口径） */
export interface EntitiesBackfillResult {
  /** 本轮扫描行数 */
  scanned: number;
  /** 命中实体并写入 entities 的行数 */
  tagged: number;
  /** 扫过但无匹配实体的行数 */
  noMatch: number;
  /** 本轮写入回填时间戳的行数（= tagged + noMatch） */
  backfilled: number;
  /** 剩余未扫描行数（count WHERE entities_backfilled_at IS NULL） */
  remaining: number;
}

/** 技能卡关系网存量修复结果（幂等，重跑计数不增长） */
export interface SkillNetworkBackfillResult {
  /** 本轮扫描的技能卡数 */
  cards: number;
  /** 新注册进 entities 表的卡名实体数 */
  entitiesRegistered: number;
  /** entities 标发生补齐的来源记忆行数 */
  factsTagged: number;
  /** 新插入的关系边数 */
  relationsInserted: number;
}

/** 单条降级记录重试结果 */
export interface RetryDegradedRowResult {
  source: string;
  chunkCount: number;
  skippedChunks: number;
  /** 本轮未执行的块数（>0 表示该条尚未处理完，需再次点击继续） */
  deferredChunks: number;
  facts: number;
  experiences: number;
  entities: number;
  relations: number;
}

/** 降级重试响应：每次处理一条降级记录；单次最多重试 RETRY_MAX_CHUNKS 块 */
export interface RetryDegradedResult {
  processed: RetryDegradedRowResult | null;
  remaining: number;
  stillDegraded: boolean;
}

export interface RetainResult {
  auditId: string;
  degraded: boolean;
  /** 同 bank 内容已写入过（content_hash 命中），本次未重复写入 */
  duplicate?: boolean;
  /** 命中历史成功行时该行的审计 id（降级重试分块续跑据此判定本块已处理） */
  priorAuditId?: string;
  /** duplicate 且原请求仍在提取处理中（网关超时重发场景），稍后用 recall 或审计确认结果 */
  processing?: boolean;
  /** 超长输入自动分块提取的块数（未分块为 1） */
  chunks: number;
  extracted: {
    facts: string[];
    experiences: string[];
    entities: string[];
    relations: { src: string; dst: string; relation: string }[];
  };
}

/** openapi retain 异步受理结果：秒级返回，提取由后台排空完成 */
export interface RetainEnqueueResult {
  auditId: string;
  /** accepted=已排队等待后台提取；duplicate=同库历史已写入；duplicate_processing=同内容正在提取中 */
  status: 'accepted' | 'duplicate' | 'duplicate_processing';
}

/** 异步写入进度查询结果 */
export interface RetainStatusResult {
  auditId: string;
  /** processing=排队 / extracting=后台提取中 / ok=已落库 / degraded=降级原文整存 / failed=失败可重发 */
  status: 'processing' | 'extracting' | 'ok' | 'degraded' | 'failed';
  detail: string | null;
  createdAt: string;
}

export interface MemoryItem {
  id: string;
  network: MemoryNetworkType;
  content: string;
  sourceRef: string | null;
  /** L1 技能卡：命中技能卡来源条目时标注（非技能条目不返回以下四个字段） */
  category?: 'skill';
  /** 技能卡成功率先验（新建卡默认 0.5；阶段 2 起由 trial 折叠更新，并参与技能门控过滤） */
  eta?: number;
  /** 来源技能卡状态（新建卡默认 candidate；阶段 2 起随状态机迁移，archived 在门控开启时不返回） */
  status?: SkillCardStatus;
  /** 来源技能卡 id */
  skillCardId?: string;
  /** 发生时间（无则 null） */
  occurredAt: string | null;
  /** 入库/陈述时间（ISO 字符串，发生时间缺失时的日期回退依据） */
  createdAt?: string;
  confidence: number | null;
  entities: string[];
  /** M1 相关度门槛：重排分数低于阈值的候选显式标记（默认关闭，开启时保留返回） */
  lowRelevance?: boolean;
  /** M2 信念账本：该条陈述已被哪个新条目取代（未取代为空） */
  supersededBy?: string | null;
  /** M2 信念账本：被取代时间（ISO 字符串，未取代为空） */
  supersededAt?: string | null;
  /** M5 大块 offload：降级原文整存条目指向 content_refs 的引用 id（非降级为空） */
  refId?: string | null;
  /** v1.94.0 说话人归属（未标注为 null） */
  speaker?: Speaker | null;
  /** v1.94.0 标签 */
  tags?: string[];
  /** v1.94.0 写入时的自由上下文 */
  context?: string | null;
  /** v1.43.0 includeSourceFacts：观察条目回捞的源事实（独立 token 预算，不占主预算） */
  sourceFacts?: McpSourceFact[];
}

export interface ChannelHit {
  id: string;
  network: MemoryNetworkType;
  content: string;
  /** 该通道内的得分（关键词命中数 / 实体命中数 / 时间匹配 1.0） */
  score: number;
}

export interface ChannelResult {
  channel: RecallChannel;
  hits: ChannelHit[];
}

export interface RrfEntry {
  id: string;
  network: MemoryNetworkType;
  content: string;
  /** RRF 融合分 */
  score: number;
  channels: RecallChannel[];
}

export interface RerankItem {
  id: string;
  network: MemoryNetworkType;
  content: string;
  reason: string;
}

export interface RecallTrace {
  channels: ChannelResult[];
  rrf: RrfEntry[];
  rerankApplied: boolean;
  /** 重排请求失败、降级返回融合序时置 true */
  rerankDegraded?: boolean;
  /** 实体通道超时或失败、降级返回空命中时置 true */
  entityDegraded?: boolean;
  /** graph 通道超时或失败、降级返回空命中时置 true */
  graphDegraded?: boolean;
  rerank: RerankItem[] | null;
  tokenBudget: number;
  usedTokens: number;
  truncated: boolean;
  /** 因条数上限（而非 token 预算）截断时置 true；上限由 RECALL_ITEM_LIMIT 控制（缺省 8） */
  itemLimitHit?: boolean;
  /** 保底首条正文短到无法再裁剪、整条超发致 usedTokens 超过 tokenBudget 时置 true */
  budgetExceeded?: boolean;
  /** 保底首条正文已按预算裁剪（返回内容非全文，以 … 结尾）时置 true */
  clipped?: boolean;
  /** 因预算不足被排除的候选条数 */
  skippedByBudget?: number;
  /** 观察源事实回捞因独立预算不足而丢弃尾部时置 true */
  sourceFactsTruncated?: boolean;
  /** v1.94.0 因 speaker/tags 过滤在候选期被剔除的命中条数（未过滤时不返回） */
  filterDropped?: number;
}

export interface RecallReq {
  bankId: string;
  query: string;
  tokenBudget?: number;
  /** 默认 false（直出 RRF 结果，链路秒级）；开启后经 LLM listwise 重排，耗时增加数秒到数十秒 */
  rerank?: boolean;
  /** 重排后剪除未被 LLM 返回的候选（默认 true，仅重排开启时生效） */
  prune?: boolean;
  /** 近似重复候选去重（控制台默认 true；openapi 通道默认 false，需显式传入） */
  dedup?: boolean;
  /** 过滤已被观察吸收的原始事实（默认 false） */
  preferObservations?: boolean;
  /** v1.43.0 限定参与召回的记忆网络（对齐官方 types）；缺省全部。在各检索通道出口过滤后再融合，被排除网络不占候选名额 */
  networks?: MemoryNetworkType[];
  /** v1.43.0 观察条目回捞其 source_ids 指向的源事实（对齐官方 include_source_facts，默认 false） */
  includeSourceFacts?: boolean;
  /** 源事实回捞的独立 token 预算（默认 2000，不占主 tokenBudget；超出丢弃尾部源事实） */
  sourceFactsTokenBudget?: number;
  /** v1.94.0 只返回这些说话人的记忆（多选取并集；缺省不过滤） */
  speakers?: Speaker[];
  /** v1.94.0 只看带这些标签的记忆（多值 AND；元素支持 `前缀:*` 通配） */
  tags?: string[];
}

/** OpenAPI 无人值守通道：网关按静态路径鉴权（不支持路径参数），agentId 随请求体携带，bankId 由其推导 */
export type OpenApiRetainReq = Omit<RetainReq, 'bankId'> & { agentId: string };
export type OpenApiRecallReq = Omit<RecallReq, 'bankId'> & { agentId: string };

export interface RecallResponse {
  items: MemoryItem[];
  trace: RecallTrace;
}

export interface ReflectCitation {
  id: string;
  network: MemoryNetworkType;
  content: string;
  /** v1.46.0 证据下钻：降级占位条目的原文引用 id，可用 content-ref 接口取回全文（非降级为空） */
  refId?: string | null;
}

/** v1.46.0 心智模型 dry-run：跑真实刷新管线但不落库（answer/history/水位均不写） */
export interface MentalModelDryRunResult {
  modelId: string;
  bankId: string;
  question: string;
  currentAnswer: string;
  candidateAnswer: string;
  /** 水位后新增记忆数（仅供展示，dry-run 不受增量阈值限制） */
  newMemoryCount: number;
  /** 是否产生变更（候选答案与当前答案不同） */
  changed: boolean;
}

/** v1.46.0 提取预览（官方 dry-run-extract 对应实现）：只提取不落库，不写审计/不动幂等键 */
export interface ExtractPreviewReq {
  bankId: string;
  content: string;
}

export interface ExtractPreviewFact {
  content: string;
  occurredAt: string | null;
  /** v1.47.0 跨期事件区间终点（单点事件为空） */
  occurredEnd: string | null;
  datePrecision: string | null;
  entities: string[];
  causedBy: string[];
  /** v1.94.0 模型回传的来源说话人（未标注为 null，写入侧另有区间兜底） */
  speaker: string | null;
}

export interface ExtractPreviewResult {
  bankId: string;
  chunks: number;
  /** 二分后仍失败的子块数（真实写入时这些块会降级原文存储） */
  degradedChunks: number;
  facts: ExtractPreviewFact[];
  experiences: string[];
  entities: string[];
  relations: { src: string; dst: string; relation: string }[];
  /** 提取器给出的事件时间（未解析出为空串） */
  occurredAt: string;
  durationMs: number;
}

/** 反思结构化修订操作（LLM 判定、服务端校验后应用） */
export interface ReflectDeltaOp {
  op: 'invalidate_memory' | 'revise_mental_model';
  /** invalidate_memory：被撤回的记忆条目 id */
  targetId: string;
  /** invalidate_memory：world_facts / experiences / observations */
  network: string;
  /** revise_mental_model：目标心智模型 id */
  modelId: string;
  /** revise_mental_model：修订后的完整答案 */
  revisedAnswer: string;
  reason: string;
}

export interface ReflectResult {
  answer: string;
  confidence: number;
  citations: ReflectCitation[];
  /** writeBack=true 时写回 observations 的新观察 id */
  writtenObservationId: string | null;
  /** 本次推理产生的结构化修订操作 */
  deltaOps: ReflectDeltaOp[];
  /** applyRevisions=true 时实际应用成功的操作数 */
  appliedOps: number;
}

export interface ReflectReq {
  bankId: string;
  query: string;
  writeBack?: boolean;
  /** true 时把反思摘要推送平台消息给当前用户 */
  notify?: boolean;
  /** true 时应用 LLM 判定的结构化修订（撤回过时记忆 / 更新心智模型答案） */
  applyRevisions?: boolean;
}

/** 撤回时留存的端点边描述符（v1.23.0，含四族全部端点边） */
export interface ArchivedLinkDescriptor {
  srcId: string;
  dstId: string;
  srcNetwork: string;
  dstNetwork: string;
  linkType: string;
  family: string;
  relation: string | null;
  weight: number;
  validFrom: string | null;
}

/** 已撤回记忆（invalidated_memory_units 存档） */
export interface InvalidatedMemoryUnit {
  id: string;
  bankId: string;
  /** world_facts / experiences / observations */
  sourceTable: string;
  sourceId: string;
  content: string;
  /** duplicate / stale / reflect_revision */
  reason: string;
  detail: string | null;
  /** 撤回时该记忆全部端点边（还原时重建）；旧存档行为空数组 */
  causalLinks: ArchivedLinkDescriptor[];
  /** 是否可还原：preimage 非空且未还原过 */
  restorable: boolean;
  /** 还原时间 ISO；未还原为 null */
  restoredAt: string | null;
  createdAt: string;
}

/** v1.23.0 causedBy 存量回填统计（小范围：单库单次扫描上限 500 条） */
export interface CausalBackfillResult {
  /** 扫到的 caused_by <> '[]' 事实条数 */
  scanned: number;
  /** 建成的 caused_by 边数（幂等 upsert，含刷新已有边） */
  edges: number;
  /** 解析不到/自环/重复描述被跳过的条数 */
  skipped: number;
}

/** 撤回记忆还原结果 */
export interface RestoreInvalidatedResult {
  restoredId: string;
  /** 按端点存在性守卫实际重建的边数 */
  rebuiltLinks: number;
  /** 端点缺失被丢弃的边数 */
  droppedLinks: number;
}

/** 巩固运行记录 */
export interface ConsolidationRun {
  id: string;
  bankId: string;
  candidates: number;
  merged: number;
  invalidated: number;
  detail: string | null;
  createdAt: string;
}

export interface ConsolidateReq {
  bankId: string;
  /** 本次分诊候选条数上限，默认 40，上限 100 */
  limit?: number;
  /** true：仅分诊上次运行后新增的记忆（周任务增量模式）；默认全量取最早一批 */
  incremental?: boolean;
}

/** 巩固执行结果 */
export interface ConsolidationRunResult {
  runId: string;
  candidates: number;
  /** 重复撤回数 */
  merged: number;
  /** 过时撤回数 */
  invalidated: number;
}

/** 文档导入 */
export interface DocumentJob {
  id: string;
  bankId: string;
  name: string;
  status: DocumentJobStatus;
  chunkCount: number;
  retainedCount: number;
  error: string | null;
  createdAt: string;
}

export interface CreateDocumentReq {
  bankId: string;
  name: string;
  content: string;
}

/** 体量巡检 */
export interface BankUsage {
  bankId: string;
  bankName: string;
  agentName: string | null;
  facts: number;
  experiences: number;
  observations: number;
  mentalModels: number;
  entities: number;
  auditCount: number;
  lastWriteAt: string | null;
}

export interface OpsOverview {
  banks: BankUsage[];
  totals: {
    banks: number;
    facts: number;
    experiences: number;
    observations: number;
    entities: number;
    audits: number;
  };
  /** v1.49.0 技能卡自动生成统计段（全局口径，旧响应可缺省） */
  skillAutogen?: SkillAutogenStats;
}

/** 技能卡自动生成统计（/ops 概览扩展：候选池漏斗 + episode 扫描滞后） */
export interface SkillAutogenStats {
  /** 待评审候选数 */
  candidatesPending: number;
  /** 候选总数（含全部状态） */
  candidatesTotal: number;
  /** 已接受入库数 */
  acceptedTotal: number;
  /** 已驳回数 */
  rejectedTotal: number;
  /** 确定性守卫未通过数 */
  verifyFailedTotal: number;
  /** 未扫描 episode 数（processed_at 为空穷“扫描滞后”） */
  episodesUnprocessed: number;
  /** episode 总数 */
  episodesTotal: number;
}

/** M4 token 与成本计量 */
export const METRIC_PHASES = [
  'extract',
  'observation_integrate',
  'recall_rerank',
  'recall_dedup',
  'reflect',
  'reflect_revise',
  'consolidation_triage',
  'offline_dedup',
  'contradict_judge',
  'mental_model',
  'recall_observe',
  'retain_observe',
  'notify',
  'threshold_skipped',
  'skill_merge',
  'skill_extract',
  'skill_classify',
  'skill_repair',
] as const;
export type MetricPhase = (typeof METRIC_PHASES)[number];

export const METRIC_PHASE_LABELS: Record<MetricPhase, string> = {
  extract: '记忆提取',
  observation_integrate: '观察整合',
  recall_rerank: '召回重排',
  recall_dedup: '召回去重',
  reflect: '反思推理',
  reflect_revise: '反思修订',
  consolidation_triage: '巩固分诊',
  offline_dedup: '离线去重合并',
  contradict_judge: '矛盾判定',
  mental_model: '心智模型刷新',
  recall_observe: '召回观测',
  retain_observe: '写入观测',
  notify: '平台通知',
  threshold_skipped: '门槛跳过',
  skill_merge: '技能卡融合',
  skill_extract: '技能卡抽取',
  skill_classify: '技能卡归并决策',
  skill_repair: '技能卡修复',
};

export interface MetricsPhaseRow {
  phase: MetricPhase;
  calls: number;
  promptTokens: number;
  completionTokens: number;
  /** 平均单次耗时（毫秒） */
  avgDurationMs: number;
  /** 耗时中位数（毫秒，percentile_cont）；均值会被长尾掩盖，分位数才反映真实体验 */
  p50DurationMs: number;
  /** 耗时 95 分位（毫秒） */
  p95DurationMs: number;
  failures: number;
  /** 其中属平台计费受限（额度用尽）的次数，区别于模型故障 */
  rateLimited: number;
}

/** 异步写入队列健康度（在途 = processing + extracting） */
export interface RetainQueueHealth {
  /** 在途行总数 */
  inflight: number;
  /** 已受理待排空 */
  processing: number;
  /** 正在提取 */
  extracting: number;
  /** 最老在途行的龄（毫秒，按 _updated_at 判龄，与回收同源）；无在途时为 0 */
  oldestAgeMs: number;
  /** 龄超 10 分钟的滞留行数（与 reclaimStaleExtracting 阈值同口径） */
  stale: number;
}

export interface MetricsOverview {
  /** 统计窗口天数 */
  days: number;
  phases: MetricsPhaseRow[];
  totals: {
    calls: number;
    promptTokens: number;
    completionTokens: number;
    /** M1 门槛判定跳过的 LLM 调用次数（threshold_skipped 计数） */
    thresholdSkipped: number;
  };
  /** 窗口内 recall 观测行数 */
  recalls: number;
  /** 窗口内 recall 平均耗时（毫秒） */
  avgRecallMs: number;
  /** 窗口内 recall 耗时中位数（毫秒） */
  p50RecallMs: number;
  /** 窗口内 recall 耗时 95 分位（毫秒） */
  p95RecallMs: number;
  /** 异步写入队列健康度（全局口径，usage_metrics.bank_id 恒空故不按库） */
  retainQueue: RetainQueueHealth;
  /** L1 技能试验统计段（阶段 2 新增） */
  skillTrials: SkillTrialStats;
  /** L5 一致性巡检统计段 */
  contradiction: ContradictionStats;
}

/** L1 技能试验统计（/ops M4 计量扩展） */
export interface SkillTrialStats {
  /** 本自然周 trial 上报条数 */
  weekTrials: number;
  /** 累计试验次数 */
  totalAttempts: number;
  /** 累计通过次数 */
  totalPasses: number;
  /** 卡数按状态分布 */
  statusCounts: Record<SkillCardStatus, number>;
}

/** M2 信念事件（覆盖 / 撤回的不可抵赖记录） */
export const BELIEF_EVENT_TYPES = ['supersede', 'invalidate'] as const;
export type BeliefEventType = (typeof BELIEF_EVENT_TYPES)[number];
export const BELIEF_EVENT_LABELS: Record<BeliefEventType, string> = {
  supersede: '被取代',
  invalidate: '被撤回',
};

export interface BeliefEventItem {
  id: string;
  bankId: string;
  /** 陈述哈希对应的人类可读主题（内容摘要前缀） */
  subject: string;
  eventType: BeliefEventType;
  oldId: string | null;
  oldHash: string | null;
  newId: string | null;
  newHash: string | null;
  /** 被取代时的归一化前像（完整原文），撤回事件为空 */
  preimage: string | null;
  detail: string | null;
  createdAt: string;
}

/** M5 大块内容 offload（content_refs） */
export interface ContentRefView {
  id: string;
  bankId: string;
  refType: string;
  source: string | null;
  charCount: number;
  tokenEstimate: number;
  createdAt: string;
}

export interface ContentRefFulltext extends ContentRefView {
  fulltext: string;
}

/** L1 技能卡（阶段 1 骨架） */
export const SKILL_CARD_STATUSES = ['candidate', 'active', 'archived'] as const;
export type SkillCardStatus = (typeof SKILL_CARD_STATUSES)[number];
export const isSkillCardStatus = (v: string): v is SkillCardStatus =>
  (SKILL_CARD_STATUSES as readonly string[]).includes(v);
export const SKILL_CARD_STATUS_LABELS: Record<SkillCardStatus, string> = {
  candidate: '候选',
  active: '活跃',
  archived: '已归档',
};

export const SKILL_EVENT_TYPES = [
  'created',
  'trial',
  'promoted',
  'archived',
  'rehabbed',
  'thumbs_up',
  'thumbs_down',
  'note',
  'revised',
  'restored',
  'extracted',
  'classified',
  'verified',
  'verify_failed',
  'candidate_rejected',
  'repaired',
  'retired',
  'superseded',
] as const;
export type SkillEventType = (typeof SKILL_EVENT_TYPES)[number];
export const isSkillEventType = (v: string): v is SkillEventType =>
  (SKILL_EVENT_TYPES as readonly string[]).includes(v);
export const SKILL_EVENT_TYPE_LABELS: Record<SkillEventType, string> = {
  created: '创建',
  trial: '试用上报',
  promoted: '晋升活跃',
  archived: '归档',
  rehabbed: '恢复',
  thumbs_up: '点赞',
  thumbs_down: '点踩',
  note: '备注',
  revised: '同名归并',
  restored: '版本还原',
  extracted: '自动抽取',
  classified: '归并决策',
  verified: '校验通过',
  verify_failed: '校验失败',
  candidate_rejected: '候选驳回',
  repaired: '失败修复',
  retired: '退役',
  superseded: '被取代',
};

/** L1 阶段2：trial 上报结果取值 */
export const SKILL_TRIAL_OUTCOMES = ['pass', 'fail'] as const;
export type SkillTrialOutcome = (typeof SKILL_TRIAL_OUTCOMES)[number];
export const isSkillTrialOutcome = (v: string): v is SkillTrialOutcome =>
  (SKILL_TRIAL_OUTCOMES as readonly string[]).includes(v);

/** POST /openapi/memory/agents/{agentId}/skill-trial 请求体 */
export interface OpenApiSkillTrialReq {
  agentId: string;
  skillCardId: string;
  outcome: SkillTrialOutcome;
  note?: string;
  /** ISO8601，缺省取服务端时间；同 agentId+skillCardId+occurredAt 重复上报幂等返回 duplicate */
  occurredAt?: string;
}

/** trial 上报响应（同步处理） */
export interface SkillTrialResult {
  status: 'accepted' | 'duplicate';
  eta: number;
  trialsAttempted: number;
  trialsPassed: number;
  cardStatus: SkillCardStatus;
}

/** 控制台点赞/点踩方向 */
export const SKILL_FEEDBACK_DIRECTIONS = ['up', 'down'] as const;
export type SkillFeedbackDirection = (typeof SKILL_FEEDBACK_DIRECTIONS)[number];

/** 控制台技能卡生命周期操作（点赞/点踩/归档/复健）响应 */
export interface SkillCardActionResult {
  eta: number;
  trialsAttempted: number;
  trialsPassed: number;
  status: SkillCardStatus;
}

export interface SkillCardProcedureStep {
  step: string;
  detail?: string;
}

export interface SkillCardParameter {
  name: string;
  description?: string;
}

export interface SkillCardDecisionGuidance {
  preference: string[];
  antiPattern: string[];
}

/** 技能卡内容历史前像（v1.48.0：归并覆盖/版本还原前留存旧内容，倒序最新在前，限长 20） */
export interface SkillCardHistoryEntry {
  version: number;
  invocationGuide: string | null;
  procedure: SkillCardProcedureStep[];
  parameters: SkillCardParameter[];
  examples: unknown[];
  decisionGuidance: SkillCardDecisionGuidance | null;
  capturedAt: string;
  /**
   * 前像成因：merge=同名归并覆盖前留存 / restore=版本还原前留存 /
   * repair=失败修复改写前留存
   */
  reason: 'merge' | 'restore' | 'repair';
}

/** POST /api/memory/skill-cards/:id/restore 请求体 */
export interface SkillCardRestoreReq {
  bankId: string;
  /** 要还原到的历史版本号（取 contentHistory 条目的 version） */
  version: number;
}

export interface SkillCardRestoreResult {
  skillId: string;
  version: number;
  restoredFrom: number;
}

/** retain 可选 skillCard 载荷（结构化技能卡，跳过通用文本抽取） */
export interface RetainSkillCardReq {
  name: string;
  invocationGuide?: string;
  /** 新卡初始 η（0-1，缺省 0.5）；仅新建生效，同名归并保留旧卡 η 不重置（v1.50.0） */
  eta?: number;
  /** 结构化步骤：字符串数组 / 步骤对象数组 / 对象映射均可，服务端归一 */
  procedure?: unknown;
  /** 参数说明：对象数组 / 字符串数组 / 对象映射均可，服务端归一 */
  parameters?: unknown;
  /** 示例（可选） */
  examples?: unknown[];
  decisionGuidance?: { preference?: string[]; antiPattern?: string[] };
}

/** 控制台技能卡视图（阶段 1 只读） */
export interface SkillCardView {
  id: string;
  bankId: string;
  name: string;
  invocationGuide: string | null;
  procedure: SkillCardProcedureStep[];
  parameters: SkillCardParameter[];
  examples: unknown[];
  decisionGuidance: SkillCardDecisionGuidance | null;
  eta: number;
  trialsAttempted: number;
  trialsPassed: number;
  /**
   * 用户点赞/点踩次数（skill_events 的 thumbs_up / thumbs_down）。
   * 与 trialsAttempted / trialsPassed 是两套口径：trial 是技能被实际调用后上报的结果，
   * 点赞/点踩只按 ±etaDelta 调 η、不计入试验。v1.94.3 前没有这两个数，
   * 「点完赞 η 变了但通过/试验还是 0/0」看起来就像计数坏了。
   */
  feedbackUp?: number;
  feedbackDown?: number;
  status: SkillCardStatus;
  sourceMemoryIds: string[];
  version: number;
  contentHistory: SkillCardHistoryEntry[];
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** v1.49.0 自动生成扩展字段（旧卡缺省为空） */
  trigger?: string[];
  context?: SkillCardContext | null;
  io?: SkillCardIo | null;
  preconditions?: string[];
  verification?: SkillVerificationItem[];
  evidence?: SkillCardEvidence | null;
  invalidators?: string[];
  origin?: SkillCardOrigin;
  provenance?: SkillCardProvenance | null;
  supersededBy?: string | null;
}

/** 技能卡来源：人工上报 / 自动生成 / 失败修复 / 同名归并 */
export const SKILL_CARD_ORIGINS = ['manual', 'auto', 'repair', 'merge'] as const;
export type SkillCardOrigin = (typeof SKILL_CARD_ORIGINS)[number];
export const isSkillCardOrigin = (v: string): v is SkillCardOrigin =>
  (SKILL_CARD_ORIGINS as readonly string[]).includes(v);
export const SKILL_CARD_ORIGIN_LABELS: Record<SkillCardOrigin, string> = {
  manual: '人工上报',
  auto: '自动生成',
  repair: '失败修复',
  merge: '同名归并',
};

export interface SkillCardContext {
  project?: string;
  tools?: string[];
  env?: string;
  tags?: string[];
}

export interface SkillCardIo {
  inputs?: { name: string; type?: string; required?: boolean }[];
  outputs?: { name: string; type?: string }[];
}

export interface SkillVerificationItem {
  type: string;
  content?: string;
}

export interface SkillCardEvidence {
  memoryIds?: string[];
  episodeIds?: string[];
  toolWhitelist?: string[];
  support?: number;
  gain?: number;
}

export interface SkillCardProvenance {
  candidateId?: string;
  classifier?: { action: string; reason: string };
  repairCount?: number;
  rediscovery?: number;
}

/** 技能卡结构化草稿（抽取/修复产物，候选池 draft_json 同构） */
export interface SkillCardDraft {
  name: string;
  trigger: string[];
  steps: { step: string; detail?: string; tool?: string; onFail?: string }[];
  parameters: { name: string; description?: string }[];
  examples: string[];
  preconditions: string[];
  preference: string[];
  antiPattern: string[];
  verification: SkillVerificationItem[];
  invalidators: string[];
}

/** 任务轨迹单步 */
export interface TaskEpisodeStep {
  obs: string;
  action: string;
  tool?: string;
  ok?: boolean;
  detail?: string;
}

export const EPISODE_OUTCOMES = ['success', 'failure', 'unknown'] as const;
export type EpisodeOutcome = (typeof EPISODE_OUTCOMES)[number];
export const isEpisodeOutcome = (v: string): v is EpisodeOutcome =>
  (EPISODE_OUTCOMES as readonly string[]).includes(v);

export interface EpisodeReward {
  goalAchievement?: number;
  processQuality?: number;
  userSatisfaction?: number;
}

/** POST /openapi/memory/agents/{agentId}/episodes 请求体 */
export interface OpenApiEpisodeIngestReq {
  agentId: string;
  taskId?: string;
  goal: string;
  outcome: EpisodeOutcome;
  steps: TaskEpisodeStep[];
  reward?: EpisodeReward;
  occurredAt?: string;
}

export interface EpisodeIngestResult {
  episodeId: string;
  /** accepted=新入库 / duplicate=同 taskId 幂等命中 / rejected=准入门拒收（原因见 reason） */
  status: 'accepted' | 'duplicate' | 'rejected';
  reason?: string;
}

/** 候选池状态 */
export const SKILL_CANDIDATE_STATUSES = [
  'pending',
  'accepted',
  'rejected',
  'merged',
  'superseded',
  'verify_failed',
] as const;
export type SkillCandidateStatus = (typeof SKILL_CANDIDATE_STATUSES)[number];
export const isSkillCandidateStatus = (v: string): v is SkillCandidateStatus =>
  (SKILL_CANDIDATE_STATUSES as readonly string[]).includes(v);
export const SKILL_CANDIDATE_STATUS_LABELS: Record<SkillCandidateStatus, string> = {
  pending: '待评审',
  accepted: '已入库',
  rejected: '已驳回',
  merged: '已归并',
  superseded: '已取代旧卡',
  verify_failed: '校验未过',
};

/** 分类器四值决策 */
export const SKILL_CLASSIFIER_ACTIONS = ['create', 'merge', 'supersede', 'ignore'] as const;
export type SkillClassifierAction = (typeof SKILL_CLASSIFIER_ACTIONS)[number];
export const isSkillClassifierAction = (v: string): v is SkillClassifierAction =>
  (SKILL_CLASSIFIER_ACTIONS as readonly string[]).includes(v);

export interface SkillClassifierVerdict {
  action: SkillClassifierAction;
  reason: string;
  similarCardIds?: string[];
  similarity?: number;
  support: number;
  gain: number;
  targetId?: string;
}

export interface SkillVerifierResult {
  toolCoverage: number;
  resonance: number;
  structural: boolean;
  refsAlive: boolean;
  passed: boolean;
  failReason?: string;
}

export interface SkillCandidateEvidence {
  memoryIds: string[];
  episodeIds: string[];
  toolWhitelist: string[];
}

export interface SkillCandidateView {
  id: string;
  bankId: string;
  status: SkillCandidateStatus;
  name: string;
  fingerprint: string;
  draft: SkillCardDraft;
  classifier: SkillClassifierVerdict;
  verifier: SkillVerifierResult | null;
  evidence: SkillCandidateEvidence;
  rejectReason: string | null;
  skillId: string | null;
  decidedAt: string | null;
  createdAt: string;
}

/** POST /api/memory/skill-candidates/:id/reject 请求体 */
export interface SkillCandidateRejectReq {
  bankId: string;
  reason: string;
}

/** POST /api/memory/skill-candidates/:id/accept|merge 请求体 */
export interface SkillCandidateDecideReq {
  bankId: string;
  /** merge 时必填：归并目标卡 id */
  targetSkillId?: string;
}

export interface SkillCandidateDecideResult {
  candidateId: string;
  status: SkillCandidateStatus;
  skillId: string | null;
}

/** 技能卡事件（审计时间线，阶段 1 只产生 created） */
export interface SkillEventItem {
  id: string;
  skillId: string;
  eventType: SkillEventType;
  payload: Record<string, unknown>;
  createdAt: string;
}

/** L5 矛盾对裁决状态：pending 待裁决 / keep_a 保留 A / keep_b 保留 B / dismissed 判定并非矛盾 */
export const CONTRADICTION_PAIR_STATUSES = [
  'pending',
  'keep_a',
  'keep_b',
  'dismissed',
] as const;
export type ContradictionPairStatus = (typeof CONTRADICTION_PAIR_STATUSES)[number];
export const isContradictionPairStatus = (
  v: string,
): v is ContradictionPairStatus =>
  (CONTRADICTION_PAIR_STATUSES as readonly string[]).includes(v);
export const CONTRADICTION_PAIR_STATUS_LABELS: Record<
  ContradictionPairStatus,
  string
> = {
  pending: '待裁决',
  keep_a: '保留 A',
  keep_b: '保留 B',
  dismissed: '非矛盾',
};

/** L5 矛盾对列表项（双方摘录为落库时快照，源记忆删除后仍可读） */
export interface ContradictionPairView {
  id: string;
  bankId: string;
  sideAId: string;
  sideANetwork: string;
  sideBId: string;
  sideBNetwork: string;
  sideAExcerpt: string;
  sideBExcerpt: string;
  llmReason: string | null;
  status: ContradictionPairStatus;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

/** L5 巡检运行结果（预筛→LLM 判定→落库的成本路径全计数） */
export interface ContradictionRunResult {
  bankId: string;
  /** 候选池条数（窗口内同库事实） */
  candidatePool: number;
  /** 预筛送 LLM 的对数 */
  pairsPrescreened: number;
  /** LLM 实际判定的对数 */
  pairsJudged: number;
  /** 判定为 contradiction 并落库的对数（含重复跳过） */
  contradictionsFound: number;
  /** 候选池不足，跳过 LLM */
  skipped: boolean;
  /** 超时跳过 */
  timedOut?: boolean;
}

/** L5 人工裁决动作：keep_a/keep_b 写 belief_events supersede；dismiss 只标记 */
export const CONTRADICTION_ACTIONS = ['keep_a', 'keep_b', 'dismiss'] as const;
export type ContradictionAction = (typeof CONTRADICTION_ACTIONS)[number];
export const isContradictionAction = (v: string): v is ContradictionAction =>
  (CONTRADICTION_ACTIONS as readonly string[]).includes(v);

/** POST /api/memory/contradictions/:id/resolve 请求体 */
export interface ContradictionResolveReq {
  bankId: string;
  action: ContradictionAction;
}

/** 裁决结果：返回新状态与被取代侧（keep_* 时） */
export interface ContradictionResolveResult {
  id: string;
  status: ContradictionPairStatus;
  /** keep_a 时为 B 侧 id，keep_b 时为 A 侧 id，dismiss 为空 */
  supersededId: string | null;
}

/** L5 巡检统计（/ops 计量概览扩展） */
export interface ContradictionStats {
  /** 待裁决对数（全库） */
  pending: number;
  /** 本自然周新发现的矛盾对数 */
  weekFound: number;
  /** 累计已裁决数（keep_a + keep_b + dismissed） */
  resolved: number;
}

/** 通用分页响应 */
/** 来源变更历史事件类型：写入 / 巩固运行 / 撤回存档 */
export type SourceTimelineEventType =
  | 'retain'
  | 'consolidation'
  | 'invalidated';

export interface SourceTimelineEvent {
  type: SourceTimelineEventType;
  /** 事件时间（ISO 字符串） */
  at: string;
  title: string;
  detail: string | null;
}

export interface SourceTimelineSummary {
  /** 该来源写入总次数 */
  retains: number;
  /** 降级原文整存次数 */
  degraded: number;
  /** 在途（processing + extracting）次数 */
  inFlight: number;
  /** 该库巩固运行次数 */
  consolidations: number;
  /** 该库撤回存档条数 */
  invalidated: number;
}

export interface SourceTimelineResponse {
  source: string;
  /** 按时间倒序的事件流 */
  events: SourceTimelineEvent[];
  summary: SourceTimelineSummary;
}

export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ListQuery {
  bankId?: string;
  page?: number;
  pageSize?: number;
  keyword?: string;
  /** v1.94.0 按说话人筛选（缺省不过滤） */
  speaker?: string;
}

/** 一键导出分类：profile=库档案配置 / networks=记忆网络 / graph=实体关系网 / skills=技能卡与试验 */
export const BANK_EXPORT_SECTIONS = [
  'profile',
  'networks',
  'graph',
  'skills',
] as const;
export type BankExportSection = (typeof BANK_EXPORT_SECTIONS)[number];
export const isBankExportSection = (v: string): v is BankExportSection =>
  (BANK_EXPORT_SECTIONS as readonly string[]).includes(v);

export interface BankExportCounts {
  worldFacts: number;
  experiences: number;
  observations: number;
  mentalModels: number;
  entities: number;
  relations: number;
  skillCards: number;
  skillEvents: number;
  contentRefs: number;
}

/** 降级原文整存条目（M5 content_refs，随 networks 分类导出供导入还原 refId） */
export interface BankExportContentRef {
  id: string;
  refType: string;
  source: string | null;
  fulltext: string;
  charCount: number;
  createdAt: string;
  /** v1.94.0 说话人归属（老导出文件缺省 = 未标注） */
  speaker?: Speaker | null;
  /** v1.94.0 标签（老导出文件缺省 = 空数组） */
  tags?: string[];
  /** v1.94.0 写入时的自由上下文 */
  context?: string | null;
}

/** 整库一键导出聚合响应（仅勾选的分类出现在载荷中，未勾选分类计数为 0） */
export interface BankExportResponse {
  exportedAt: string;
  bank: MemoryBank;
  sections: BankExportSection[];
  counts: BankExportCounts;
  networks?: {
    worldFacts: WorldFact[];
    experiences: Experience[];
    observations: Observation[];
    mentalModels: MentalModel[];
    /** v1.34.0 起携带降级原文全文；旧版导出文件可缺省，导入时降级行原文不可还原 */
    contentRefs?: BankExportContentRef[];
  };
  graph?: { entities: EntityListItem[]; relations: RelationEdge[] };
  skills?: { cards: SkillCardView[]; events: SkillEventItem[] };
}

/**
 * 整库导入：从导出 JSON 恢复为新记忆库（不覆盖既有库）。
 * id 由 IdRemap 统一重分配并同步改写库内引用（sourceIds/sourceMemoryIds/skillId/refId）；
 * 发生/创建时间照导出发文件保留。
 */
export interface BankImportReq {
  /** 新库名称（缺省用导出文件中的库名） */
  name?: string;
  data: BankExportResponse;
}

export interface BankImportResult {
  bank: MemoryBank;
  imported: BankExportCounts;
}

/** MCP 通道（v1.41.0）：memory_banks 返回的库列表精简项，只含选库所需字段 */
export interface McpBankItem {
  id: string;
  name: string;
  background: string;
  isShared: boolean;
  agentCount: number;
}

/** MCP 通道：memory_recall 返回的精简记忆条目（白名单裁剪，不含 trace） */
export interface McpRecallItem {
  id: string;
  network: MemoryNetworkType;
  content: string;
  sourceRef: string | null;
  occurredAt: string | null;
  createdAt?: string;
  entities: string[];
  category?: 'skill';
  eta?: number;
  status?: SkillCardStatus;
  skillCardId?: string;
  lowRelevance?: boolean;
  supersededBy?: string | null;
  /** M5 降级原文引用 id，非空时用 memory_get(mode=fulltext) 取回全文 */
  refId?: string | null;
  /** v1.94.0 说话人归属（未标注为 null） */
  speaker?: Speaker | null;
  /** v1.94.0 标签 */
  tags?: string[];
  /** v1.94.0 写入时的自由上下文 */
  context?: string | null;
  /** v1.43.0 includeSourceFacts：观察条目回捞的源事实（独立 token 预算，不占主预算） */
  sourceFacts?: McpSourceFact[];
}

/** MCP 通道（v1.43.0）：观察回捞的源事实精简项（对齐官方 include_source_facts） */
export interface McpSourceFact {
  id: string;
  content: string;
  occurredAt: string | null;
}

/** MCP 通道：memory_recall 工具返回（截断标记在前，token 预算截断时透出） */
export interface McpRecallResult {
  truncated: boolean;
  usedTokens: number;
  tokenBudget: number;
  items: McpRecallItem[];
}

/** MCP 通道（v1.42.0）：memory_list 返回的浏览条目（按入库时间倒序，非语义排序） */
export interface McpListItem {
  id: string;
  network: MemoryNetworkType;
  content: string;
  occurredAt: string | null;
  createdAt: string;
  entities: string[];
  /** M5 降级原文引用 id，非空时用 memory_get(mode=fulltext) 取回全文 */
  refId?: string | null;
}

/** MCP 通道：memory_list 工具返回（传统分页） */
export interface McpListResult {
  total: number;
  page: number;
  pageSize: number;
  items: McpListItem[];
}

/** MCP 通道：memory_get(mode=summary) 返回的记忆条目详情（v1.43.0 补齐各网络专属字段） */
export interface McpMemoryDetail {
  id: string;
  network: MemoryNetworkType;
  content: string;
  occurredAt: string | null;
  createdAt: string;
  entities: string[];
  refId?: string | null;
  /** 观察专属：吸收的源记忆 id（用 memory_get 逐条取原文） */
  sourceIds?: string[];
  /** 观察专属：置信度 0-1 */
  confidence?: number;
  /** 观察专属：佐证次数 */
  proofCount?: number;
  /** 事实专属：写入来源标识 */
  source?: string;
  /** 事实专属：导致该事实的原因描述列表 */
  causedBy?: string[];
  /** 经验专属：产生该经验的智能体标识 */
  agent?: string;
}

/** MCP 通道：memory_get(mode=fulltext) 返回的降级原文（超长时截断并置 truncated） */
export interface McpMemoryFulltext {
  refId: string;
  charCount: number;
  truncated: boolean;
  fulltext: string;
}

/** MCP 通道：memory_reflect 引用条目 */
export interface McpReflectCitation {
  id: string;
  network: MemoryNetworkType;
  content: string;
}

/** MCP 通道：memory_reflect 返回（只读推理，不写回不修订；无证据时 confidence=0） */
export interface McpReflectResult {
  answer: string;
  confidence: number;
  citations: McpReflectCitation[];
}

/** MCP 通道：memory_mental_models 返回的心智模型元数据（v1.43.0 对齐官方：列表不回全文，全文用 memory_get_mental_model） */
export interface McpMentalModelItem {
  id: string;
  question: string;
  /** 当前答案字符数；0 表示尚未刷新，全文用 memory_get_mental_model 取 */
  answerChars: number;
  refreshedAt: string | null;
  createdAt: string;
}

/** MCP 通道：memory_mental_models 工具返回（传统分页） */
export interface McpMentalModelsResult {
  total: number;
  page: number;
  pageSize: number;
  items: McpMentalModelItem[];
}

/** MCP 通道：memory_get 返回（v1.44.0 补契约，UI 取回降级原文与 server 共用） */
export interface McpGetResult {
  detail: McpMemoryDetail | null;
  fulltext: McpMemoryFulltext | null;
}

/** MCP 通道（v1.43.0）：心智模型覆盖前历史条目 */
export interface McpModelHistoryEntry {
  answer: string;
  refreshedAt: string | null;
  capturedAt: string;
}

/** MCP 通道：memory_get_mental_model 返回（对齐官方 list 元数据 / get 全文分层） */
export interface McpMentalModelDetail {
  id: string;
  question: string;
  answer: string;
  refreshedAt: string | null;
  createdAt: string;
  /** 覆盖前历史（倒序，最多 20 条）；includeHistory=false 时为空数组 */
  history: McpModelHistoryEntry[];
}

/** MCP 通道：memory_entities 返回的实体项 */
export interface McpEntityItem {
  id: string;
  name: string;
  aliases: string[];
  refCount: number;
}

/** MCP 通道：memory_entities 返回的实体关系边 */
export interface McpEntityRelation {
  src: string;
  relation: string;
  dst: string;
  relationType: string | null;
}

/** MCP 通道：memory_entities 返回（实体分页 + 可选一跳关系） */
export interface McpEntitiesResult {
  total: number;
  page: number;
  pageSize: number;
  items: McpEntityItem[];
  /** includeRelations=true 时返回当页实体为端点的关系边（上限 100） */
  relations: McpEntityRelation[];
  /** 关系边因上限截断 */
  relationsTruncated: boolean;
}

/** MCP 通道：memory_skill_cards 返回的技能卡项（列表不含 procedure 正文，详情用 memory_get_skill_card） */
export interface McpSkillCardItem {
  id: string;
  name: string;
  eta: number;
  status: SkillCardStatus;
  trialsAttempted: number;
  trialsPassed: number;
  version: number;
  lastUsedAt: string | null;
  createdAt: string;
}

/** MCP 通道：memory_skill_cards 返回（分页 + 三态计数） */
export interface McpSkillCardsResult {
  total: number;
  page: number;
  pageSize: number;
  statusCounts: Record<SkillCardStatus, number>;
  items: McpSkillCardItem[];
}

/** MCP 通道：memory_get_skill_card 返回的技能卡全文（含步骤/参数/决策指引） */
export interface McpSkillCardDetail extends McpSkillCardItem {
  invocationGuide: string | null;
  procedure: SkillCardProcedureStep[];
  parameters: SkillCardParameter[];
  decisionGuidance: SkillCardDecisionGuidance | null;
  sourceMemoryIds: string[];
}

/** MCP 通道：memory_skill_events 返回的事件项 */
export interface McpSkillEventItem {
  id: string;
  eventType: SkillEventType;
  payload: Record<string, unknown>;
  createdAt: string;
}

/** MCP 通道：memory_skill_events 返回（分页） */
export interface McpSkillEventsResult {
  total: number;
  page: number;
  pageSize: number;
  items: McpSkillEventItem[];
}

/** MCP 通道：memory_bank_stats 四族链接计数 */
export interface McpFamilyCount {
  family: string;
  count: number;
}

/** MCP 通道：memory_bank_stats 返回（对齐官方 get_bank_stats：先给规模与链接概览再决定钻取） */
export interface McpBankStatsResult {
  bankId: string;
  name: string;
  worldFactCount: number;
  experienceCount: number;
  observationCount: number;
  mentalModelCount: number;
  entityCount: number;
  skillCardCount: number;
  /** 记忆间链接四族计数（memory_links） */
  linksByFamily: McpFamilyCount[];
  /** 实体关系总数（relations） */
  relationCount: number;
  /** 记忆级链接覆盖率百分比（0-100） */
  coverage: number;
}

/** 三网络近 N 天新增计数的单日桶（无写入的天补 0） */
export interface DailyMemoryStatsDay {
  /** YYYY-MM-DD，Asia/Shanghai */
  date: string;
  worldFacts: number;
  experiences: number;
  observations: number;
}

/** 三网络近 N 天新增计数（连续 days 天，升序，末项为今天） */
export interface DailyMemoryStats {
  days: DailyMemoryStatsDay[];
  total: { worldFacts: number; experiences: number; observations: number };
}

/** 总览页治理待办计数（全局为跨库合计，库内为单库口径） */
export interface OverviewGovernance {
  /** L5 待裁决矛盾对（status=pending） */
  contradictionsPending: number;
  /** 未还原的失效记忆单元（restored_at 为空） */
  invalidatedActive: number;
  /** 降级写入审计（status=degraded） */
  degradedAudits: number;
  /** 失败写入审计（status=failed） */
  failedAudits: number;
}

/** 全局总览（控制台唯一跨库视角，GET /api/memory/overview/global） */
export interface GlobalOverview {
  totals: {
    banks: number;
    agents: number;
    worldFacts: number;
    experiences: number;
    observations: number;
    mentalModels: number;
    entities: number;
    relations: number;
    skillCards: number;
    /** 待评审技能卡候选（status=pending） */
    skillCandidatesPending: number;
    documents: number;
  };
  governance: OverviewGovernance;
  /** 近 N 天三网络新增趋势（跨库聚合，days 缺省 14，上限 30） */
  daily: DailyMemoryStats;
  /** 各库体量行（与 /api/memory/ops/overview 同源） */
  banks: BankUsage[];
  /** 最近写入审计（跨库，createdAt 倒序，最多 8 条） */
  recentAudits: RetainAudit[];
  /** 最近巩固运行（跨库，createdAt 倒序，最多 5 条） */
  recentRuns: ConsolidationRun[];
}

/** 库内总览（跟随顶部库选择器，GET /api/memory/overview/bank） */
export interface BankOverview {
  totals: {
    agents: number;
    worldFacts: number;
    experiences: number;
    observations: number;
    mentalModels: number;
    entities: number;
    relations: number;
    skillCards: number;
    /** 待评审技能卡候选（status=pending） */
    skillCandidatesPending: number;
    documents: number;
  };
  governance: OverviewGovernance;
  /** 近 N 天三网络新增趋势（days 缺省 14，上限 30） */
  daily: DailyMemoryStats;
  /** 最近写入审计（createdAt 倒序，最多 8 条） */
  recentAudits: RetainAudit[];
  /** 最近巩固运行（createdAt 倒序，最多 5 条） */
  recentRuns: ConsolidationRun[];
}

/* ============================================================
 * v1.93.0 缺口补齐契约：接入凭证 / 调用记录 / 统一任务 / 库快照 / 嵌入配置
 * ============================================================ */

export const API_KEY_STATUSES = ['active', 'disabled'] as const;
export type ApiKeyStatus = (typeof API_KEY_STATUSES)[number];
export const API_KEY_STATUS_LABELS: Record<ApiKeyStatus, string> = {
  active: '启用',
  disabled: '已禁用',
};

/** 控制台签发的接入凭证；明文只在签发响回一次，列表只给前缀 */
export interface ApiKeyRecord {
  id: string;
  label: string;
  /** 绑定的智能体（与 bankId 同源，便于按库过滤） */
  agentId: string | null;
  agentName: string | null;
  bankId: string | null;
  /** 形如 sk-abc…，不可反推明文 */
  prefix: string;
  status: ApiKeyStatus;
  lastUsedAt: string | null;
  createdAt: string;
  /** 最近 24 小时调用次数（来自 api_call_logs） */
  calls24h: number;
}

export interface CreateApiKeyReq {
  agentId: string;
  label: string;
}

export interface CreateApiKeyResult {
  record: ApiKeyRecord;
  /** 仅此次响应包含明文，关掉就取不回来 */
  plaintext: string;
}

export interface ApiKeyListResponse {
  items: ApiKeyRecord[];
  /** 该写法的道路：env / platform 表示尚未启用库内签发 */
  managedBy: 'database' | 'env';
}

export const API_CHANNELS = ['openapi', 'mcp', 'console', 'other'] as const;
export type ApiChannel = (typeof API_CHANNELS)[number];
export const API_CHANNEL_LABELS: Record<ApiChannel, string> = {
  openapi: 'OpenAPI',
  mcp: 'MCP',
  console: '控制台',
  other: '其他',
};

/** 通道调用记录：每次调用一行，不记正文与密钥 */
export interface ApiCallLog {
  id: string;
  agentId: string | null;
  agentName: string | null;
  bankId: string | null;
  channel: ApiChannel;
  operation: string;
  status: string;
  latencyMs: number;
  keyPrefix: string | null;
  detail: string | null;
  createdAt: string;
}

export interface ApiCallLogQuery {
  bankId: string;
  agentId?: string;
  channel?: ApiChannel;
  page?: number;
  pageSize?: number;
}

export interface ApiCallLogList {
  items: ApiCallLog[];
  total: number;
  page: number;
  pageSize: number;
  /** 按通道聚合的窗口内计数 */
  byChannel: Record<string, number>;
}

export const OPERATION_KINDS = [
  'retain',
  'consolidate',
  'link_build',
  'document',
] as const;
export type OperationKind = (typeof OPERATION_KINDS)[number];
export const OPERATION_KIND_LABELS: Record<OperationKind, string> = {
  retain: '写入提取',
  consolidate: '巩固分诊',
  link_build: '建边',
  document: '文档导入',
};

export const OPERATION_STATUSES = [
  'queued',
  'running',
  'completed',
  'failed',
  'cancelled',
] as const;
export type OperationStatus = (typeof OPERATION_STATUSES)[number];
export const OPERATION_STATUS_LABELS: Record<OperationStatus, string> = {
  queued: '排队中',
  running: '运行中',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
};

/** 任务中心统一行：四类任务同构，cancel / retry 由各服务真实执行 */
export interface OperationTask {
  id: string;
  kind: OperationKind;
  bankId: string;
  bankName: string;
  title: string;
  status: OperationStatus;
  startedAt: string;
  endedAt: string | null;
  detail: string;
  itemsDone: number;
  itemsTotal: number;
  cancellable: boolean;
  retryable: boolean;
}

export interface OperationTaskQuery {
  bankId?: string;
  kind?: OperationKind;
  status?: OperationStatus;
  pageSize?: number;
}

export interface OperationTaskList {
  items: OperationTask[];
  total: number;
}

export interface OperationActionReq {
  kind: OperationKind;
  id: string;
  bankId: string;
}

export interface OperationActionResult {
  kind: OperationKind;
  id: string;
  status: OperationStatus;
  /** 服务端实际做了什么，用于页面回显（不能只说「操作成功」） */
  note: string;
}

/** 清空记忆前自动落的快照；库删掉后快照仍在（故意不设外键） */
export interface BankSnapshotRecord {
  id: string;
  bankId: string;
  reason: string;
  counts: Record<string, number>;
  createdAt: string;
  restoredBankId: string | null;
}

export interface ClearBankResult {
  snapshotId: string;
  /** 各类被删行数；键是全表名 */
  deleted: Record<string, number>;
}

export interface RestoreBankSnapshotResult {
  bankId: string;
  bankName: string;
  imported: number;
}

export type EmbeddingConfigSource = 'bank' | 'env' | 'platform';

export interface BankEmbeddingConfig {
  bankId: string;
  /** 库级覆盖模型名；null = 继承环境变量 / 平台 */
  model: string | null;
  effectiveModel: string;
  source: EmbeddingConfigSource;
  /** 当前生效向量维度（未知时为 null） */
  dims: number | null;
  /** 能否在线改模型名：托管形态为 false（模型固定在 DB 函数） */
  modelEditable: boolean;
  /** 维度恒不可在线改，原因写在这里 */
  dimsReason: string;
}

export interface UpdateBankEmbeddingReq {
  model: string | null;
}

export interface UpdateBankEmbeddingResult {
  config: BankEmbeddingConfig;
  /** 改模型后是否需要重生成向量 */
  reindexRequired: boolean;
  note: string;
}

/** 审计筛选：时间窗 + 通道（由 source 前缀派生） */
export interface AuditChannelFilter {
  channel: ApiChannel | 'all';
  from: string | null;
  to: string | null;
}

/* ==========================================================================
 * v1.96.0 常驻小画布 + 窗口小账本 + 可验证进化账本
 * 借鉴 cortico-self-mem（SELF.md 画布 / 窗口账本 / 引用溯源）与
 * cortico-self-evo（预注册账本 / 回放消融 / 自动回滚 / 红线保护）。
 * ========================================================================== */

/** 常驻画布修订动作（rollback 只由还原接口写入） */
export const CANVAS_ACTIONS = ['promote', 'rewrite', 'evict', 'rollback'] as const;
export type CanvasAction = (typeof CANVAS_ACTIONS)[number];
export const isCanvasAction = (value: string): value is CanvasAction =>
  (CANVAS_ACTIONS as readonly string[]).includes(value);
export const CANVAS_ACTION_LABELS: Record<CanvasAction, string> = {
  promote: '晋升',
  rewrite: '改写',
  evict: '退居冷库',
  rollback: '版本还原',
};

/** 画布写入动作（不含 rollback） */
export const CANVAS_PATCH_ACTIONS = ['promote', 'rewrite', 'evict'] as const;
export type CanvasPatchAction = (typeof CANVAS_PATCH_ACTIONS)[number];
export const isCanvasPatchAction = (value: string): value is CanvasPatchAction =>
  (CANVAS_PATCH_ACTIONS as readonly string[]).includes(value);

/** 单库常驻小画布视图（SELF 画布） */
export interface CanvasView {
  bankId: string;
  content: string;
  /** 当前内容版本；0 = 尚未写入过 */
  revision: number;
  usedChars: number;
  maxChars: number;
  updatedAt: string | null;
}

/** 画布修订记录（前像 + 快照，可按 revision 还原） */
export interface CanvasRevisionItem {
  id: string;
  revision: number;
  action: CanvasAction;
  section: string | null;
  previousText: string | null;
  newText: string | null;
  reason: string | null;
  sourceRef: string | null;
  refs: string[];
  unverifiedRefs: string[];
  operationId: string | null;
  createdAt: string;
}

export interface CanvasHistoryResult {
  items: CanvasRevisionItem[];
  total: number;
  maxChars: number;
}

/** POST /api/memory/canvas/patch 请求体 */
export interface CanvasPatchReq {
  bankId: string;
  action: CanvasPatchAction;
  /** 目标小节标题（promote 用；缺省追加到画布末尾） */
  heading?: string;
  /** rewrite / evict 的原文片段（必须唯一命中） */
  oldText?: string;
  /** promote / rewrite 的新文本 */
  newText?: string;
  reason?: string;
  /** 引用来源（mem:<uuid> / skill:<uuid>）；未验证会带 [unverified:…] 徽标 */
  sourceRef?: string;
  /** evict 时保留的指针行 */
  leavePointer?: string;
  /** 幂等键；同一库重放返回原结果 */
  operationId?: string;
}

export interface CanvasPatchResult {
  action: CanvasAction;
  revision: number;
  usedChars: number;
  maxChars: number;
  remainingChars: number;
  refs: string[];
  unverifiedRefs: string[];
  replayed: boolean;
}

export interface CanvasRollbackReq {
  bankId: string;
  revision: number;
  reason?: string;
}

export interface CanvasRollbackResult {
  revision: number;
  rolledBackTo: number;
  usedChars: number;
  maxChars: number;
}

/** 窗口小账本修订模式（rollback 只由还原接口写入） */
export const LEDGER_MODES = ['set', 'append', 'replace', 'rollback'] as const;
export type LedgerMode = (typeof LEDGER_MODES)[number];
export const isLedgerMode = (value: string): value is LedgerMode =>
  (LEDGER_MODES as readonly string[]).includes(value);
export const LEDGER_MODE_LABELS: Record<LedgerMode, string> = {
  set: '覆盖小节',
  append: '追加',
  replace: '替换片段',
  rollback: '版本还原',
};
export const LEDGER_PATCH_MODES = ['set', 'append', 'replace'] as const;
export type LedgerPatchMode = (typeof LEDGER_PATCH_MODES)[number];
export const isLedgerPatchMode = (value: string): value is LedgerPatchMode =>
  (LEDGER_PATCH_MODES as readonly string[]).includes(value);

/** 窗口小账本视图（windowKey 缺省 default） */
export interface LedgerView {
  bankId: string;
  windowKey: string;
  content: string;
  revision: number;
  usedChars: number;
  maxChars: number;
  updatedAt: string | null;
}

export interface LedgerListItem {
  windowKey: string;
  revision: number;
  usedChars: number;
  maxChars: number;
  updatedAt: string | null;
}

export interface LedgerListResult {
  items: LedgerListItem[];
}

export interface LedgerRevisionItem {
  id: string;
  revision: number;
  mode: LedgerMode;
  section: string | null;
  summary: string | null;
  reason: string | null;
  commandId: string | null;
  createdAt: string;
}

export interface LedgerHistoryResult {
  items: LedgerRevisionItem[];
  total: number;
  maxChars: number;
}

/** POST /api/memory/ledger 请求体（set/append/replace 三种模式） */
export interface LedgerPatchReq {
  bankId: string;
  windowKey?: string;
  mode: LedgerPatchMode;
  /** mode=set 的小节标题 */
  section?: string;
  /** mode=replace 的旧片段（空或 '*' = 整体覆盖） */
  oldText?: string;
  newText: string;
  summary?: string;
  reason?: string;
  /** 乐观锁：必须等于当前 revision，否则 409 */
  expectedVersion?: number;
  /** 幂等键：同窗口重放返回原回执 */
  commandId?: string;
}

export interface LedgerPatchResult {
  bankId: string;
  windowKey: string;
  mode: LedgerPatchMode;
  revision: number;
  previousRevision: number;
  content: string;
  usedChars: number;
  maxChars: number;
  remainingChars: number;
  changed: boolean;
  replayed: boolean;
}

export interface LedgerRollbackReq {
  bankId: string;
  windowKey?: string;
  revision: number;
  reason?: string;
}

export interface LedgerRollbackResult {
  bankId: string;
  windowKey: string;
  revision: number;
  rolledBackTo: number;
  content: string;
  usedChars: number;
  maxChars: number;
}

/** 技能卡进化试验状态 */
export const EVOLUTION_TRIAL_STATUSES = [
  'registered',
  'accepted',
  'rejected',
  'rolled_back',
] as const;
export type EvolutionTrialStatus =
  (typeof EVOLUTION_TRIAL_STATUSES)[number];
export const isEvolutionTrialStatus = (
  value: string,
): value is EvolutionTrialStatus =>
  (EVOLUTION_TRIAL_STATUSES as readonly string[]).includes(value);
export const EVOLUTION_TRIAL_STATUS_LABELS: Record<
  EvolutionTrialStatus,
  string
> = {
  registered: '已预注册',
  accepted: '已接受',
  rejected: '已拒绝',
  rolled_back: '已回滚',
};

/** 进化动作：退役卡片（archive）/ 还原历史内容版本（restore_version） */
export const EVOLUTION_ACTIONS = ['archive', 'restore_version'] as const;
export type EvolutionAction = (typeof EVOLUTION_ACTIONS)[number];
export const isEvolutionAction = (
  value: string,
): value is EvolutionAction =>
  (EVOLUTION_ACTIONS as readonly string[]).includes(value);
export const EVOLUTION_ACTION_LABELS: Record<EvolutionAction, string> = {
  archive: '退役卡片',
  restore_version: '还原历史版本',
};

export interface EvolutionTrialView {
  id: string;
  bankId: string;
  proposalId: string;
  category: string;
  targetType: 'skill_card';
  targetId: string;
  /** 关联技能卡名称（仅列表/详情回显；卡被删后为 null） */
  targetName: string | null;
  action: EvolutionAction;
  status: EvolutionTrialStatus;
  baselineHash: string;
  candidateHash: string;
  baselineSnapshot: Record<string, unknown>;
  candidateSnapshot: Record<string, unknown>;
  prediction: Record<string, unknown>;
  rollbackThresholds: Record<string, unknown>;
  guardrails: Record<string, unknown>;
  measuredDelta: Record<string, unknown>;
  decisionReasons: string[];
  evaluatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EvolutionTrialListResult extends PageResult<EvolutionTrialView> {}

export interface EvolutionRollbackThresholds {
  maxEtaDrop?: number;
  minNewTrials?: number;
  minPassRate?: number;
  maxTokenIncrease?: number;
}

export interface EvolutionRegisterReq {
  bankId: string;
  /** 目标技能卡 id */
  targetId: string;
  action: EvolutionAction;
  /** action=restore_version 时必填：要还原到的 contentHistory 版本号 */
  version?: number;
  proposalId?: string;
  category?: string;
  /** 可证伪预测（如 minTrials / maxEta / minTokenReductionPct） */
  prediction?: Record<string, unknown>;
  rollbackThresholds?: EvolutionRollbackThresholds;
}

export interface EvolutionEvaluateReq {
  bankId: string;
}

export interface EvolutionRollbackReq {
  bankId: string;
  reason?: string;
}

export interface EvolutionAblationCard {
  skillCardId: string;
  name: string;
  status: SkillCardStatus;
  origin: SkillCardOrigin;
  eta: number;
  trialsAttempted: number;
  trialsPassed: number;
  estTokens: number;
  salvageHits: number;
  salvagePer1kTok: number;
  protectedRedline: boolean;
  verdict: 'keep' | 'retire_candidate' | 'protected_redline';
  verdictReason: string;
}

export interface EvolutionAblationReport {
  bankId: string;
  generatedAt: string;
  cards: EvolutionAblationCard[];
  totals: {
    cards: number;
    retireCandidates: number;
    protectedCards: number;
    estTokens: number;
  };
}
