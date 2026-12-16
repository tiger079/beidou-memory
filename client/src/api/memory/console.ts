import { axiosForBackend } from '@client/src/platform/http';
import { assertNotForbidden } from './http-guard';
import type {
  ApiChannel,
  BankExportResponse,
  BankExportSection,
  BeliefEventItem,
  ConsolidateReq,
  ConsolidationRun,
  ConsolidationRunResult,
  CreateDocumentReq,
  DocumentJob,
  EntityListItem,
  EntityMergePreviewResult,
  EntityMergePreviewCluster,
  EntityMergeReq,
  EntityMergeResult,
  EntityMergeDecisionItem,
  EntityMergeDecisionListResult,
  EntityMergeDecisionStatus,
  EntityMergeDismissReq,
  EntityMergeRestoreResult,
  InvalidatedMemoryUnit,
  RestoreInvalidatedResult,
  LinkBuildMode,
  LinkBuildResponse,
  LinkBuildRun,
  LinkStatsResponse,
  ListQuery,
  MemoryGraphResponse,
  MetricsOverview,
  OpsOverview,
  PageResult,
  RelationEdge,
  RetainAudit,
  SkillCardActionResult,
  SkillCardRestoreResult,
  SkillCardStatus,
  SkillCardView,
  SkillEventItem,
  SourceTimelineResponse,
  ContradictionAction,
  ContradictionPairStatus,
  ContradictionPairView,
  ContradictionResolveResult,
  ContradictionRunResult,
  Bm25BackfillResult,
  CausalBackfillResult,
  ContentRefFulltext,
  ContentRefView,
  EmbeddingBackfillResult,
  EmbeddingRefreshResult,
  EmbeddingTable,
  EntitiesBackfillReq,
  EntitiesBackfillResult,
  ExtractPreviewResult,
  RetryDegradedResult,
  SkillNetworkBackfillResult,
} from '@shared/api.interface';

/** 审计列表额外筛选（v1.93.0）：时间窗 ISO 8601 + 通道；`all` 不传 */
type AuditQuery = ListQuery & {
  status?: string;
  from?: string;
  to?: string;
  channel?: ApiChannel | 'all';
};

