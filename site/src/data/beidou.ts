export interface BeidouMetric {
  value: string;
  label: string;
  note: string;
}

export interface BeidouPositionCard {
  index: string;
  title: string;
  bullets: string[];
}

export interface BeidouBank {
  agent: string;
  bank: string;
}

export interface ArchLayer {
  id: string;
  name: string;
  en: string;
  question: string;
  summary: string;
  failure: string;
  items: string[];
  detailTitle?: string;
  details?: string[];
  note?: string;
}

export interface PainPoint {
  title: string;
  description: string;
  scene: string;
}

export interface RagRow {
  capability: string;
  window: string;
  vector: string;
  rag: string;
  ours: string;
}

export interface CompareRow {
  dimension: string;
  strength: 'solid' | 'partial';
  mem0: string;
  zep: string;
  letta: string;
  langmem: string;
  ossRef: string;
  ours: string;
}

export interface WriteStep {
  index: string;
  title: string;
  description: string;
}

export interface WriteLayer {
  name: string;
  en: string;
  sample: string;
}

export interface RecallLane {
  name: string;
  en: string;
  hint: string;
  gray?: boolean;
}

export interface RecallStage {
  index: string;
  title: string;
  description: string;
}

export interface StarNode {
  id: string;
  label: string;
  x: number;
  y: number;
  category: 'core' | 'env' | 'skill';
  radius: number;
  dx: number;
  dy: number;
}

export interface StarEdge {
  from: string;
  to: string;
  path: string;
}

export interface ReflectCase {
  before: number;
  after: number;
  title: string;
  caption: string;
}

export interface SecurityClaim {
  value: string;
  title: string;
  description: string;
  tag: string;
}

export interface AccessStep {
  index: string;
  title: string;
  description: string;
  commands?: string[];
}

export interface DataMetric {
  value: string;
  label: string;
  note: string;
}

export interface TableGroup {
  name: string;
  count: number;
  items: string[];
}

export interface TimelineItem {
  date: string;
  title: string;
  description: string;
}

export interface AdopterPoint {
  title: string;
  description: string;
}

export interface Differentiator {
  index: string;
  title: string;
  line: string;
  detail: string;
  tag: '成立' | '部分成立';
}

export const OPEN_SOURCE_REPO =
  'https://github.com/tiger079/beidou-memory';
export const OPEN_SOURCE_IMAGE = 'ghcr.io/tiger079/beidou-memory';

export const HERO_DATA_NOTE =
  '真实使用案例 · 防火墙日志分析专家 · 数据截至 2026-11-28';
export const HERO_BUILD_META =
  '开源 MIT · github.com/tiger079/beidou-memory';

export const capabilityPills = [
  'MIT 开源',
  'Docker 自部署',
  'MCP + REST 双接入',
  '一智能体一库',
  '任意 OpenAI 兼容端点',
  '适合不能出网的内网',
] as const;

export const differentiators: Differentiator[] = [
  {
    index: '01',
    title: '六路召回',
    line: '不是一条路，是六条',
    detail:
      '关键词 / 实体图谱 / 时序 / 向量 / 全文 / 链接扩散六路并行，RRF(k=60) 融合后再可选大模型重排。',
    tag: '成立',
  },
  {
    index: '02',
    title: '技能卡',
    line: '经验变成可复用资产',
    detail:
      '可靠性分 η：0.5 起、0.75 过、0.25 败；三态退役 + 试验上报，不是只有 procedural memory 概念。',
    tag: '成立',
  },
  {
    index: '03',
    title: '信念账本',
    line: '矛盾不静默覆盖',
    detail:
      '矛盾自检 → 人工裁决 → 只记账不改原行；前像、哈希与时间戳可追溯、可还原。',
    tag: '成立',
  },
  {
    index: '04',
    title: '一智能体一库',
    line: '多智能体各自隔离',
    detail:
      '库级隔离 + 凭证签发 / 吊销 + 逐次写入审计；跨库请求在网关层被拒，控制器再校验归属。',
    tag: '成立',
  },
  {
    index: '05',
    title: '同源双形态',
    line: '自部署自带原生 MCP',
    detail:
      '同一份代码，托管与自部署同源；原生 MCP 端点 + REST，接任何 OpenAI 兼容端点（含 Ollama / vLLM）。',
    tag: '成立',
  },
  {
    index: '06',
    title: '中文优先',
    line: '中文不是翻译过来的',
    detail:
      '写入侧自建中文分词与二元组，检索侧 BM25 与中文短语可命中；跨语言检索未验证。',
    tag: '部分成立',
  },
  {
    index: '07',
    title: '链接扩散',
    line: '第六路，但不绑架主链路',
    detail:
      '图扩作为融合中的一路，带 500ms 硬超时降级为空命中，其余五路照常返回。',
    tag: '部分成立',
  },
  {
    index: '08',
    title: '极简自部署',
    line: '一个 Postgres + 一个 app',
    detail:
      'PostgreSQL(pgvector) + Node 22 + Docker Compose；数据与凭证留在自己的内网，适合不能出网的场景。',
    tag: '成立',
  },
];

