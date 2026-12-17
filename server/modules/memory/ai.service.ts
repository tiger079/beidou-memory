import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ReflectDeltaOp } from '@shared/api.interface';
import {
  LLM_JSON_PROVIDER,
  LlmOutputTruncatedError,
  type LlmCallOutcome,
  type LlmJsonProvider,
} from '../ai-providers/ai-providers.types';
import { llmTimeoutMsFor } from '../ai-providers/llm-timeout';
import { llmOutcomeData } from '../ai-providers/llm-truncation';
import { sanitizeUtf8 } from './text-sanitize';
import type { MetricPhase } from '@shared/api.interface';
import { UsageMetricsService, estimateJsonTokens } from './usage-metrics.service';
import { dispositionPrompt, type BankDisposition } from './bank-disposition';
import { clamp01 } from './memory-primitives';
/**
 * 单次 LLM 调用硬超时按任务分档（v1.57.0，`ai-providers/llm-timeout.ts`）：
 * 长任务（提取/整合/反思/分诊…）缺省 300s，短任务（分类/去重/重排）缺省 120s。
 * 平台插件与 openai-compat 均不保证返回，无超时时单次挂起会拖死整条周任务链；
 * 超时后由各调用方既有降级分支接管。
 */

class LlmCallTimeoutError extends Error {
  constructor(instanceId: string, timeoutMs: number) {
    super(`LLM 调用超时（${instanceId}，${timeoutMs}ms）`);
    this.name = 'LlmCallTimeoutError';
  }
}

/** 平台计费受限错误码（CapabilityService ErrorCodes.RATE_LIMIT_EXCEEDED） */
const PLATFORM_RATE_LIMIT_CODE = 'k_ec_cap_006';

/** 计量 detail 中的限流标记，供 /ops 与日志区分「额度用尽」与「模型故障」 */
export const RATE_LIMITED_DETAIL_PREFIX = '[RATE_LIMITED]';

/**
 * 计量 detail 中的截断标记（v1.57.0）：模型确实在工作，但输出被 max_tokens 截断。
 * 与超时/限流分开统计，否则「端点太慢」与「输出预算不足」无法区分。
 */
export const TRUNCATED_DETAIL_PREFIX = '[TRUNCATED]';

/**
 * 识别平台计费限流。平台把额度受限表达为 RATE_LIMIT_EXCEEDED / k_ec_cap_006，
 * 并附 rateLimitCode / rateLimitMessage；此前一律混入普通失败，运维无法区分
 * 「额度用尽」与「模型故障」。沿 cause 链查找（与 pg-errors 同口径）。
 */
export function isPlatformRateLimited(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 8 && current; depth += 1) {
    if (typeof current !== 'object') break;
    const record = current as Record<string, unknown>;
    if (
      record.code === PLATFORM_RATE_LIMIT_CODE ||
      record.code === 'RATE_LIMIT_EXCEEDED' ||
      typeof record.rateLimitCode === 'string'
    ) {
      return true;
    }
    const message: string =
      typeof record.message === 'string' ? record.message : '';
    if (
      message.includes(PLATFORM_RATE_LIMIT_CODE) ||
      message.includes('RATE_LIMIT_EXCEEDED')
    ) {
      return true;
    }
    current = record.cause;
  }
  return false;
}

/** 取平台限流的可读原因（无则返回 undefined，不编造文案） */
function platformRateLimitMessage(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 8 && current; depth += 1) {
    if (typeof current !== 'object') break;
    const record = current as Record<string, unknown>;
    if (typeof record.rateLimitMessage === 'string') {
      return record.rateLimitMessage;
    }
    current = record.cause;
  }
  return undefined;
}

/** 插件实例 → 计量 phase 映射 */
const INSTANCE_PHASE: Record<string, MetricPhase> = {
  beidou_extract_1: 'extract',
  beidou_integrate_1: 'observation_integrate',
  beidou_reflect_1: 'reflect',
  beidou_rerank_1: 'recall_rerank',
  beidou_dedup_1: 'recall_dedup',
  beidou_triage_1: 'consolidation_triage',
  beidou_revise_1: 'reflect_revise',
  beidou_contradict_1: 'contradict_judge',
  beidou_mental_model_1: 'mental_model',
  beidou_skill_merge_1: 'skill_merge',
  beidou_skill_extract_1: 'skill_extract',
  beidou_skill_classify_1: 'skill_classify',
  beidou_skill_repair_1: 'skill_repair',
};