function withQuery(base: string, q: AuditQuery): string {
  const params = new URLSearchParams();
  if (q.bankId) params.set('bankId', q.bankId);
  if (q.page) params.set('page', String(q.page));
  if (q.pageSize) params.set('pageSize', String(q.pageSize));
  if (q.keyword) params.set('keyword', q.keyword);
  if (q.status) params.set('status', q.status);
  if (q.from) params.set('from', q.from);
  if (q.to) params.set('to', q.to);
  if (q.channel && q.channel !== 'all') params.set('channel', q.channel);
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export async function listEntities(q: ListQuery): Promise<PageResult<EntityListItem>> {
  const res = await axiosForBackend({ url: withQuery('/api/memory/entities', q), method: 'GET' });
  assertNotForbidden(res);
  return res.data;
}

export async function listRelations(bankId: string): Promise<RelationEdge[]> {
  const res = await axiosForBackend({ url: withQuery('/api/memory/relations', { bankId }), method: 'GET' });
  assertNotForbidden(res);
  return res.data;
}

export async function getMemoryGraph(params: {
  bankId: string;
  withMemories?: boolean;
}): Promise<MemoryGraphResponse> {
  const qs = new URLSearchParams({ bankId: params.bankId });
  if (params.withMemories !== undefined) {
    qs.set('withMemories', String(params.withMemories));
  }
  const res = await axiosForBackend({
    url: `/api/memory/graph?${qs.toString()}`,
    method: 'GET',
  });
  assertNotForbidden(res);
  return res.data;
}

export async function listAudit(q: AuditQuery): Promise<PageResult<RetainAudit>> {
  const res = await axiosForBackend({ url: withQuery('/api/memory/audit', q), method: 'GET' });
  assertNotForbidden(res);
  return res.data;
}

export async function getSourceTimeline(
  bankId: string,
  source: string,
): Promise<SourceTimelineResponse> {
  const res = await axiosForBackend({
    url: `/api/memory/source-timeline?bankId=${encodeURIComponent(bankId)}&source=${encodeURIComponent(source)}`,
    method: 'GET',
  });
  assertNotForbidden(res);
  return res.data;
}

export async function createDocument(req: CreateDocumentReq): Promise<DocumentJob> {
  const res = await axiosForBackend({ url: '/api/memory/documents', method: 'POST', data: req });
  assertNotForbidden(res);
  return res.data;
}

export async function listDocuments(
  bankId: string,
  page?: number,
  pageSize?: number,
): Promise<PageResult<DocumentJob>> {
  const res = await axiosForBackend({
    url: withQuery('/api/memory/documents', { bankId, page, pageSize }),
    method: 'GET',
  });
  assertNotForbidden(res);
  return res.data;
}

export async function getOpsOverview(): Promise<OpsOverview> {
  const res = await axiosForBackend({ url: '/api/memory/ops/overview', method: 'GET' });
  assertNotForbidden(res);
  return res.data;
}

export async function getLinkStats(bankId: string): Promise<LinkStatsResponse> {
  const res = await axiosForBackend({
    url: `/api/memory/link-stats?bankId=${encodeURIComponent(bankId)}`,
    method: 'GET',
  });
  assertNotForbidden(res);
  return res.data;
}

export async function buildLinks(req: {
  bankId: string;
  families?: string[];
  mode?: LinkBuildMode;
  confirmFull?: boolean;
}): Promise<LinkBuildResponse> {
  const res = await axiosForBackend({
    url: '/api/memory/ops/link-build',
    method: 'POST',
    data: {
      bankId: req.bankId,
      families: req.families?.join(','),
      mode: req.mode ?? 'incremental',
      confirmFull: req.confirmFull ?? false,
    },
    timeout: 300000,
  });
  assertNotForbidden(res);
  return res.data;
}

export async function listLinkBuildRuns(
  q: ListQuery,
): Promise<PageResult<LinkBuildRun>> {
  const res = await axiosForBackend({
    url: withQuery('/api/memory/link-build-runs', q),
    method: 'GET',
  });
  assertNotForbidden(res);
  return res.data;
}

export async function consolidateBank(req: ConsolidateReq): Promise<ConsolidationRunResult> {
  const res = await axiosForBackend({
    url: '/api/memory/ops/consolidate',
    method: 'POST',
    data: req,
    timeout: 300000,
  });
  assertNotForbidden(res);
  return res.data;
}

export async function listInvalidated(q: ListQuery): Promise<PageResult<InvalidatedMemoryUnit>> {
  const res = await axiosForBackend({ url: withQuery('/api/memory/invalidated', q), method: 'GET' });
  assertNotForbidden(res);
  return res.data;
}

export async function restoreInvalidated(id: string): Promise<RestoreInvalidatedResult> {
  const res = await axiosForBackend({
    url: `/api/memory/invalidated/${id}/restore`,
    method: 'POST',
  });
  assertNotForbidden(res);
  return res.data;
}

export async function listConsolidationRuns(
  q: ListQuery,
): Promise<PageResult<ConsolidationRun>> {
  const res = await axiosForBackend({ url: withQuery('/api/memory/consolidation-runs', q), method: 'GET' });
  assertNotForbidden(res);
  return res.data;
}

/** M4 token 与成本计量概览（days 统计窗口天数） */
export async function getMetricsOverview(days: number): Promise<MetricsOverview> {
  const res = await axiosForBackend({
    url: `/api/memory-console/ops/metrics?days=${encodeURIComponent(String(days))}`,
    method: 'GET',
  });
  assertNotForbidden(res);
  return res.data;
}

/** M2 信念账本：覆盖 / 撤回事件分页 */
export async function listBeliefEvents(q: ListQuery): Promise<PageResult<BeliefEventItem>> {
  const res = await axiosForBackend({
    url: withQuery('/api/memory-console/belief-events', q),
    method: 'GET',
  });
  assertNotForbidden(res);
  return res.data;
}

/** L1 技能卡：只读列表（状态过滤 + 关键词搜索 + 分页） */
export async function listSkillCards(
  q: ListQuery & { status?: string },
): Promise<PageResult<SkillCardView>> {
  const res = await axiosForBackend({
    url: withQuery('/api/memory/skill-cards', q),
    method: 'GET',
  });
  assertNotForbidden(res);
  return res.data;
}

/** L1 技能卡：各状态计数 */
export async function getSkillCardStatusCounts(
  bankId: string,
): Promise<Record<SkillCardStatus, number>> {
  const res = await axiosForBackend({
    url: `/api/memory/skill-cards/status-counts?bankId=${encodeURIComponent(bankId)}`,
    method: 'GET',
  });
  assertNotForbidden(res);
  return res.data;
}

/** L1 阶段2：点赞/点踩（η ± etaDelta，返回新 η 与状态） */
export async function skillCardFeedback(
  bankId: string,
  skillId: string,
  direction: 'up' | 'down',
): Promise<SkillCardActionResult> {
  const res = await axiosForBackend({
    url: `/api/memory/skill-cards/${encodeURIComponent(skillId)}/feedback`,
    method: 'POST',
    data: { bankId, direction },
  });
  assertNotForbidden(res);
  return res.data;
}

/** L1 阶段2：手工归档 */
export async function skillCardArchive(
  bankId: string,
  skillId: string,
): Promise<SkillCardActionResult> {
  const res = await axiosForBackend({
    url: `/api/memory/skill-cards/${encodeURIComponent(skillId)}/archive`,
    method: 'POST',
    data: { bankId },
  });
  assertNotForbidden(res);
  return res.data;
}

/** L1 阶段2：手工复健（仅 archived 卡） */
export async function skillCardRehab(
  bankId: string,
  skillId: string,
): Promise<SkillCardActionResult> {
  const res = await axiosForBackend({
    url: `/api/memory/skill-cards/${encodeURIComponent(skillId)}/rehab`,
    method: 'POST',
    data: { bankId },
  });
  assertNotForbidden(res);
  return res.data;
}

/** L1 版本历史：一键还原到指定历史版本（服务端版本号 +1 并留存当前内容前像） */
export async function skillCardRestore(
  bankId: string,
  skillId: string,
  version: number,
): Promise<SkillCardRestoreResult> {
  const res = await axiosForBackend({
    url: `/api/memory/skill-cards/${encodeURIComponent(skillId)}/restore`,
    method: 'POST',
    data: { bankId, version },
  });
  assertNotForbidden(res);
  return res.data;
}

/** L5 一致性巡检：矛盾对列表（状态过滤 + 分页） */
export async function listContradictions(
  q: ListQuery & { status?: string },
): Promise<PageResult<ContradictionPairView>> {
  const res = await axiosForBackend({
    url: withQuery('/api/memory/contradictions', q),
    method: 'GET',
  });
  assertNotForbidden(res);
  return res.data;
}

/** L5 人工裁决：keep_a/keep_b/dismiss */
export async function resolveContradiction(
  bankId: string,
  pairId: string,
  action: ContradictionAction,
): Promise<ContradictionResolveResult> {
  const res = await axiosForBackend({
    url: `/api/memory/contradictions/${encodeURIComponent(pairId)}/resolve`,
    method: 'POST',
    data: { bankId, action },
  });
  assertNotForbidden(res);
  return res.data;
}

/** L5 手动触发单库矛盾巡检（预筛→LLM 判定→落库） */
export async function triggerContradictionScan(
  bankId: string,
): Promise<ContradictionRunResult> {
  const res = await axiosForBackend({
    url: '/api/memory/ops/contradiction-scan',
    method: 'POST',
    data: { bankId },
    timeout: 240000,
  });
  assertNotForbidden(res);
  return res.data;
}

/** 实体存量合并：全库聚类候选簇预览（只读） */
export async function previewEntityMerge(
  bankId: string,
): Promise<EntityMergePreviewResult> {
  const res = await axiosForBackend({
    url: '/api/memory/ops/entity-merge/preview',
    method: 'POST',
    data: { bankId },
    timeout: 120000,
  });
  assertNotForbidden(res);
  return res.data;
}

/** 实体存量合并：人工确认簇后幂等物理归并 */
export async function mergeEntities(
  req: EntityMergeReq,
): Promise<EntityMergeResult> {
  const res = await axiosForBackend({
    url: '/api/memory/ops/entity-merge',
    method: 'POST',
    data: req,
    timeout: 120000,
  });
  assertNotForbidden(res);
  return res.data;
}

/** 单簇证据对照 + 影响预估（按需取） */
export async function getEntityMergeDetail(
  bankId: string,
  canonical: string,
  variants: string[],
): Promise<EntityMergePreviewCluster> {
  const res = await axiosForBackend({
    url: '/api/memory/ops/entity-merge/detail',
    method: 'POST',
    data: { bankId, canonical, variants },
    timeout: 120000,
  });
  assertNotForbidden(res);
  return res.data;
}

/** 裁决「不是同一个」：记留痕并从后续预览出队 */
export async function dismissEntityMerge(
  req: EntityMergeDismissReq,
): Promise<EntityMergeDecisionItem> {
  const res = await axiosForBackend({
    url: '/api/memory/ops/entity-merge/dismiss',
    method: 'POST',
    data: req,
    timeout: 120000,
  });
  assertNotForbidden(res);
  return res.data;
}

/** 裁决留痕分页 */
export async function listEntityMergeDecisions(
  bankId: string,
  status: EntityMergeDecisionStatus | undefined,
  page: number,
  pageSize: number,
): Promise<EntityMergeDecisionListResult> {
  const res = await axiosForBackend({
    url: `/api/memory/banks/${bankId}/entity-merge-decisions`,
    method: 'GET',
    params: { status, page, pageSize },
    timeout: 120000,
  });
  assertNotForbidden(res);
  return res.data;
}

/** 误合并还原（按前像） */
export async function restoreEntityMerge(
  bankId: string,
  decisionId: string,
): Promise<EntityMergeRestoreResult> {
  const res = await axiosForBackend({
    url: `/api/memory/entity-merge-decisions/${decisionId}/restore`,
    method: 'POST',
    data: { bankId },
    timeout: 120000,
  });
  assertNotForbidden(res);
  return res.data;
}

/** L1 技能卡：事件时间线（只读） */
export async function listSkillCardEvents(
  bankId: string,
  skillId: string,
  page: number,
  pageSize: number,
): Promise<PageResult<SkillEventItem>> {
  const res = await axiosForBackend({
    url: `/api/memory/skill-cards/${encodeURIComponent(skillId)}/events?bankId=${encodeURIComponent(bankId)}&page=${page}&pageSize=${pageSize}`,
    method: 'GET',
  });
  assertNotForbidden(res);
  return res.data;
}

/** M3 离线去重补跑结果（服务端 offline-dedup.service 定义，共享契约未收录） */
export interface OfflineDedupResult {
  bankId: string;
  exactMerged: number;
  llmMerged: number;
  skipped: boolean;
  timedOut?: boolean;
}

/** 治理：向量回填（table 缺省逐表处理） */
export async function backfillEmbeddings(req: {
  batchSize?: number;
  table?: EmbeddingTable;
}): Promise<EmbeddingBackfillResult> {
  const res = await axiosForBackend({
    url: '/api/memory/ops/embeddings/backfill',
    method: 'POST',
    data: { batchSize: req.batchSize, table: req.table },
    timeout: 300000,
  });
  assertNotForbidden(res);
  return res.data;
}

/** 治理：向量升级重生成（v1.37.0，单表一批，afterId 游标推进） */
export async function refreshEmbeddings(req: {
  table: EmbeddingTable;
  batchSize?: number;
  afterId?: string;
}): Promise<EmbeddingRefreshResult> {
  const res = await axiosForBackend({
    url: '/api/memory/ops/embeddings/refresh',
    method: 'POST',
    data: { table: req.table, batchSize: req.batchSize, afterId: req.afterId },
    timeout: 120000,
  });
  assertNotForbidden(res);
  return res.data;
}

/** 治理：BM25 词元回填（与向量回填同参数口径） */
export async function backfillBm25(req: {
  batchSize?: number;
  table?: EmbeddingTable;
}): Promise<Bm25BackfillResult> {
  const res = await axiosForBackend({
    url: '/api/memory/ops/bm25/backfill',
    method: 'POST',
    data: { batchSize: req.batchSize, table: req.table },
    timeout: 300000,
  });
  assertNotForbidden(res);
  return res.data;
}

/** 治理：实体回填/存量重打标（observations 缺省） */
export async function backfillEntities(
  req: EntitiesBackfillReq,
): Promise<EntitiesBackfillResult> {
  const res = await axiosForBackend({
    url: '/api/memory/ops/entities-backfill',
    method: 'POST',
    data: { batchSize: req.batchSize, table: req.table },
    timeout: 300000,
  });
  assertNotForbidden(res);
  return res.data;
}

/** 治理：技能卡关系网存量修复（幂等，无入参） */
export async function backfillSkillNetwork(): Promise<SkillNetworkBackfillResult> {
  const res = await axiosForBackend({
    url: '/api/memory/ops/skill-network-backfill',
    method: 'POST',
    timeout: 300000,
  });
  assertNotForbidden(res);
  return res.data;
}

/** 治理：causedBy 因果边回填（单库单次上限 500 条，幂等） */
export async function backfillCausal(
  bankId: string,
): Promise<CausalBackfillResult> {
  const res = await axiosForBackend({
    url: '/api/memory/ops/causal-backfill',
    method: 'POST',
    data: { bankId },
    timeout: 300000,
  });
  assertNotForbidden(res);
  return res.data;
}

/** 治理：单条降级记录重试提取（processed 为 null 表示无待重试行） */
export async function retryDegraded(
  bankId: string,
): Promise<RetryDegradedResult> {
  const res = await axiosForBackend({
    url: '/api/memory/audit/retry-degraded',
    method: 'POST',
    data: { bankId },
    timeout: 300000,
  });
  assertNotForbidden(res);
  return res.data;
}

/** M3 离线去重：手动补跑（服务端 120s 硬超时） */
export async function runOfflineDedup(
  bankId: string,
): Promise<OfflineDedupResult> {
  const res = await axiosForBackend({
    url: '/api/memory-console/ops/offline-dedup',
    method: 'POST',
    data: { bankId },
    timeout: 180000,
  });
  assertNotForbidden(res);
  return res.data;
}

/** M5 内容引用：单库降级原文清单分页 */
export async function listContentRefs(
  q: ListQuery,
): Promise<PageResult<ContentRefView>> {
  const res = await axiosForBackend({
    url: withQuery('/api/memory-console/content-refs', q),
    method: 'GET',
  });
  assertNotForbidden(res);
  return res.data;
}

/** M5 内容引用：按 id 取回降级原文全文 */
export async function getContentRefFulltext(
  refId: string,
  bankId: string,
): Promise<ContentRefFulltext> {
  const res = await axiosForBackend({
    url: `/api/memory-console/content-refs/${encodeURIComponent(refId)}?bankId=${encodeURIComponent(bankId)}`,
    method: 'GET',
    timeout: 60000,
  });
  assertNotForbidden(res);
  return res.data;
}

/** v1.46.0 提取预览：只提取不落库（调提取提示词/三特质 A/B 对照用） */
export async function extractPreview(
  bankId: string,
  content: string,
): Promise<ExtractPreviewResult> {
  const res = await axiosForBackend({
    url: '/api/memory/ops/extract-preview',
    method: 'POST',
    data: { bankId, content },
    timeout: 180000,
  });
  assertNotForbidden(res, '当前账号无权使用提取预览（403）');
  return res.data;
}

/** 整库一键导出：按勾选分类聚合返回（全量数据，显式长超时） */
export async function getBankExport(params: {
  bankId: string;
  sections: BankExportSection[];
}): Promise<BankExportResponse> {
  const qs = new URLSearchParams({ bankId: params.bankId });
  for (const section of params.sections) {
    qs.append('sections', section);
  }
  const res = await axiosForBackend({
    url: `/api/memory/export?${qs.toString()}`,
    method: 'GET',
    timeout: 120000,
  });
  assertNotForbidden(res);
  return res.data;
}
