export default {
  title: '一致性巡检',
  description:
    'L5 矛盾对检测：预筛同库相近事实对，经 LLM 判定互相矛盾后落库待裁决。裁决只写信念账本，不删除、不修改任何记忆。',
  status: {
    all: '全部状态',
    pending: '待裁决',
    keep_a: '保留 A',
    keep_b: '保留 B',
    dismissed: '非矛盾',
  },
  statusFilterAria: '状态筛选',
  total: '共 {{count}} 对',
  scan: '触发巡检',
  scanning: '巡检中…',
  loadFailed: '矛盾对列表加载失败，请稍后重试',
  emptyTitle: '暂无矛盾对',
  emptyHint: '该库尚未发现互相矛盾的记忆，可点击「触发巡检」重新扫描',
  columns: {
    pair: 'A / B 陈述对照',
    reason: '判定理由',
    resolvedAt: '裁决时间',
  },
  resolved: '已裁决',
  network: {
    world_facts: '客观事实',
    experiences: '自身经历',
    observations: '观察',
  },
  scanSuccess: '巡检完成：候选池 {{pool}} 对，送判定 {{prescreened}} 对，新增矛盾对 {{found}}',
  scanSuccessSkipped:
    '巡检完成（候选不足或均已入库，跳过 LLM）：候选池 {{pool}} 对，送判定 {{prescreened}} 对，新增矛盾对 {{found}}',
  scanSuccessTimeout:
    '巡检完成（超时截断）：候选池 {{pool}} 对，送判定 {{prescreened}} 对，新增矛盾对 {{found}}',
  scanSuccessSkippedTimeout:
    '巡检完成（候选不足或均已入库，跳过 LLM）（超时截断）：候选池 {{pool}} 对，送判定 {{prescreened}} 对，新增矛盾对 {{found}}',
  scanFailed: '矛盾巡检触发失败，请稍后重试',
  resolveSuccess: '裁决完成：{{status}}',
  resolveFailed: '裁决失败，请稍后重试',
  viewBelief: '查看信念账本',
  dialog: {
    title: '确认裁决',
    description:
      '裁决只写信念账本，不删除、不修改任何记忆；被取代一方将在召回中标记为已取代。',
    replaced: '将被取代（{{side}}）',
    confirm: '确认裁决',
  },
};