export const heroMetrics: BeidouMetric[] = [
  { value: '万级', label: '事实', note: '累计写入 · 去重后' },
  { value: '8,359', label: '实体', note: '含别名与合并留痕' },
  { value: '11,588', label: '关系', note: '受控谓语双轴分类' },
];

export const positionCards: BeidouPositionCard[] = [
  {
    index: '01',
    title: '定位',
    bullets: [
      '开源 MIT · 企业级 · 多智能体长期记忆层',
      '给每个智能体一份可检索、可演化、可审计的长期记忆',
      '按记忆库隔离，一智能体一库',
    ],
  },
  {
    index: '02',
    title: '路线渊源',
    bullets: [
      '源自真实运维场景：防火墙运维与多智能体协作中的长期记忆需求',
      '四层架构自主设计：接入 — 服务 — 治理 — 存储',
      'PostgreSQL + pgvector / Node 22 / Docker Compose；托管与自部署同源，实测持续演进',
    ],
  },
];

export const POSITION_FOOT =
  '开源 MIT · 自部署与托管同源。可信度的锚点是实测数据与真实使用案例。';

export const positionBanks: BeidouBank[] = [
  { agent: '智能体 01', bank: 'Bank 01' },
  { agent: '智能体 02', bank: 'Bank 02' },
  { agent: '智能体 03', bank: 'Bank 03' },
];

export const ARCH_LAYERS: ArchLayer[] = [
  {
    id: 'L1',
    name: '接入层',
    en: 'ACCESS',
    question: '解决「怎么连」',
    summary:
      'API 连接，凭证鉴权、全程审计、记忆库级隔离，并内置接入验收套件。',
    failure: '凭证失效或跨库调用：网关直接拒绝，请求不会落到记忆库。',
    items: ['API 连接', '凭证鉴权', '全程审计', '记忆库级隔离', '内置验收套件'],
  },
  {
    id: 'L2',
    name: '服务层',
    en: 'SERVICE',
    question: '解决「记忆怎么运转」',
    summary:
      '写入、召回、反思。写入自动归入事实、经验、观察、实体、关系五层。',
    failure: '理解失败：保留原文引用并标记降级，不产生半结构化脏数据。',
    items: ['写入', '召回', '反思'],
    detailTitle: '写入自动归类 · 五层',
    details: ['事实', '经验', '观察', '实体', '关系'],
  },
  {
    id: 'L3',
    name: '治理层',
    en: 'GOVERNANCE',
    question: '解决「记忆如何长期可用」',
    summary:
      '相关度过滤、记忆替代留痕、离线去重、运行计量、大内容外挂存储、矛盾自检六项，外加记忆间链接层。',
    failure: '链接构建超时：该路降级为空命中，其余五路照常返回。',
    items: [
      '相关度过滤',
      '记忆替代留痕',
      '离线去重',
      '运行计量',
      '大内容外挂存储',
      '矛盾自检',
    ],
    note: '记忆链接层 · 逐族构建留痕 · 控制台 /ops 可查',
  },
  {
    id: 'L4',
    name: '存储层',
    en: 'STORAGE',
    question: '解决「边界在哪」',
    summary:
      'Bank 记忆库，一智能体一库。不同智能体的记忆相互隔离，凭证只能访问自己的记忆库。',
    failure: '凭证绑定不符：控制器再校验一次归属，拒绝并留审计。',
    items: ['Bank 记忆库', '一智能体一库'],
  },
];

