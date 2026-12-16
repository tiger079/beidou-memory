import { Logger } from '@nestjs/common';
import axios from 'axios';
import { readIntEnv } from '@server/common/utils/env';
import type { ProbeErrorKind, WizardModelsResult } from '@shared/setup-wizard';

const logger = new Logger('SetupModelProbe');

/**
 * 体检用的模型端点探针（自部署专属）。
 *
 * 三条原则：
 * 1. **`GET /models` 不是判据**：不少 OpenAI 兼容网关（含客户在用的这个）不实现它，
 *    只提供 `/chat/completions` 与 `/embeddings`；把 405 当告警会让告警失去意义。
 * 2. **真实调用才是依据**：1 token 的 chat + 一条短文本 embedding，代价可忽略。
 * 3. **5 分钟缓存 + 单飞**：体检页会被反复刷新；缓存让「第 3 组（向量契约）」与
 *    「第 10 组（模型连通）」共用同一次探测，不会一次体检打两遍模型。
 * 4. **传输层必须是 axios**（v1.62.1）：客户网关（`https://aiplus.example-airline.com.cn:8443/v1`）
 *    上 node 全局 `fetch` 会**挂死**（同一 body 20s 仍 TimeoutError），axios 同一端点冷启动
 *    10–14s 正常返回；业务侧 chat 一直走 axios，探针必须与它同源。
 */

const CACHE_TTL_MS = 5 * 60 * 1000;
/**
 * 探测超时缺省 30s。
 *
 * 为什么不是 5s/20s：同一端点实测冷启动 10–14s（fetch 下 20s 仍失败），20s 余量太薄；
 * 需要更短/更长的部署用 `SETUP_MODEL_PROBE_TIMEOUT_MS` 覆盖。
 */
const DEFAULT_TIMEOUT_MS = 30000;
/** 冷启动超时后第二次基本能成功，退避一下再重试 */
const RETRY_DELAY_MS = 300;

/** 探测目标配置：缺省取自进程环境，向导传入用户刚填的参数 */
export interface ProbeConfig {
  baseUrl: string;
  apiKey: string;
  /** 缺省回落 baseUrl / apiKey；显式拆分嵌入服务时由调用方填入 */
  embedBaseUrl: string;
  embedApiKey: string;
  chatModel: string;
  embedModel: string;
}

export interface ProbeServiceConfig {
  baseUrl: string;
  apiKey: string;
}

export interface EmbedProbe {
  /** LLM_BASE_URL 与 LLM_EMBED_MODEL 都读到了 */
  configured: boolean;
  ok: boolean;
  status: number | null;
  dims: number | null;
  expectedDims: number;
  error: string | null;
  errorKind: ProbeErrorKind | null;
  probedAt: string;
}

export interface ChatProbe {
  configured: boolean;
  ok: boolean;
  status: number | null;
  model: string;
  error: string | null;
  errorKind: ProbeErrorKind | null;
  probedAt: string;
}

export interface ModelsProbe {
  /** 端点提供模型列表（200 且有 data 数组） */
  supported: boolean;
  status: number | null;
  count: number;
  error: string | null;
}

interface CacheEntry<T> {
  at: number;
  promise: Promise<T>;
  /** 解析后的结果（status 接口只读它，绝不因为查询状态去调模型） */
  value?: T;
}

let embedEntry: CacheEntry<EmbedProbe> | null = null;
let chatEntry: CacheEntry<ChatProbe> | null = null;
let modelsEntry: CacheEntry<ModelsProbe> | null = null;

function baseUrl(): string {
  return (process.env.LLM_BASE_URL ?? '').trim().replace(/\/+$/u, '');
}

function apiKey(): string {
  return (process.env.LLM_API_KEY ?? '').trim();
}

/** 体检路径的缺省配置：完全等于「当前进程环境」 */
export function envProbeConfig(): ProbeConfig {
  const sharedBase: string = baseUrl();
  const sharedKey: string = apiKey();
  return {
    baseUrl: sharedBase,
    apiKey: sharedKey,
    embedBaseUrl: (process.env.LLM_EMBED_BASE_URL ?? '').trim().replace(/\/+$/u, '') || sharedBase,
    embedApiKey: (process.env.LLM_EMBED_API_KEY ?? '').trim() || sharedKey,
    chatModel: (process.env.LLM_CHAT_MODEL ?? '').trim(),
    embedModel: (process.env.LLM_EMBED_MODEL ?? '').trim(),
  };
}

