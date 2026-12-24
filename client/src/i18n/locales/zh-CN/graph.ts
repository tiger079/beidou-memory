export default {
  titleMemories: '记忆星座图',
  titleEntities: '关系星座图',
  captionEntities: '力导向布局，实体关系默认按引用热度取前 {{limit}} 条，每个节点最多 {{perNode}} 条；可切换全量',
  caption: '力导向布局，全库关系按引用热度取前 300 对，实体由关系端点聚合',
  captionExtra: '技能卡保底入图并连来源记忆，设备类保底 50 席，四网络记忆各取前 60 条',
  counts: {
    entities: '实体 {{count}}',
    relations: '关系 {{count}}',
    memories: '记忆 {{count}}',
  },
  legend: {
    entity: '实体',
    skill: '技能卡',
  },
  edges: {
    showAll: '显示全部边（{{count}}）',
    showLimited: '只看前 {{count}} 条',
  },
  emptyEntities: '该库暂无实体关系',
  emptyMemories: '该库暂无记忆，可先在文档导入或通过 retain 写入',
  loadFailed: '星座图数据加载失败，请稍后重试',
  aria: {
    zoomIn: '放大',
    zoomOut: '缩小',
    resetView: '重置视图',
  },
  tooltip: {
    relation: '关系：{{relation}}',
    refCount: '引用次数 {{count}}',
    skillPrefix: '技能卡 · ',
  },
};