export const painPoints: PainPoint[] = [
  {
    title: '会话结束即遗忘',
    description: '记忆只活在单次上下文里，跨会话就归零。',
    scene: '上次调通的参数，这次又试三遍',
  },
  {
    title: '上下文不积累',
    description: '历史只能全量塞进提示词，越长越贵、越长越糊。',
    scene: '提示词越堆越长，回答越来越飘',
  },
  {
    title: '经验无法沉淀',
    description: '系统只记录结果，不提炼「怎么做」。',
    scene: '同类问题第 10 次，仍从零开始',
  },
  {
    title: '协作放大问题',
    description: '多个智能体各记一份，互相矛盾，没人知道哪份对。',
    scene: '十个智能体各记一份，听谁的',
  },
];

export const ragRows: RagRow[] = [
  {
    capability: '记住跨会话的事',
    window: '否',
    vector: '存得下但不理解',
    rag: '通常只读文档',
    ours: '是',
  },
  {
    capability: '内容会变化',
    window: '否',
    vector: '覆盖即消失',
    rag: '覆盖即消失',
    ours: '能改写、能失效、留前像',
  },
  {
    capability: '记录「经历」而非「文档」',
    window: '否',
    vector: '需自行设计',
    rag: '以文档为中心',
    ours: '以事实 / 经验 / 观察为中心',
  },
];

export const compareRows: CompareRow[] = [
  {
    dimension: '召回融合',
    strength: 'solid',
    mem0: '以向量为主，可选图',
    zep: '图遍历 + 时序',
    letta: '模型自主读写',
    langmem: '依赖调用方编排',
    ossRef: '多路检索 + 融合',
    ours: '六路 + RRF + 重排',
  },
  {
    dimension: '链接扩散',
    strength: 'partial',
    mem0: '有图存储，未见图扩入融合',
    zep: '有，图是主体',
    letta: '无',
    langmem: '无',
    ossRef: '有实体通道',
    ours: '有，作第六路；500ms 超时降级',
  },
  {
    dimension: '技能沉淀',
    strength: 'solid',
    mem0: '记忆条目',
    zep: '图谱实体',
    letta: '记忆块',
    langmem: '有 procedural 概念',
    ossRef: '观察 / 心智模型',
    ours: '技能卡 + 可靠性分 + 三态退役',
  },
  {
    dimension: '矛盾处理',
    strength: 'solid',
    mem0: '以更新 / 覆盖为主',
    zep: '时序版本',
    letta: '模型自行决定',
    langmem: '无',
    ossRef: '部分',
    ours: '自检 + 人工裁决 + 账本留痕',
  },
  {
    dimension: '隔离与审计',
    strength: 'solid',
    mem0: 'SaaS 多租户',
    zep: '服务化',
    letta: '单实例为主',
    langmem: '无',
    ossRef: '面向单租户部署',
    ours: '一智能体一库 + 逐次审计',
  },
  {
    dimension: '部署形态',
    strength: 'solid',
    mem0: '云服务 / 库',
    zep: '服务',
    letta: '服务',
    langmem: '库',
    ossRef: '服务 / 自托管',
    ours: '托管与自部署同源，自部署自带 MCP',
  },
  {
    dimension: '中文检索',
    strength: 'partial',
    mem0: '公开资料显示以英文分词为主',
    zep: '同上',
    letta: '同上',
    langmem: '同上',
    ossRef: '依存分词器',
    ours: '自建中文分词（词 + 二元组）',
  },
];