export function probeTimeoutMs(): number {
  return readIntEnv('SETUP_MODEL_PROBE_TIMEOUT_MS', DEFAULT_TIMEOUT_MS, true);
}

export function probeCacheTtlMs(): number {
  return CACHE_TTL_MS;
}

/** 清缓存（单测用；运行期不需要，5 分钟自然过期） */
export function resetModelProbeCache(): void {
  embedEntry = null;
  chatEntry = null;
  modelsEntry = null;
}

interface HttpOutcome {
  status: number;
  body: unknown;
}

export interface ProbeHttpInit {
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: unknown;
  timeoutMs: number;
}

export type ProbeTransport = (
  url: string,
  init: ProbeHttpInit,
) => Promise<HttpOutcome>;

/** 与业务侧 openai-compat provider 同一套 axios 调用参数（头 + 超时，无自定义 agent） */
const axiosTransport: ProbeTransport = async (url, init) => {
  const response = await axios.request({
    url,
    method: init.method,
    headers: init.headers,
    data: init.body,
    timeout: init.timeoutMs,
    // 非 2xx 也要拿到状态码与响应体：405 属正常、判据在调用方
    validateStatus: (): boolean => true,
  });
  return { status: response.status, body: response.data };
};

let transport: ProbeTransport = axiosTransport;

/** 测试注入点：生产固定 axios；单测用它验重试与错误分类，业务代码不要调用 */
export function setProbeTransport(next: ProbeTransport | null): void {
  transport = next ?? axiosTransport;
}

function delay(ms: number): Promise<void> {
  return new Promise<void>((resolve: () => void): void => {
    setTimeout(resolve, ms);
  });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** axios 把错误码放在顶层 `code`，undici 放在 cause 链 */
function errorCodeOf(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const code: unknown = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) return code;
  }
  return causeCodeOf(error);
}

/** 可重试的传输失败：超时/连不上/连接被重置（有 HTTP 响应的一律不重试） */
const TRANSIENT_ERROR_CODES: readonly string[] = [
  'ECONNABORTED',
  'ETIMEDOUT',
  'ECONNRESET',
  'EPIPE',
  'EAI_AGAIN',
  'ERR_NETWORK',
  'ENOTFOUND',
  'ECONNREFUSED',
];

function isTransientTransportError(error: unknown): boolean {
  if (typeof error === 'object' && error !== null) {
    if ((error as { response?: unknown }).response !== undefined) return false;
  }
  if (TRANSIENT_ERROR_CODES.includes(errorCodeOf(error))) return true;
  return /timeout/iu.test(messageOf(error));
}

/**
 * 单次探测请求（失败自动重试一次）。
 *
 * 重试只针对**没有拿到 HTTP 响应**的传输失败：4xx/5xx 是网关的明确答复，重试只会加倍
 * 等待；冷启动超时才是重试的真实收益场景。
 */
async function callJson(
  service: ProbeServiceConfig,
  path: string,
  init: { method: 'GET' | 'POST'; body?: unknown },
): Promise<HttpOutcome> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const key: string = service.apiKey;
  if (key.length > 0) headers.Authorization = `Bearer ${key}`;
  const request: ProbeHttpInit = {
    method: init.method,
    headers,
    body: init.body,
    timeoutMs: probeTimeoutMs(),
  };
  const url: string = `${service.baseUrl}${path}`;
  try {
    return await transport(url, request);
  } catch (error: unknown) {
    if (!isTransientTransportError(error)) throw error;
    logger.warn(
      `[setup] 模型探测首次失败（${path}）：${messageOf(error)}；` +
        `${String(RETRY_DELAY_MS)}ms 后重试一次`,
    );
    await delay(RETRY_DELAY_MS);
    return await transport(url, request);
  }
}

/** 能说明「连不上」的底层错误码（undici 把真正原因藏在 cause 链里） */
const CONNECT_ERROR_CODES: readonly string[] = [
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNRESET',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'CERT_HAS_EXPIRED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
];

