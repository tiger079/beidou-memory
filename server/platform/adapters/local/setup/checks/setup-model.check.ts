import {
  statusOfFindings,
  type SetupFinding,
  type SetupGroupResult,
} from '../setup.types';
import {
  chatProbe,
  embeddingProbe,
  isModelsListUnsupported,
  modelsProbe,
  probeCacheTtlMs,
  probeTimeoutMs,
  type ChatProbe,
  type EmbedProbe,
  type ModelsProbe,
} from './setup-model-probe';

/**
 * 模型连通组（自部署形态）。
 *
 * 判据按「真实调用」而定：
 * - `GET /models` **只做参考**：404/405 视为正常（网关通常不实现），只有其它非 2xx 才 warn；
 * - `POST /chat/completions`（max_tokens=1）与 `POST /embeddings`（短文本）才是连通判定；
 * - 嵌入维度的**失败判定归「向量列契约」组**，这里复用同一份缓存结果，不重复调用模型
 *   （并发下也是单飞：同一 promise）。
 */

export async function collectModelConnectivity(): Promise<SetupGroupResult> {
  const chatBaseUrl: string = (process.env.LLM_BASE_URL ?? '').trim();
  const embedBaseUrl: string =
    (process.env.LLM_EMBED_BASE_URL ?? '').trim() || chatBaseUrl;
  const findings: SetupFinding[] = [];

  if (chatBaseUrl.length === 0 && embedBaseUrl.length === 0) {
    findings.push({
      code: 'llm-base-url-missing',
      severity: 'fail',
      message:
        'LLM_BASE_URL / LLM_EMBED_BASE_URL 都未设置：自部署形态下所有 AI 能力（提取 / 重排 / 分诊 / 反思）都会失败。请按 deploy/docker/.env.example 配置',
    });
    return {
      status: 'fail',
      findings,
      fixActions: [],
      detail: { configured: false },
    };
  }

  if (chatBaseUrl.length === 0) {
    findings.push({
      code: 'llm-chat-base-url-missing',
      severity: 'warn',
      message:
        'LLM_BASE_URL 未设置：对话模型不可用；嵌入走 LLM_EMBED_BASE_URL 仍可工作',
    });
  }

  const models: ModelsProbe = await modelsProbe();
  if (models.supported) {
    findings.push({
      code: 'llm-models-listed',
      severity: 'info',
      message: `端点提供模型列表（${models.count} 个）`,
    });
  } else if (isModelsListUnsupported(models.status)) {
    findings.push({
      code: 'llm-models-unsupported',
      severity: 'info',
      message: `端点不提供模型列表（HTTP ${String(models.status)}），属正常：连通性以真实调用为准`,
    });
  } else if (models.error !== null) {
    findings.push({
      code: 'llm-models-error',
      severity: 'warn',
      message: `GET /models 异常（${models.error}）：不影响调用，可忽略；若 chat/embedding 也失败再查网关`,
    });
  }

  const chat: ChatProbe = await chatProbe();
  if (!chat.configured) {
    findings.push({
      code: 'llm-chat-model-missing',
      severity: 'warn',
      message: '未设置 LLM_CHAT_MODEL：无法探测 chat/completions（提取 / 重排 / 反思都依赖它）',
    });
  } else if (chat.ok) {
    findings.push({
      code: 'llm-chat-ok',
      severity: 'info',
      message: `chat/completions 可用（model=${chat.model}，1 token 探测）`,
    });
  } else {
    findings.push({
      code: 'llm-chat-failed',
      severity: 'warn',
      message: `chat/completions 探测失败：${chat.error ?? '未知错误'}。先核对 LLM_BASE_URL / LLM_API_KEY / LLM_CHAT_MODEL`,
    });
  }

  const embed: EmbedProbe = await embeddingProbe();
  if (!embed.configured) {
    findings.push({
      code: 'llm-embed-model-missing',
      severity: 'warn',
      message: '未设置 LLM_EMBED_MODEL：无法探测 /embeddings（向量与影子列都依赖它）',
    });
  } else if (!embed.ok) {
    findings.push({
      code: 'llm-embed-failed',
      severity: 'warn',
      message: `/embeddings 探测失败：${embed.error ?? '未知错误'}。先核对 LLM_EMBED_BASE_URL / LLM_EMBED_API_KEY（缺省回落 LLM_BASE_URL / LLM_API_KEY）与 LLM_EMBED_MODEL`,
    });
  } else if (embed.dims !== embed.expectedDims) {
    findings.push({
      code: 'llm-embed-dims-note',
      severity: 'info',
      message: `embeddings 可用但输出 ${String(embed.dims)} 维 ≠ LLM_EMBED_DIMS ${String(embed.expectedDims)}（该问题记在「向量列契约」组）`,
    });
  } else {
    findings.push({
      code: 'llm-embed-ok',
      severity: 'info',
      message: `embeddings 可用，输出 ${String(embed.dims)} 维，与 LLM_EMBED_DIMS 一致`,
    });
  }

  return {
    status: statusOfFindings(findings),
    findings,
    fixActions: [],
    detail: {
      configured: true,
      timeoutMs: probeTimeoutMs(),
      cacheTtlMs: probeCacheTtlMs(),
      models: {
        supported: models.supported,
        status: models.status,
        count: models.count,
      },
      chat: { ok: chat.ok, status: chat.status, model: chat.model, probedAt: chat.probedAt },
      embed: {
        ok: embed.ok,
        status: embed.status,
        dims: embed.dims,
        expectedDims: embed.expectedDims,
        probedAt: embed.probedAt,
      },
    },
  };
}