export const writeSteps: WriteStep[] = [
  {
    index: '01',
    title: '提交',
    description: '秒级受理，立刻返回受理号，不阻塞智能体主流程。',
  },
  {
    index: '02',
    title: '自动理解',
    description: '抽取事实、经验、实体、关系、时间与因果，数十秒内完成。',
  },
  {
    index: '03',
    title: '结构化入五层',
    description: '自动归类；重复内容识别，不重复记。',
  },
];

export const writeLayers: WriteLayer[] = [
  { name: '事实', en: 'WORLD FACTS', sample: 'F1020 在 11:20 拦截了一次外联' },
  { name: '经验', en: 'EXPERIENCES', sample: '封禁前先核对出口链路与白名单' },
  { name: '观察', en: 'OBSERVATIONS', sample: '同类告警在周一上午更集中' },
  { name: '实体', en: 'ENTITIES', sample: 'F1020 / 出口链路 / 操作表' },
  { name: '关系', en: 'RELATIONS', sample: '封禁流程 → 写入操作表' },
];

export const recallLanes: RecallLane[] = [
  { name: '关键词', en: 'KEYWORD', hint: '明确名词、编号、报错码' },
  { name: '实体图谱', en: 'ENTITY', hint: '跟 X 有关的都算' },
  { name: '时序', en: 'TEMPORAL', hint: '上周那次、这段时间' },
  { name: '向量', en: 'VECTOR', hint: '换了说法也找得到' },
  { name: '全文', en: 'FULLTEXT', hint: '长句、术语密集' },
  {
    name: '记忆链接扩散',
    en: 'LINK GRAPH',
    hint: '顺着线索找一跳',
    gray: true,
  },
];

export const recallStages: RecallStage[] = [
  {
    index: '01',
    title: '排名融合',
    description: 'RRF（k=60），按该路是否还活着归一化，静默的一路不稀释结果。',
  },
  {
    index: '02',
    title: '智能重排',
    description: '大模型按相关度重排；失败自动退回原序并留标记。',
  },
  {
    index: '03',
    title: '裁剪',
    description: '去重、会话多样性、token 预算；默认保留 8 条。',
  },
];

export const recallFacts = [
  'RRF k=60',
  '向量阈值 0.6',
  '相关度门槛 0.35',
  '图扩 500ms 硬超时',
  '默认 8 条',
];

export const starNodes: StarNode[] = [
  {
    id: 'fw',
    label: '防火墙 F1020',
    x: 170,
    y: 170,
    category: 'core',
    radius: 6,
    dx: -58,
    dy: -14,
  },
  {
    id: 'egress',
    label: '出口链路',
    x: 110,
    y: 300,
    category: 'core',
    radius: 5,
    dx: -50,
    dy: 20,
  },
  {
    id: 'opmanager',
    label: 'OpManager',
    x: 300,
    y: 110,
    category: 'core',
    radius: 5,
    dx: 10,
    dy: -14,
  },
  {
    id: 'blockFlow',
    label: '封禁批次流程',
    x: 340,
    y: 250,
    category: 'core',
    radius: 6,
    dx: 10,
    dy: 24,
  },
  {
    id: 'blockTable',
    label: '封禁操作表',
    x: 520,
    y: 170,
    category: 'core',
    radius: 5,
    dx: 10,
    dy: -14,
  },
  {
    id: 'ubuntu',
    label: 'Ubuntu 巡检机',
    x: 490,
    y: 350,
    category: 'env',
    radius: 5,
    dx: 10,
    dy: 24,
  },
  {
    id: 'inspection',
    label: '巡检任务',
    x: 690,
    y: 270,
    category: 'env',
    radius: 5,
    dx: 10,
    dy: -14,
  },
  {
    id: 'envSensor',
    label: '动环温湿度',
    x: 720,
    y: 410,
    category: 'env',
    radius: 5,
    dx: 10,
    dy: 24,
  },
  {
    id: 'ups',
    label: 'UPS 电源',
    x: 540,
    y: 470,
    category: 'env',
    radius: 4.5,
    dx: -42,
    dy: 24,
  },
  {
    id: 'skill',
    label: '技能卡',
    x: 300,
    y: 450,
    category: 'skill',
    radius: 5,
    dx: -38,
    dy: 24,
  },
  {
    id: 'weekly',
    label: '周反思',
    x: 140,
    y: 460,
    category: 'skill',
    radius: 5,
    dx: -36,
    dy: 24,
  },
];

