import { readIntEnv, readRawEnv } from '@server/common/utils/env';
import { resolveAiProviderKind, type AiProviderKind } from './ai-providers.types';

/**
 * LLM 调用超时分级（v1.57.0）。
 *
 * 单一 120s 硬超时对两类任务是不合适的：
 * - 长任务（提取/整合/反思/修订/分诊/矛盾/心智模型/技能抽取融合修复）：输出体积随输入
 *   线性增长，慢端点（实测 ~18 tok/s）下 120s 只够 ~2100 token，长文提取必然撞线；
 * - 短任务（分类/去重/重排）：输出固定小体量，长超时只会把「端点已挂」的失败反馈拖长。
 *
 * 因此按任务分档。旧变量 `LLM_CALL_TIMEOUT_MS` 保留为**两档下限**（向后兼容：
 * 只设它时行为等价于「两档都放宽到该值」），分档变量再单独覆盖。
 *
 * 形态归属（v1.57.3）：`llmTimeoutMsFor` 是**共享**函数，分档会把托管线上
 * 长任务硬超时从 120s 抬到 300s（挂起上限 ×2.5）。因此增加 `LLM_TIMEOUT_PROFILE`：
 * - `legacy`（**缺省**）：托管（hosted）保持单一 120s 原行为，逐字不变；
 *   openai-compat 仍分档（那是自部署本轮想要的效果）；
 * - `tiered`：两条通道都分档（托管也放宽到 300s，需显式开启）。
 * 默认值就是托管行为的保证：不发版不改默认值。
 */

export type LlmTimeoutProfile = 'legacy' | 'tiered';

/** 读分档启用模式；非法值按缺省 `legacy` 处理（宁可保守，不静默放宽托管超时） */
export function readLlmTimeoutProfile(
  read: (name: string) => string | undefined = readRawEnv,
): LlmTimeoutProfile {
  return (read('LLM_TIMEOUT_PROFILE') ?? '').trim().toLowerCase() === 'tiered'
    ? 'tiered'
    : 'legacy';
}

/** 长耗时任务：输出随输入线性增长，需给足 token 生成时间 */
export const LONG_RUNNING_INSTANCES: ReadonlySet<string> = new Set([
  'beidou_extract_1',
  'beidou_integrate_1',
  'beidou_reflect_1',
  'beidou_revise_1',
  'beidou_triage_1',
  'beidou_contradict_1',
  'beidou_mental_model_1',
  'beidou_skill_extract_1',
  'beidou_skill_merge_1',
  'beidou_skill_repair_1',
]);

/** 长任务缺省 300s：18 tok/s 下约 5400 token，覆盖典型提取/整合输出 */
export const DEFAULT_LONG_TIMEOUT_MS = 300000;
/** 短任务缺省 120s：与 v1.34.2 起的统一值一致，避免收紧造成新的超时 */
export const DEFAULT_SHORT_TIMEOUT_MS = 120000;

export interface LlmTimeoutConfig {
  longMs: number;
  shortMs: number;
}

export type IntEnvReader = (name: string, fallback: number) => number;

/**
 * 读取超时分档配置。
 * `read` 可注入以便单测；缺省走 `readIntEnv`（每次调用读环境，运行期改配置无需重启）。
 */
export function readLlmTimeoutConfig(
  read: IntEnvReader = readIntEnv,
): LlmTimeoutConfig {
  const globalFloor: number = read('LLM_CALL_TIMEOUT_MS', 0);
  return {
    longMs: read(
      'LLM_CALL_TIMEOUT_LONG_MS',
      Math.max(globalFloor, DEFAULT_LONG_TIMEOUT_MS),
    ),
    shortMs: read(
      'LLM_CALL_TIMEOUT_SHORT_MS',
      Math.max(globalFloor, DEFAULT_SHORT_TIMEOUT_MS),
    ),
  };
}

/** 传输层在逻辑超时之上留的余量：让「逻辑超时」负责判定，传输层只防死连接 */
export const TRANSPORT_HEADROOM_MS = 5000;

/** 按插件实例与 provider 取超时值 */
export function llmTimeoutMsFor(
  instanceId: string,
  config: LlmTimeoutConfig = readLlmTimeoutConfig(),
  kind: AiProviderKind = resolveAiProviderKind(),
  profile: LlmTimeoutProfile = readLlmTimeoutProfile(),
): number {
  // legacy：托管通道逐字保持 v1.56 行为（单一值，LLM_CALL_TIMEOUT_MS 可覆盖）
  if (profile === 'legacy' && kind === 'hosted') return config.shortMs;
  return LONG_RUNNING_INSTANCES.has(instanceId)
    ? config.longMs
    : config.shortMs;
}

/**
 * HTTP 传输层（axios）超时。
 * 旧实现直接拿 `LLM_TIMEOUT_MS`（缺省 120s），会把长任务的 300s 逻辑超时架空——
 * 要么axios 先断（拿不到截断错误、看不出到底该调哪里），要么两处数值矛盾。
 * 因此传输超时 = max(配置值, 逻辑超时 + 余量)：逻辑超时负责归类失败，传输层只收尾。
 */
export function llmTransportTimeoutMs(
  instanceId: string,
  configuredMs: number,
  kind: AiProviderKind = resolveAiProviderKind(),
  profile: LlmTimeoutProfile = readLlmTimeoutProfile(),
): number {
  return Math.max(
    configuredMs,
    llmTimeoutMsFor(instanceId, undefined, kind, profile) + TRANSPORT_HEADROOM_MS,
  );
}