/** 逐条事实：occurredAt 为该条事实自身的发生时间（ISO），未知为空 */
export interface ExtractedFact {
  content: string;
  occurredAt: string;
  /** v1.47.0 跨期事件区间终点（ISO），单点事件为空串 */
  occurredEnd: string;
  /** per-fact 实体（LLM 逐条输出），缺失时为空数组由写入侧文本过滤兑底 */
  entities: string[];
  /** 日期粒度 day/month/year，缺失或非法为空串（不参与 recency 封顶） */
  datePrecision: string;
  /** v1.23.0 因果链接：导致该事实的原因描述（优先复用本批原因句原文），无因果为空数组 */
  causedBy: string[];
  /** v1.94.0 该条事实的来源说话人（模型按原文 [role] 标记回传；未标注为空串） */
  speaker: string;
}

export interface ExtractedMemory {
  facts: ExtractedFact[];
  experiences: string[];
  entities: string[];
  relations: { src: string; dst: string; relation: string }[];
  occurredAt: string;
}

export interface IntegrationDecision {
  action: 'new' | 'strengthen' | 'weaken' | 'extend' | 'ignore';
  statement: string;
  observationId: string;
  confidence: number;
  /** 该决策吸收的新证据序号（对应新证据列表 #1 起） */
  factIndexes: number[];
}

export interface RerankedItem {
  id: string;
  reason: string;
}

export interface ReflectionOutput {
  answer: string;
  citations: string[];
  confidence: number;
}

export interface TriageDecision {
  verdict: 'duplicate' | 'stale' | 'keep' | 'merge';
  keepId: string;
  dropId: string;
  /** merge 时由 LLM 给出的合并后表述 */
  mergedContent: string;
  reason: string;
}

/** L5 矛盾判定：同一主题下互相矛盾（contradiction）/仅表述差异（difference）/互补补充（complement） */
export interface ContradictDecision {
  aId: string;
  bId: string;
  verdict: 'contradiction' | 'difference' | 'complement';
  reason: string;
}

export function coerceStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item: unknown): item is string => typeof item === 'string')
    .map((item: string) => sanitizeUtf8(item));
}

function coerceString(value: unknown): string {
  return typeof value === 'string' ? sanitizeUtf8(value) : '';
}

/** 去重插件输出兼容解析：元素可能是 id 字符串或 { id } 对象 */
function coerceIdList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const ids: string[] = [];
  for (const item of value) {
    if (typeof item === 'string') {
      if (item.trim().length > 0) ids.push(item.trim());
    } else if (typeof item === 'object' && item !== null) {
      const id = coerceString((item as Record<string, unknown>).id).trim();
      if (id.length > 0) ids.push(id);
    }
  }
  return ids;
}

function coerceNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

const VALID_ACTIONS: ReadonlySet<string> = new Set([
  'strengthen',
  'weaken',
  'extend',
  'new',
  'ignore',
]);

function coerceDecisions(value: unknown): IntegrationDecision[] {
  if (!Array.isArray(value)) return [];
  const decisions: IntegrationDecision[] = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    const action = record.action;
    if (typeof action !== 'string' || !VALID_ACTIONS.has(action)) continue;
    const observationId = coerceString(record.observationId);
    if (action !== 'new' && !observationId) continue;
    const factIndexesRaw = record.factIndexes;
    const factIndexes = Array.isArray(factIndexesRaw)
      ? factIndexesRaw.filter(
          (n: unknown): n is number =>
            typeof n === 'number' && Number.isInteger(n) && n >= 1,
        )
      : [];
    decisions.push({
      observationId,
      action: action as IntegrationDecision['action'],
      statement: coerceString(record.statement),
      confidence: clamp01(coerceNumber(record.confidence)),
      factIndexes,
    });
  }
  return decisions;
}

const VALID_VERDICTS: ReadonlySet<string> = new Set([
  'duplicate',
  'stale',
  'keep',
  'merge',
]);

function coerceTriage(value: unknown): TriageDecision[] {
  if (!Array.isArray(value)) return [];
  const decisions: TriageDecision[] = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    const verdict = record.verdict;
    if (typeof verdict !== 'string' || !VALID_VERDICTS.has(verdict)) continue;
    decisions.push({
      verdict: verdict as TriageDecision['verdict'],
      keepId: coerceString(record.keepId),
      dropId: coerceString(record.dropId),
      mergedContent: coerceString(record.mergedContent),
      reason: coerceString(record.reason),
    });
  }
  return decisions;
}