export const starEdges: StarEdge[] = [
  { from: 'fw', to: 'egress', path: 'M170 170 Q120 230 110 300' },
  { from: 'fw', to: 'blockFlow', path: 'M170 170 Q250 190 340 250' },
  { from: 'blockFlow', to: 'opmanager', path: 'M340 250 Q310 160 300 110' },
  { from: 'blockFlow', to: 'blockTable', path: 'M340 250 Q430 190 520 170' },
  { from: 'blockFlow', to: 'ubuntu', path: 'M340 250 Q410 310 490 350' },
  { from: 'ubuntu', to: 'inspection', path: 'M490 350 Q600 300 690 270' },
  { from: 'ubuntu', to: 'envSensor', path: 'M490 350 Q620 390 720 410' },
  { from: 'envSensor', to: 'ups', path: 'M720 410 Q640 460 540 470' },
  { from: 'blockFlow', to: 'skill', path: 'M340 250 Q280 350 300 450' },
  { from: 'skill', to: 'weekly', path: 'M300 450 Q220 470 140 460' },
];

export const reflectCases: ReflectCase[] = [
  {
    before: 60,
    after: 28,
    title: '同类事实归并',
    caption: '60 条同类事实归并为 28 条，信息保留。',
  },
  {
    before: 60,
    after: 4,
    title: '同簇经验归并',
    caption: '60 条同簇经验归并为 4 条，周摘要自动推送。',
  },
];

export const reliabilityMarks = [1, 0.75, 0.5, 0.25, 0];

export const skillRules = [
  '新卡 η = 0.5；首次验证通过 → 0.75，首次失败 → 0.25',
  '满 3 次试验且 η ≥ 0.5 晋升；η < 0.25 归档',
  '30 天无事件自动归档；每次试验上报都留时间线',
];

export const contradictionRules = [
  '自动发现相似但冲突的陈述，交模型三分类',
  '人工选择保留 A / 保留 B / 都保留',
  '矛盾巡检不删除、不降权、不修改原行，只记账与标注',
];

export const securityClaims: SecurityClaim[] = [
  {
    value: '0',
    title: '泄漏',
    description: '写入前敏感扫描，审计只落扫描后摘要，不落明文；AI 产物统一清洗再入库。',
    tag: '服务端自动脱敏',
  },
  {
    value: '0',
    title: '越权',
    description: '所有读写按库过滤，跨库请求在网关层被拒，控制器再校验一次归属。',
    tag: '跨库访问强制拦截',
  },
  {
    value: '1 : 1',
    title: '一智能体一库',
    description: '一智能体一凭证，可显式绑定库；绑定不符即拒。',
    tag: '库级隔离',
  },
];

export const accessSteps: AccessStep[] = [
  {
    index: '01',
    title: '启动并签发凭证',
    description:
      '前置：Linux 主机、Docker Compose v2、4 核 8 GB 以上、一个 OpenAI 兼容端点。克隆仓库并进入目录，改好 deploy/docker/.env 再起容器，最后用容器内的一次性 token 完成 /setup 向导，在控制台「接入」页签发凭证。',
    commands: [
      'git clone https://github.com/tiger079/beidou-memory.git beidou && cd beidou',
      'cp deploy/docker/env.example deploy/docker/.env',
      'docker compose -f deploy/docker/docker-compose.yml pull app',
      'docker compose -f deploy/docker/docker-compose.yml up -d --no-build',
      'docker exec "$(docker compose -f deploy/docker/docker-compose.yml ps -q app)" cat /app/config/setup-token',
    ],
  },
  {
    index: '02',
    title: '配 MCP',
    description:
      '把控制台签发的 MCP 地址与凭证写入 Claude Code、Codex、Cursor 或 Trae。',
  },
  {
    index: '03',
    title: '调 memory_recall 验证',
    description: '让助手调用 memory_recall 查一条已知记忆，返回结果即接入成功。',
  },
];

