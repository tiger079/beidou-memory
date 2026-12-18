export default {
  title: '记忆控制台',
  description: '一个智能体一个记忆库：统一查看记忆体量、治理待办与写入审计。',
  accessAction: '接入面',
  loadFailed: '全局总览加载失败。',
  kpi: {
    banks: {
      label: '记忆库',
      hint: '{{count}} 个智能体 · 一智能体一库',
    },
    memoryTotal: {
      label: '记忆总量',
      hint: '事实 {{facts}} · 经验 {{experiences}} · 观察 {{observations}} · 心智 {{models}}',
    },
    entities: {
      label: '实体',
      hint: '关系 {{relations}} 条 · {{documents}} 份文档',
    },
    skillCards: {
      label: '技能卡',
      hint: '{{count}} 张候选待评审',
    },
  },
  trend: {
    title: '近 14 天新增趋势',
    caption: '跨库聚合',
  },
  noBanks: {
    title: '还没有智能体与记忆库',
    description:
      '注册第一个智能体后会自动创建并绑定一个记忆库，记忆体量、治理待办与写入审计随后出现在这里。',
  },
  agentsTable: {
    title: '智能体与记忆库',
    description: '每行展示智能体状态、唯一记忆库、记忆量与最近写入',
    allAgents: '全部智能体',
    empty: '还没有智能体：注册后自动建库，列表会在这里出现。',
    columns: {
      agent: '智能体',
      status: '状态',
      bank: '记忆库',
      memory: '记忆量',
      entities: '实体',
      lastActivity: '最近活动',
    },
    status: {
      active: '运行中',
      pending: '待启用',
      disabled: '已停用',
    },
    unknownBank: '库名不可用',
  },
  governance: {
    title: '治理待办',
    action: '处理',
    items: {
      contradictionsPending: '待裁决矛盾',
      invalidatedActive: '失效记忆',
      degradedWrites: '降级 / 失败写入',
      skillCandidates: '技能卡候选',
    },
  },
  system: {
    title: '系统口径',
    networks: '记忆网络',
    networksValue: '事实 / 经验 / 观察',
    mentalModels: '心智模型',
    documents: '文档导入',
    recentWrite: '最近写入',
  },
  whereToLook: {
    title: '去哪里看',
    agents: '智能体与接入',
    entities: '实体星座',
    operations: '任务中心',
    audit: '写入审计',
    governance: '治理',
  },
};