const VALID_CONTRADICT_VERDICTS: ReadonlySet<string> = new Set([
  'contradiction',
  'difference',
  'complement',
]);

function coerceContradictDecisions(value: unknown): ContradictDecision[] {
  if (!Array.isArray(value)) return [];
  const decisions: ContradictDecision[] = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    const verdict = record.verdict;
    if (typeof verdict !== 'string' || !VALID_CONTRADICT_VERDICTS.has(verdict)) {
      continue;
    }
    const aId = coerceString(record.aId);
    const bId = coerceString(record.bId);
    if (!aId || !bId) continue;
    decisions.push({
      aId,
      bId,
      verdict: verdict as ContradictDecision['verdict'],
      reason: coerceString(record.reason),
    });
  }
  return decisions;
}

const VALID_DELTA_OPS: ReadonlySet<string> = new Set([
  'invalidate_memory',
  'revise_mental_model',
]);

const VALID_NETWORKS: ReadonlySet<string> = new Set([
  'world_facts',
  'experiences',
  'observations',
]);

export function coerceDeltaOps(value: unknown): ReflectDeltaOp[] {
  if (!Array.isArray(value)) return [];
  const ops: ReflectDeltaOp[] = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    const op = record.op;
    if (typeof op !== 'string' || !VALID_DELTA_OPS.has(op)) continue;
    const network = coerceString(record.network);
    if (op === 'invalidate_memory' && !VALID_NETWORKS.has(network)) continue;
    ops.push({
      op: op as ReflectDeltaOp['op'],
      targetId: coerceString(record.targetId),
      network,
      modelId: coerceString(record.modelId),
      revisedAnswer: coerceString(record.revisedAnswer),
      reason: coerceString(record.reason),
    });
  }
  return ops;
}

function coerceFacts(value: unknown): ExtractedFact[] {
  if (!Array.isArray(value)) return [];
  const facts: ExtractedFact[] = [];
  for (const item of value) {
    if (typeof item === 'string') {
      if (item.trim().length > 0) {
        facts.push({
          content: item,
          occurredAt: '',
          occurredEnd: '',
          entities: [],
          datePrecision: '',
          causedBy: [],
          speaker: '',
        });
      }
      continue;
    }
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    const content = coerceString(record.content);
    if (content.trim().length === 0) continue;
    const factEntities: string[] = Array.isArray(record.entities)
      ? record.entities
          .map((e: unknown) => coerceString(e).trim())
          .filter((e: string) => e.length > 0)
      : [];
    const rawPrecision = coerceString(record.datePrecision);
    const datePrecision =
      rawPrecision === 'day' ||
      rawPrecision === 'month' ||
      rawPrecision === 'year'
        ? rawPrecision
        : '';
    facts.push({
      content,
      occurredAt: coerceString(record.occurredAt),
      occurredEnd: coerceString(record.occurredEnd),
      entities: factEntities,
      datePrecision,
      causedBy: coerceStringArray(record.causedBy)
        .map((item: string) => item.trim())
        .filter((item: string) => item.length > 0),
      speaker: coerceString(record.speaker).trim().toLowerCase(),
    });
  }
  return facts;
}

function coerceRelations(
  value: unknown,
): { src: string; dst: string; relation: string }[] {
  if (!Array.isArray(value)) return [];
  const relations: { src: string; dst: string; relation: string }[] = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    const src = coerceString(record.src);
    const dst = coerceString(record.dst);
    if (!src || !dst) continue;
    relations.push({ src, dst, relation: coerceString(record.relation) });
  }
  return relations;
}