export const agentAccessPrompt =
  '帮我给当前 AI 助手接入北斗记忆：https://raw.githubusercontent.com/tiger079/beidou-memory/main/docs/connect-with-agent.md';

export const agentAccessPromptNote =
  '仓库已开源：github.com/tiger079/beidou-memory（MIT）';

export const accessCodeLines = [
  { code: 'POST /v1/retain  { bank, content }', comment: '写入，秒级受理' },
  { code: 'POST /v1/recall  { bank, query, top_k: 8 }', comment: '六路召回' },
  { code: 'GET  /v1/weekly  { bank }', comment: '周摘要' },
  { code: '或直连 MCP：retain / recall / reflect', comment: '同一份能力' },
];

export const dataMetrics: DataMetric[] = [
  { value: '万级', label: '事实记忆', note: '单库为主，真实使用而非压测' },
  { value: '8,359', label: '实体', note: '含别名与合并决策留痕' },
  { value: '11,588', label: '关系', note: '受控谓语双轴分类' },
  { value: '23', label: '业务表', note: '另有 2 张迁移记录表不计入' },
  { value: '6', label: '召回通道', note: '含链接扩散（按库灰度）' },
  { value: '4', label: '链接族', note: '时序 / 语义 / 实体 / 因果' },
];

export const qualityMetrics: DataMetric[] = [
  { value: '0.5 → 0.75', label: '技能可靠性', note: '首个技能，经实战验证晋升' },
  { value: '60 → 28 / 60 → 4', label: '周反思归并', note: '实测案例，零内容丢失' },
  { value: '中 / 英', label: '双语覆盖', note: '控制台 + 六步向导 + 开场动画' },
];

export const tableGroups: TableGroup[] = [
  { name: '记忆网络', count: 4, items: ['事实', '经验', '观察', '心智模型'] },
  { name: '实体与关系', count: 2, items: ['实体', '关系'] },
  { name: '技能与经验', count: 4, items: ['技能卡', '技能事件', '技能候选', '任务轨迹'] },
  {
    name: '审计与计量',
    count: 5,
    items: ['写入审计', '用量计量', '信念账本', '原文外挂', '文档导入'],
  },
  {
    name: '治理与运行',
    count: 6,
    items: ['记忆链接', '链接构建', '巩固运行', '矛盾对', '撤回存档', '实体合并'],
  },
  { name: '库与接入', count: 2, items: ['记忆库', '接入方'] },
];

export const timeline: TimelineItem[] = [
  {
    date: '10 月中旬',
    title: '诞生',
    description: '五层记忆网络与写入 / 召回 / 反思跑通，首个真实智能体接入。',
  },
  {
    date: '11 月初',
    title: '深化',
    description: '链接层四族边、六路召回成形，治理六项上线。',
  },
  {
    date: '11 月中下旬',
    title: '收紧',
    description: '技能卡可靠性闭环、矛盾裁决留痕、安全与审计加固。',
  },
  {
    date: '12 月',
    title: 'v1.95.0',
    description: '开源仓库与预构建镜像发布；控制台、安装向导与开场动画支持中英双语。',
  },
];

export const adopterPoints: AdopterPoint[] = [
  {
    title: '经验有积累',
    description: '已积累数千条结构化记忆，覆盖事实、经验、观察等类型。',
  },
  {
    title: '任务即唤起',
    description: '接到新任务，自动带出封禁规范与监控清理机制，不用从头学起。',
  },
  {
    title: '越用越精',
    description: '每周自动反思归并，记忆持续瘦身，质量持续提升。',
  },
];

export const FINAL_CTA_TITLE = '让下一个智能体，从记住开始。';
export const FINAL_CTA_DESC =
  '开源 MIT，自部署与托管同源；拉取镜像、跑安装向导、在控制台自己签发凭证。接入只走 API 连接，库级隔离与脱敏默认强制。';
