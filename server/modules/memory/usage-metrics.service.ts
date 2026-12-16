import { Inject, Injectable, Logger } from '@nestjs/common';
import type { MetricPhase } from '@shared/api.interface';
import {
  DRIZZLE_DATABASE,
  type PostgresJsDatabase,
} from '@server/database/database.provider';
import { usageMetrics } from '@server/database/schema';
import { sanitizeUtf8 } from './text-sanitize';

/** 粗估 token 数：中文为主语料按 1 token ≈ 2 字符折算（口径全项目统一，仅做相对比较） */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 2);
}

/** JSON 序列化后按字符量粗估 token（与 estimateTokens 同口径） */
function estimateJsonTokens(value: unknown): number {
  if (value === null || value === undefined) return 0;
  try {
    return estimateTokens(JSON.stringify(value));
  } catch {
    return 0;
  }
}

export interface LlmCallMetrics {
  pluginKey: string;
  callCount?: number;
  promptTokens?: number;
  completionTokens?: number;
  durationMs: number;
  success: boolean;
  detail?: string;
}

export interface ObserveMetrics {
  durationMs: number;
  detail?: string;
}

@Injectable()
export class UsageMetricsService {
  private readonly logger = new Logger(UsageMetricsService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  /** 记录一次 LLM 插件调用（含重试次数）；旁路写入，失败不阻断主链路 */
  async recordLlmCall(
    phase: MetricPhase,
    metrics: LlmCallMetrics,
  ): Promise<void> {
    await this.insert({
      phase,
      pluginKey: metrics.pluginKey,
      callCount: metrics.callCount ?? 1,
      promptTokens: metrics.promptTokens ?? 0,
      completionTokens: metrics.completionTokens ?? 0,
      durationMs: metrics.durationMs,
      success: metrics.success,
      detail: metrics.detail,
    });
  }

  /** 记录一次纯观测事件（无 token 消耗，如 recall 总耗时） */
  async recordObserve(
    phase: 'recall_observe' | 'retain_observe',
    metrics: ObserveMetrics,
  ): Promise<void> {
    await this.insert({
      phase,
      callCount: 1,
      durationMs: metrics.durationMs,
      detail: metrics.detail,
    });
  }

  /** 记录一次门槛判定跳过的 LLM 调用（M1 收益证据） */
  async recordThresholdSkipped(detail: string): Promise<void> {
    await this.insert({
      phase: 'threshold_skipped',
      callCount: 0,
      detail: detail.slice(0, 300),
    });
  }

  private async insert(values: {
    phase: string;
    pluginKey?: string;
    callCount?: number;
    promptTokens?: number;
    completionTokens?: number;
    durationMs?: number;
    success?: boolean;
    detail?: string;
  }): Promise<void> {
    try {
      await this.db.insert(usageMetrics).values({
        bankId: null,
        phase: values.phase,
        pluginKey: values.pluginKey ?? null,
        callCount: values.callCount ?? 1,
        promptTokens: values.promptTokens ?? 0,
        completionTokens: values.completionTokens ?? 0,
        durationMs: values.durationMs ?? 0,
        success: values.success ?? true,
        detail: values.detail ? sanitizeUtf8(values.detail).slice(0, 500) : null,
      });
    } catch (error) {
      this.logger.warn(
        `计量旁路写入失败（不阻断主链路）phase=${values.phase}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

/** 从插件入参/出参估算 token 的共享口径，供主链路直接复用 */
export { estimateJsonTokens };
