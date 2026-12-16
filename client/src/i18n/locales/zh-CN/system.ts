export default {
  about: {
    title: '关于北斗',
    description: '知识如星，彼此相连',
    tagline: '知识如星，彼此相连。',
    positioningLabel: '定位',
    positioningBody:
      '单颗星没有方位，连成星座才能定位；单条记忆不构成认知，连成网络才能导航。北斗把事实、经验、观察与心智模型连成记忆网络，供智能体跨会话长期使用。',
    mcpTitle: 'MCP 接入',
    mcpBody:
      '接入方式（OpenAPI 通道 / MCP 通道）以接入卡为准：在智能体管理里注册智能体，即可领取含连接串与字段规范的接入卡。',
    mcpAction: '前往智能体管理',
    aboutProject: '关于本项目',
    devLabel: '开发',
    licenseLabel: '许可',
    licenseValue: 'MIT（https://github.com/tiger079/beidou-memory）',
    thirdPartyLabel: '第三方',
    thirdParty:
      '@modelcontextprotocol/sdk（MIT）、Phosphor Icons 的 ph-graph（MIT）。全文见仓根 THIRD-PARTY-NOTICES.md。',
  },
  versionNotes: {
    title: '版本说明',
    description: '每次迭代的升级档案：改了什么、为什么、对应入口',
    expandAria: '展开版本 {{version}} {{title}} 的详细说明',
    historicalNote: '历史版本说明以中文撰写',
  },
  setupEntry: {
    statusLoadFailed: '无法读取安装状态',
    statusReadFailedTitle: '读取安装状态失败',
    redirecting: '已完成初始化，正在打开部署体检…',
  },
  setupFix: {
    title: '确认执行「{{action}}」',
    warning: '此操作会改结构、不可回滚，请确认已备份；大表上可能耗时数分钟。',
    prompt: '请输入动作名以继续：',
    mismatch: '与动作名不一致，无法提交',
    confirm: '确认执行',
    busy: '提交中…',
    failed: '修复动作启动失败，请稍后重试',
  },
  setupHosted: {
    title: '托管形态无此功能',
    body: '部署体检只在自部署构建注册，`/api/setup/*` 在托管形态不存在（404）。 托管的库结构与索引由平台维护，不需要本地体检与修复。',
  },
};