function causeCodeOf(error: unknown): string {
  let current: unknown = error;
  for (let depth = 0; depth < 4; depth += 1) {
    if (typeof current !== 'object' || current === null) break;
    const code: unknown = (current as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return '';
}

/**
 * 失败分类：超时与连接失败给不同的下一步。
 *
 * 用户要求（v1.62.0）：**必须区分**「超时」与「连接失败」，且超时提示
 * 「首次调用可能较慢，可重试」——冷启动 13.67s 的端点配 5s 超时，会把正常
 * 部署误报成模型不通。
 */
export function classifyProbeError(error: unknown): {
  kind: ProbeErrorKind;
  message: string;
} {
  const name: string = error instanceof Error ? error.name : '';
  const code: string = errorCodeOf(error);
  const timedOut: boolean =
    code === 'ECONNABORTED' ||
    code === 'ETIMEDOUT' ||
    name === 'TimeoutError' ||
    name === 'AbortError' ||
    /timeout/iu.test(messageOf(error));
  if (timedOut) {
    return {
      kind: 'timeout',
      message:
        `探测超时：${String(probeTimeoutMs())}ms 内未返回。` +
        '首次调用模型可能较慢（冷启动），可直接重试；若持续超时请检查网络与端点',
    };
  }
  if (name === 'TypeError' || CONNECT_ERROR_CODES.includes(code)) {
    return {
      kind: 'connect',
      message:
        `连接失败${code.length > 0 ? `（${code}）` : ''}：` +
        '请检查模型服务地址、端口、网络与证书是否可达',
    };
  }
  return {
    kind: 'other',
    message:
      error instanceof Error ? `${error.name}: ${error.message}` : String(error),
  };
}

function embeddingOf(body: unknown): number[] | null {
  if (typeof body !== 'object' || body === null) return null;
  const data: unknown = (body as { data?: unknown }).data;
  if (Array.isArray(data) && data.length > 0) {
    const first: unknown = data[0];
    if (typeof first === 'object' && first !== null) {
      const vector: unknown = (first as { embedding?: unknown }).embedding;
      if (Array.isArray(vector)) return vector as number[];
    }
  }
  const direct: unknown = (body as { embedding?: unknown }).embedding;
  return Array.isArray(direct) ? (direct as number[]) : null;
}

async function embedProbeOnce(
  cfg: ProbeConfig = envProbeConfig(),
): Promise<EmbedProbe> {
  const expectedDims: number = readIntEnv('LLM_EMBED_DIMS', 1024);
  const model: string = cfg.embedModel;
  const probedAt = new Date().toISOString();
  if (cfg.embedBaseUrl.length === 0 || model.length === 0) {
    return {
      configured: false,
      ok: false,
      status: null,
      dims: null,
      expectedDims,
      error: 'LLM_EMBED_BASE_URL / LLM_BASE_URL 或 LLM_EMBED_MODEL 未设置',
      errorKind: 'config',
      probedAt,
    };
  }
  try {
    const outcome: HttpOutcome = await callJson(
      { baseUrl: cfg.embedBaseUrl, apiKey: cfg.embedApiKey },
      '/embeddings',
      {
        method: 'POST',
        body: { model, input: 'health probe' },
      },
    );
    if (outcome.status < 200 || outcome.status >= 300) {
      return {
        configured: true,
        ok: false,
        status: outcome.status,
        dims: null,
        expectedDims,
        error: `HTTP ${String(outcome.status)}`,
        errorKind: 'http',
        probedAt,
      };
    }
    const vector: number[] | null = embeddingOf(outcome.body);
    if (vector === null) {
      return {
        configured: true,
        ok: false,
        status: outcome.status,
        dims: null,
        expectedDims,
        error: '响应里没有 embedding 数组',
        errorKind: 'shape',
        probedAt,
      };
    }
    return {
      configured: true,
      ok: true,
      status: outcome.status,
      dims: vector.length,
      expectedDims,
      error: null,
      errorKind: null,
      probedAt,
    };
  } catch (error) {
    const failure = classifyProbeError(error);
    return {
      configured: true,
      ok: false,
      status: null,
      dims: null,
      expectedDims,
      error: failure.message,
      errorKind: failure.kind,
      probedAt,
    };
  }
}

async function chatProbeOnce(
  cfg: ProbeConfig = envProbeConfig(),
): Promise<ChatProbe> {
  const model: string = cfg.chatModel;
  const probedAt = new Date().toISOString();
  if (cfg.baseUrl.length === 0 || model.length === 0) {
    return {
      configured: false,
      ok: false,
      status: null,
      model,
      error: 'LLM_BASE_URL 或 LLM_CHAT_MODEL 未设置',
      errorKind: 'config',
      probedAt,
    };
  }
  try {
    const outcome: HttpOutcome = await callJson(
      { baseUrl: cfg.baseUrl, apiKey: cfg.apiKey },
      '/chat/completions',
      {
        method: 'POST',
        body: {
          model,
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 1,
          temperature: 0,
        },
      },
    );
    if (outcome.status < 200 || outcome.status >= 300) {
      return {
        configured: true,
        ok: false,
        status: outcome.status,
        model,
        error: `HTTP ${String(outcome.status)}`,
        errorKind: 'http',
        probedAt,
      };
    }
    const choices: unknown = (outcome.body as { choices?: unknown } | null)
      ?.choices;
    if (!Array.isArray(choices) || choices.length === 0) {
      return {
        configured: true,
        ok: false,
        status: outcome.status,
        model,
        error: '响应里没有 choices 数组（网关可能不兼容 chat 协议）',
        errorKind: 'shape',
        probedAt,
      };
    }
    return {
      configured: true,
      ok: true,
      status: outcome.status,
      model,
      error: null,
      errorKind: null,
      probedAt,
    };
  } catch (error) {
    const failure = classifyProbeError(error);
    return {
      configured: true,
      ok: false,
      status: null,
      model,
      error: failure.message,
      errorKind: failure.kind,
      probedAt,
    };
  }
}

async function modelsProbeOnce(
  cfg: ProbeConfig = envProbeConfig(),
): Promise<ModelsProbe> {
  if (cfg.baseUrl.length === 0) {
    return { supported: false, status: null, count: 0, error: 'LLM_BASE_URL 未设置' };
  }
  try {
    const outcome: HttpOutcome = await callJson(
      { baseUrl: cfg.baseUrl, apiKey: cfg.apiKey },
      '/models',
      { method: 'GET' },
    );
    if (outcome.status < 200 || outcome.status >= 300) {
      return {
        supported: false,
        status: outcome.status,
        count: 0,
        error: `HTTP ${String(outcome.status)}`,
      };
    }
    const data: unknown = (outcome.body as { data?: unknown } | null)?.data;
    const list: unknown[] = Array.isArray(data) ? data : [];
    return { supported: true, status: outcome.status, count: list.length, error: null };
  } catch (error) {
    return {
      supported: false,
      status: null,
      count: 0,
      error: classifyProbeError(error).message,
    };
  }
}

function cached<T>(
  entry: CacheEntry<T> | null,
  run: () => Promise<T>,
): { entry: CacheEntry<T>; cachedEntry: boolean } {
  const now: number = Date.now();
  if (entry !== null && now - entry.at < CACHE_TTL_MS) {
    return { entry, cachedEntry: true };
  }
  return { entry: { at: now, promise: run() }, cachedEntry: false };
}

/** 嵌入探测（5 分钟缓存 + 单飞：并发调用共用同一个 promise） */
export function embeddingProbe(): Promise<EmbedProbe> {
  const picked = cached(embedEntry, embedProbeOnce);
  embedEntry = picked.entry;
  void picked.entry.promise.then(
    (value: EmbedProbe): void => {
      picked.entry.value = value;
    },
    (): void => undefined,
  );
  return picked.entry.promise;
}

/**
 * 只读缓存里的嵌入探测结果（含维度）。
 *
 * `GET /api/setup/status` 用它而不是 `embeddingProbe()`：状态查询必须零成本、
 * 零副作用，浏览器刷新两次就调两次模型不可接受。未探测或已过期返回 null。
 */
export function peekEmbeddingProbe(): EmbedProbe | null {
  if (embedEntry === null) return null;
  if (Date.now() - embedEntry.at >= CACHE_TTL_MS) return null;
  return embedEntry.value ?? null;
}

export function chatProbe(): Promise<ChatProbe> {
  const picked = cached(chatEntry, chatProbeOnce);
  chatEntry = picked.entry;
  return picked.entry.promise;
}

export function modelsProbe(): Promise<ModelsProbe> {
  const picked = cached(modelsEntry, modelsProbeOnce);
  modelsEntry = picked.entry;
  return picked.entry.promise;
}

/** 网关不实现模型列表：404/405 属正常，不能当告警 */
export function isModelsListUnsupported(status: number | null): boolean {
  return status === 404 || status === 405;
}

export interface ConfiguredProbeResult {
  chat: ChatProbe & { latencyMs: number | null };
  embed: EmbedProbe & { latencyMs: number | null };
}

/**
 * 向导专用：用**请求体里的**配置探一次。
 *
 * 三个必须：
 * - **不进缓存、不进单飞**：用户会连续改 baseUrl / 模型做对比，缓存会把上一次结果冒充这一次；
 * - **不写 process.env**：探测失败不应污染正在运行的配置；
 * - **并行**：chat 与 embed 互不依赖，串行等于白等一个超时。
 * 延迟只对成功步有意义（失败时 `error` 已说明原因，给个假延迟只会误导）。
 */
export async function probeWithConfig(
  cfg: ProbeConfig,
): Promise<ConfiguredProbeResult> {
  const chatStartedAt: number = Date.now();
  const embedStartedAt: number = Date.now();
  const [chat, embed] = await Promise.all([
    chatProbeOnce(cfg).then((result: ChatProbe) => ({
      ...result,
      latencyMs: result.ok ? Date.now() - chatStartedAt : null,
    })),
    embedProbeOnce(cfg).then((result: EmbedProbe) => ({
      ...result,
      latencyMs: result.ok ? Date.now() - embedStartedAt : null,
    })),
  ]);
  return { chat, embed };
}

/** 只探嵌入：选嵌入模型时自动取一次推荐维度，不额外消耗 chat 调用。 */
export async function probeEmbeddingWithConfig(
  cfg: ProbeConfig,
): Promise<EmbedProbe & { latencyMs: number | null }> {
  const startedAt: number = Date.now();
  const result: EmbedProbe = await embedProbeOnce(cfg);
  return {
    ...result,
    latencyMs: result.ok ? Date.now() - startedAt : null,
  };
}

function modelIdsOf(body: unknown): string[] {
  if (typeof body !== 'object' || body === null) return [];
  const data: unknown = (body as { data?: unknown }).data;
  if (!Array.isArray(data)) return [];
  const ids: string[] = [];
  for (const item of data) {
    const value: unknown = typeof item === 'string'
      ? item
      : typeof item === 'object' && item !== null
        ? (item as { id?: unknown; name?: unknown }).id
          ?? (item as { name?: unknown }).name
        : null;
    if (typeof value !== 'string') continue;
    const id: string = value.trim();
    if (id.length > 0) ids.push(id);
  }
  return [...new Set(ids)].sort((a: string, b: string) => a.localeCompare(b));
}

/** `POST /api/setup/wizard/list-models` 的服务端实现（绕开浏览器 CORS）。 */
export async function listModelsWithConfig(
  service: ProbeServiceConfig,
): Promise<WizardModelsResult> {
  const baseUrl: string = service.baseUrl.trim().replace(/\/+$/u, '');
  if (baseUrl.length === 0) {
    return {
      ok: false,
      status: null,
      models: [],
      error: '模型服务地址不能为空',
      errorKind: 'config',
    };
  }
  try {
    const outcome: HttpOutcome = await callJson(
      { baseUrl, apiKey: service.apiKey },
      '/models',
      { method: 'GET' },
    );
    if (outcome.status < 200 || outcome.status >= 300) {
      const unsupported: boolean = isModelsListUnsupported(outcome.status);
      return {
        ok: false,
        status: outcome.status,
        models: [],
        error: unsupported
          ? '该地址未提供 /models，请手动填写模型名'
          : `获取模型列表失败（HTTP ${String(outcome.status)}），可手动填写模型名`,
        errorKind: 'http',
      };
    }
    const body: unknown = outcome.body;
    const data: unknown = (body as { data?: unknown } | null)?.data;
    if (!Array.isArray(data)) {
      return {
        ok: false,
        status: outcome.status,
        models: [],
        error: '该地址未返回标准模型列表，请手动填写模型名',
        errorKind: 'shape',
      };
    }
    return {
      ok: true,
      status: outcome.status,
      models: modelIdsOf(body),
      error: null,
      errorKind: null,
    };
  } catch (error) {
    const failure = classifyProbeError(error);
    return {
      ok: false,
      status: null,
      models: [],
      error: failure.message,
      errorKind: failure.kind,
    };
  }
}