function coerceRanked(value: unknown): RerankedItem[] {
  if (!Array.isArray(value)) return [];
  const ranked: RerankedItem[] = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    const id = coerceString(record.id);
    if (!id) continue;
    ranked.push({ id, reason: coerceString(record.reason) });
  }
  return ranked;
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    @Inject(LLM_JSON_PROVIDER)
    private readonly llmProvider: LlmJsonProvider,
    private readonly metricsService: UsageMetricsService,
  ) {}

  async callPlugin(
    instanceId: string,
    actionKey: string,
    input: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const started = Date.now();
    const phase: MetricPhase = INSTANCE_PHASE[instanceId] ?? 'extract';
    const timeoutMs: number = llmTimeoutMsFor(instanceId);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new LlmCallTimeoutError(instanceId, timeoutMs));
      }, timeoutMs);
    });
    try {
      const outcome: LlmCallOutcome = await Promise.race([
        this.llmProvider.call(instanceId, actionKey, input),
        timeoutPromise,
      ]);
      // 业务 JSON 与 finishReason 分离：截断已在 provider 内部按共享判定抛出，
      // 这里只看 data，避免把元字段漏给下游 JSON 解析
      const output: Record<string, unknown> = llmOutcomeData(outcome);
      const durationMs = Date.now() - started;
      void this.metricsService
        .recordLlmCall(phase, {
          pluginKey: `${instanceId}.${actionKey}`,
          promptTokens: estimateJsonTokens(input),
          completionTokens: estimateJsonTokens(output),
          durationMs,
          success: true,
        })
        .catch(() => undefined);
      return output;
    } catch (error) {
      const durationMs = Date.now() - started;
      const rawDetail: string =
        error instanceof Error ? error.message : String(error);
      const rateLimited: boolean = isPlatformRateLimited(error);
      if (rateLimited) {
        const reason: string = platformRateLimitMessage(error) ?? rawDetail;
        this.logger.error(
          `平台计费受限，LLM 调用被拒（${instanceId}）：${reason}`,
        );
      }
      const truncated: boolean = error instanceof LlmOutputTruncatedError;
      if (truncated) {
        this.logger.warn(
          `${TRUNCATED_DETAIL_PREFIX} LLM 输出被截断，走降级分支（${instanceId}）：${rawDetail}`,
        );
      }
      void this.metricsService
        .recordLlmCall(phase, {
          pluginKey: `${instanceId}.${actionKey}`,
          promptTokens: estimateJsonTokens(input),
          durationMs,
          success: false,
          detail: rateLimited
            ? `${RATE_LIMITED_DETAIL_PREFIX} ${rawDetail}`
            : truncated
              ? `${TRUNCATED_DETAIL_PREFIX} ${rawDetail}`
              : rawDetail,
        })
        .catch(() => undefined);
      throw error;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  async extract(
    originalText: string,
    disposition?: BankDisposition,
    referenceDate?: string,
  ): Promise<ExtractedMemory> {
    const traitBlock = disposition ? dispositionPrompt(disposition) : '';
    // 参考日期：调用方给了事件日期（如 occurredAt）就以它为准，否则用今天。
    const refDay: string =
      typeof referenceDate === 'string' && /^\d{4}-\d{2}-\d{2}/u.test(referenceDate)
        ? referenceDate.slice(0, 10)
        : new Date().toISOString().slice(0, 10);
    const datedText = `${traitBlock}【当前日期 ${refDay}】原文：\n${originalText}`;
    let output = await this.callExtract(datedText);
    let result = this.parseExtraction(output);
    if (this.isEmptyExtraction(result)) {
      this.logger.warn('提取结果为空，带错误提示重试一次');
      output = await this.callExtract(
        '【重要】上一次提取未产出任何有效结果。请从以下原文中尽力提取客观事实、经历、实体与关系，严格输出非空 JSON：\n' +
          datedText,
      );
      result = this.parseExtraction(output);
      if (this.isEmptyExtraction(result)) {
        throw new Error('记忆提取结果为空');
      }
    }
    return result;
  }

  private async callExtract(
    text: string,
  ): Promise<Record<string, unknown>> {
    const input = { original_text: text };
    try {
      return await this.callPlugin(
        'beidou_extract_1',
        'textToJson',
        input,
      );
    } catch (error) {
      this.logger.error(
        '记忆提取插件调用失败，重试一次',
        error instanceof Error ? error.stack : String(error),
      );
      return await this.callPlugin(
        'beidou_extract_1',
        'textToJson',
        input,
      );
    }
  }

  private parseExtraction(output: Record<string, unknown>): ExtractedMemory {
    return {
      facts: coerceFacts(output.facts),
      experiences: coerceStringArray(output.experiences),
      entities: coerceStringArray(output.entities),
      relations: coerceRelations(output.relations),
      occurredAt: coerceString(output.occurredAt),
    };
  }

  private isEmptyExtraction(result: ExtractedMemory): boolean {
    return (
      result.facts.length === 0 &&
      result.experiences.length === 0 &&
      result.entities.length === 0 &&
      result.relations.length === 0
    );
  }

  async integrate(
    inputText: string,
    disposition?: BankDisposition,
  ): Promise<IntegrationDecision[]> {
    const traitBlock = disposition ? dispositionPrompt(disposition) : '';
    const output = await this.callPlugin('beidou_integrate_1', 'textToJson', {
      input_text: `${traitBlock}${inputText}`,
    });
    return coerceDecisions(output.decisions);
  }

  async reflect(
    query: string,
    memoryEntries: string,
    disposition?: BankDisposition,
  ): Promise<ReflectionOutput> {
    const traitBlock = disposition ? dispositionPrompt(disposition) : '';
    const output = await this.callPlugin('beidou_reflect_1', 'textToJson', {
      query: `${traitBlock}${query}`,
      memory_entries: memoryEntries,
    });
    return {
      answer: coerceString(output.answer),
      citations: coerceStringArray(output.citations),
      confidence: clamp01(coerceNumber(output.confidence)),
    };
  }

  async rerank(query: string, candidateMemories: string): Promise<RerankedItem[]> {
    const output = await this.callPlugin('beidou_rerank_1', 'textToJson', {
      query,
      candidate_memories: candidateMemories,
    });
    return coerceRanked(output.ranked);
  }

  /** 召回去重：识别近似重复候选，返回需删除的条目 id 列表 */
  async dedup(memoryEntries: string): Promise<string[]> {
    const output = await this.callPlugin(
      'beidou_dedup_1',
      'textToJson',
      { input_text: memoryEntries },
    );
    return coerceIdList(output.drop_ids);
  }

  async triage(memoryEntries: string): Promise<TriageDecision[]> {
    const output = await this.callPlugin('beidou_triage_1', 'textToJson', {
      memory_entries: memoryEntries,
    });
    return coerceTriage(output.decisions);
  }

  /** L5 一致性巡检：候选记忆对逐对判定矛盾/差异/互补（输入为编号对列表文本） */
  async judgeContradict(pairsText: string): Promise<ContradictDecision[]> {
    const output = await this.callPlugin(
      'beidou_contradict_1',
      'textToJson',
      { pairs_text: pairsText },
    );
    return coerceContradictDecisions(output.decisions);
  }

  async reviseOps(reflectionContent: string): Promise<ReflectDeltaOp[]> {
    const output = await this.callPlugin('beidou_revise_1', 'textToJson', {
      reflection_content: reflectionContent,
    });
    return coerceDeltaOps(output.ops);
  }

  /** 心智模型刷新（v1.29.0 收口进 LLM Provider，此前绕过 AiService 直连平台） */
  async mentalModelRefresh(
    question: string,
    memoryText: string,
  ): Promise<Record<string, unknown>> {
    return this.callPlugin('beidou_mental_model_1', 'textToJson', {
      question,
      memory_text: memoryText,
    });
  }

  /**
   * v1.48.0 技能卡同名归并融合：输入旧版/新版对照文本，返回原始 merged 对象。
   * 解析与防丢失守卫在 skill-card-merge.ts（失败/超时由调用方降级整体覆盖）。
   */
  async skillMerge(inputText: string): Promise<unknown> {
    const output = await this.callPlugin(
      'beidou_skill_merge_1',
      'textToJson',
      { input_text: inputText },
    );
    return output.merged;
  }

  /** v1.49.0 技能卡自动抽取：轨迹文本 → {notASkill, notASkillReason, card}（解析在 skill-draft.util） */
  async skillExtract(inputText: string): Promise<Record<string, unknown>> {
    return this.callPlugin('beidou_skill_extract_1', 'textToJson', {
      input_text: inputText,
    });
  }

  /** v1.49.0 归并决策：草稿+相似旧卡 → {action, targetId, reason} */
  async skillClassify(inputText: string): Promise<Record<string, unknown>> {
    return this.callPlugin('beidou_skill_classify_1', 'textToJson', {
      input_text: inputText,
    });
  }

  /** v1.49.0 失败修复：当前卡+失败证据 → {type, action, reason, card} */
  async skillRepair(inputText: string): Promise<Record<string, unknown>> {
    return this.callPlugin('beidou_skill_repair_1', 'textToJson', {
      input_text: inputText,
    });
  }
}
