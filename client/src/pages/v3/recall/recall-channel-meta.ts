import type { RecallChannel } from '@shared/api.interface';

export const RECALL_CHANNEL_ORDER: RecallChannel[] = [
  'keyword',
  'entity',
  'time',
  'vector',
  'bm25',
  'graph',
];

export const CHANNEL_LABELS: Record<RecallChannel, string> = {
  keyword: '关键词',
  entity: '实体',
  time: '时间',
  vector: '向量',
  bm25: 'BM25',
  graph: '图扩散',
};

export const CHANNEL_DESCRIPTIONS: Record<RecallChannel, string> = {
  keyword: '原词与分词命中，兜住明确术语',
  entity: '按设备、系统、人员等实体及一跳关系扩展',
  time: '按发生时间与陈述时间窗口过滤',
  vector: '用 embedding 找语义相近的记忆',
  bm25: '中文分词后的全文相关度',
  graph: '从强命中沿记忆链接向外扩散',
};
