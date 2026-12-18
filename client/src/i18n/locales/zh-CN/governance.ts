export default {
  title: '治理',
  description:
    '{{bank}}的巩固、巡检、矛盾裁决与实体合并；切换顶部记忆库可处理其它库。',
  currentBank: '当前库',
  retry: '重试',
  overviewLoadFailed: '全局总览加载失败。',
  summary: {
    pendingContradictions: '待裁决矛盾',
    pendingContradictionsHint: 'pending 矛盾对',
    invalidated: '失效记忆',
    invalidatedHint: '未还原的存档条目',
    degradedOrFailed: '降级或失败写入',
    degradedOrFailedHint: '降级 {{degraded}} · 失败 {{failed}}',
    degradedOrFailedFallback: '写入审计异常行',
    skillCandidates: '技能卡候选',
    skillCandidatesHint: '待评审 pending 候选',
  },
  noBank: {
    title: '还没有记忆库，治理暂时没有对象',
    description:
      '巩固分诊、一致性巡检、矛盾裁决与实体合并都按库执行：接入第一个智能体后会自动建库，四个治理页签随后可用。',
  },
  tabs: {
    consolidation: '巩固分诊',
    scan: '一致性巡检',
    resolve: '矛盾裁决',
    merge: '实体合并',
  },
  contradictionStatus: {
    pending: '待裁决',
    keep_a: '保留 A',
    keep_b: '保留 B',
    dismissed: '非矛盾',
  },
  consolidation: {
    invalidatedCount: '失效记忆 {{total}}',
    openInBank: '进入库内巩固分诊',
    run: '运行巩固',
    running: '巩固中…',
    success: '巩固完成：候选 {{candidates}}，合并 {{merged}}，撤回 {{invalidated}}。',
    failed: '巩固运行失败，请稍后重试。',
    runsLoadFailed: '巩固运行记录加载失败。',
    empty:
      '这个库还没有巩固运行记录。首次运行后，候选数、合并数与撤回数会显示在这里。',
    runRow: '候选 {{candidates}} · 合并 {{merged}} · 撤回 {{invalidated}}',
  },
  scan: {
    description:
      '对 90 天窗口内的事实做相似预筛，再交给模型判定是否互相冲突。巡检只新增候选，不删除、不改写记忆。',
    viewAll: '查看全部',
    run: '立即巡检',
    running: '巡检中…',
    skipped: '巡检跳过：候选池不足，先积累更多事实再运行。',
    success: '巡检完成：预筛 {{prescreened}} 对，判定 {{judged}} 对，发现矛盾 {{found}} 对。',
    failed: '巡检失败，请稍后重试。',
    pairsLoadFailed: '矛盾对加载失败。',
    summary: '当前库共 {{total}} 对记录，其中待裁决见「矛盾裁决」页签。',
  },
  resolve: {
    success: '裁决已保存：保留侧写入信念账本，另一侧标记为被取代。',
    failed: '裁决失败，请稍后重试。',
    pendingLoadFailed: '待裁决矛盾加载失败。',
    empty: '当前没有待裁决的矛盾对。可先在「一致性巡检」页签运行一次巡检。',
    reason: '模型理由：{{reason}}',
    keepA: '保留 A',
    keepB: '保留 B',
    dismiss: '不是矛盾',
    viewCompare: '查看对照',
  },
  merge: {
    description:
      '写入期只做精确匹配，变体簇需要人工核验后合并；合并会改写关系端点与记忆实体标注。',
    openWorkbench: '进入实体合并工作台',
    previewLoadFailed: '实体合并候选加载失败。',
    empty: '当前没有待处理的合并簇。',
    clusterRow: '{{variants}} 变体 · {{rows}} 行',
  },
};
