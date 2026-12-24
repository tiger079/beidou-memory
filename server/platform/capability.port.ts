/**
 * 平台能力端口：把「调用托管平台的 AI / 插件实例」抽象成可替换接缝。
 *
 * - 托管形态：由 托管适配层
 *   包装平台 CapabilityService（`load(id).call(action, input)`）。
 * - 自部署形态：不装配本端口，`AiService` 直接走 OpenAI 兼容 Provider
 *   （`AI_PROVIDER=openai-compat`），无需任何平台 SDK。
 *
 * 端口只暴露 `load(id)` 这一层，因为上层只需要「拿到可 call 的执行器」，
 * 不关心插件的装载、模板渲染、遥测等平台内部细节。
 */

export const CAPABILITY_PORT = 'PLATFORM_CAPABILITY_PORT';

export interface CapabilityExecutor {
  call(
    actionKey: string,
    input: Record<string, unknown>,
  ): Promise<unknown>;
}

export interface CapabilityPort {
  load(capabilityId: string): CapabilityExecutor;
}
