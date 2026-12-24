import { axiosForBackend } from '@client/src/platform/http';
import { logger } from '@client/src/platform/logger';
import {
  describeApiError,
  type ApiErrorInfo,
} from '@shared/api-error-envelope';
import type { SetupStatus } from '@shared/setup-status';
import type {
  WizardApplyRequest,
  WizardApplyResult,
  WizardDimsGuidance,
  WizardEmbedProbeResult,
  WizardIssue,
  WizardModelsResult,
  WizardProbeResult,
  WizardValidateRequest,
  WizardValidateResult,
  WizardValues,
} from '@shared/setup-wizard';

/**
 * 安装向导前端 API（自部署专属）。
 *
 * 两条硬约束：
 * 1. **密钥只进不出**：解锁 token 存 sessionStorage 后只走请求头；页面任何位置
 *    都不渲染 token 或 apiKey 原文（apiKey 仅展示服务端回传的掩码）。
 * 2. **超时显式给足**：探测可能撞模型冷启动（实测 13.67s），apply 在未传
 *    modelDims 时服务端会再探一次，都远超 axios 默认值。
 */
export const WIZARD_TOKEN_STORAGE_KEY = 'beidou.setup-wizard.token';
export const WIZARD_TOKEN_HEADER = 'X-Setup-Token';

const STATUS_TIMEOUT_MS = 15_000;
// 服务端单次 30s 超时 + 失败重试一次（chat/embed 并行），最坏 ≈ 60.3s
const PROBE_TIMEOUT_MS = 90_000;
const APPLY_TIMEOUT_MS = 180_000;
const TOKEN_CHECK_TIMEOUT_MS = 20_000;

export interface SetupStatusAvailability {
  available: boolean;
  status: SetupStatus | null;
}

export interface WizardErrorInfo extends ApiErrorInfo {
  issues: WizardIssue[];
  guidance: WizardDimsGuidance | null;
  retryAfterMs: number | null;
}

function recordOf(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null) return null;
  return value as Record<string, unknown>;
}

function statusOf(error: unknown): number | null {
  const response = recordOf(recordOf(error)?.response);
  const status = response?.status;
  return typeof status === 'number' ? status : null;
}

function readToken(): string {
  try {
    return (sessionStorage.getItem(WIZARD_TOKEN_STORAGE_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

export function hasWizardToken(): boolean {
  return readToken().length > 0;
}

export function saveWizardToken(token: string): void {
  sessionStorage.setItem(WIZARD_TOKEN_STORAGE_KEY, token.trim());
}

export function clearWizardToken(): void {
  try {
    sessionStorage.removeItem(WIZARD_TOKEN_STORAGE_KEY);
  } catch {
    // 隐私模式下 sessionStorage 可能不可用：token 只留在内存态即可
  }
}

function tokenHeaders(): Record<string, string> {
  const token: string = readToken();
  return token.length > 0 ? { [WIZARD_TOKEN_HEADER]: token } : {};
}

/**
 * axiosForBackend 把 HTTP 403 当成功响应返回（沙箱 stack 行为），
 * 提前抛成带 response 的 Error，后续统一按同一个错误解析路径处理。
 */
function ensureOk(response: { status: number; data: unknown }, fallback: string): void {
  if (response.status >= 200 && response.status < 300) return;
  const error = new Error(fallback) as Error & {
    response?: { status: number; data: unknown };
  };
  error.response = { status: response.status, data: response.data };
  throw error;
}

function isSetupStatus(value: unknown): value is SetupStatus {
  const candidate = recordOf(value);
  if (candidate === null) return false;
  const state: unknown = candidate.state;
  return (
    (state === 'uninitialized' ||
      state === 'configuring' ||
      state === 'initialized') &&
    Array.isArray(candidate.missing) &&
    typeof candidate.configRev === 'string' &&
    typeof candidate.checkedAt === 'string'
  );
}

function isWizardIssue(value: unknown): value is WizardIssue {
  const candidate = recordOf(value);
  return (
    candidate !== null &&
    typeof candidate.field === 'string' &&
    typeof candidate.code === 'string' &&
    typeof candidate.message === 'string' &&
    (candidate.level === 'error' || candidate.level === 'warn')
  );
}

function detailsOf(error: unknown): Record<string, unknown> | null {
  const body = recordOf(recordOf(recordOf(error)?.response)?.data);
  const errorBody = recordOf(body?.error);
  const raw: unknown = errorBody?.details;
  if (typeof raw === 'string') {
    try {
      return recordOf(JSON.parse(raw));
    } catch {
      return null;
    }
  }
  return recordOf(raw);
}

/** 业务码在 envelope 的 details 里，issues / guidance 也只能从那里取 */
export function describeWizardError(
  error: unknown,
  fallback: string,
): WizardErrorInfo {
  const basic = describeApiError(error, fallback);
  const details = detailsOf(error);
  const issues: WizardIssue[] = Array.isArray(details?.issues)
    ? (details.issues as unknown[]).filter(isWizardIssue)
    : [];
  const guidance: WizardDimsGuidance | null =
    details?.guidance === 'rebuild-volume' || details?.guidance === 'migrate'
      ? details.guidance
      : null;
  const retryAfterMs: number | null =
    typeof details?.retryAfterMs === 'number' ? details.retryAfterMs : null;
  return { ...basic, issues, guidance, retryAfterMs };
}

export async function getSetupStatus(): Promise<SetupStatusAvailability> {
  try {
    const response = await axiosForBackend({
      url: '/api/setup/status',
      method: 'GET',
      timeout: STATUS_TIMEOUT_MS,
    });
    if (!isSetupStatus(response.data)) {
      return { available: false, status: null };
    }
    return { available: true, status: response.data };
  } catch (error) {
    if (statusOf(error) === 404) return { available: false, status: null };
    logger.error('读取安装状态失败', error);
    throw error;
  }
}

function valuesBody(values: WizardValues): WizardValues {
  const sameService: boolean = values.sameService ?? true;
  const body: WizardValues = {
    baseUrl: values.baseUrl.trim(),
    sameService,
    chatModel: values.chatModel.trim(),
    embedModel: values.embedModel.trim(),
  };
  const apiKey: string = (values.apiKey ?? '').trim();
  if (apiKey.length > 0) body.apiKey = apiKey;
  if (!sameService) {
    body.embedBaseUrl = (values.embedBaseUrl ?? '').trim();
    const embedApiKey: string = (values.embedApiKey ?? '').trim();
    if (embedApiKey.length > 0) body.embedApiKey = embedApiKey;
  }
  const consoleUsers: string = (values.consoleUsers ?? '').trim();
  if (consoleUsers.length > 0) body.consoleUsers = consoleUsers;
  return body;
}

/**
 * 解锁验证：用空值的 probe 打一发，只看鉴权闸门。
 *
 * 服务端 `checkAccess` 在参数校验之前执行，所以 400 `invalid_values`
 * 恰好证明 token 可用；真正带配置的探测不会在这里发生。
 */
export async function verifyWizardToken(): Promise<'ok' | 'already_initialized'> {
  const empty: WizardValues = { baseUrl: '', chatModel: '', embedModel: '' };
  try {
    const response = await axiosForBackend({
      url: '/api/setup/wizard/probe-model',
      method: 'POST',
      data: empty,
      headers: tokenHeaders(),
      timeout: TOKEN_CHECK_TIMEOUT_MS,
    });
    ensureOk(response, '解锁失败');
    return 'ok';
  } catch (error) {
    const status: number | null = statusOf(error);
    if (status === 400) return 'ok';
    if (status === 409) return 'already_initialized';
    throw error;
  }
}

export async function listWizardModels(input: {
  baseUrl: string;
  apiKey?: string;
  service?: 'chat' | 'embed';
}): Promise<WizardModelsResult> {
  const body: { baseUrl: string; apiKey?: string; service?: 'chat' | 'embed' } = {
    baseUrl: input.baseUrl.trim(),
    service: input.service,
  };
  const apiKey: string = (input.apiKey ?? '').trim();
  if (apiKey.length > 0) body.apiKey = apiKey;
  const response = await axiosForBackend({
    url: '/api/setup/wizard/list-models',
    method: 'POST',
    data: body,
    headers: tokenHeaders(),
    timeout: PROBE_TIMEOUT_MS,
  });
  ensureOk(response, '获取模型列表失败');
  return response.data as WizardModelsResult;
}

export async function probeWizardEmbedding(input: {
  baseUrl: string;
  apiKey?: string;
  embedModel: string;
}): Promise<WizardEmbedProbeResult> {
  const body: { baseUrl: string; apiKey?: string; embedModel: string } = {
    baseUrl: input.baseUrl.trim(),
    embedModel: input.embedModel.trim(),
  };
  const apiKey: string = (input.apiKey ?? '').trim();
  if (apiKey.length > 0) body.apiKey = apiKey;
  const response = await axiosForBackend({
    url: '/api/setup/wizard/probe-embedding',
    method: 'POST',
    data: body,
    headers: tokenHeaders(),
    timeout: PROBE_TIMEOUT_MS,
  });
  ensureOk(response, '嵌入模型维度探测失败');
  return response.data as WizardEmbedProbeResult;
}

export async function probeWizardModel(
  values: WizardValues,
): Promise<WizardProbeResult> {
  const response = await axiosForBackend({
    url: '/api/setup/wizard/probe-model',
    method: 'POST',
    data: valuesBody(values),
    headers: tokenHeaders(),
    timeout: PROBE_TIMEOUT_MS,
  });
  ensureOk(response, '模型探测失败');
  return response.data as WizardProbeResult;
}

export async function validateWizard(
  input: WizardValidateRequest,
): Promise<WizardValidateResult> {
  const body: WizardValidateRequest = {
    ...valuesBody(input),
    modelDims: input.modelDims ?? null,
  };
  const response = await axiosForBackend({
    url: '/api/setup/wizard/validate',
    method: 'POST',
    data: body,
    headers: tokenHeaders(),
    timeout: PROBE_TIMEOUT_MS,
  });
  ensureOk(response, '配置校验失败');
  return response.data as WizardValidateResult;
}

export async function applyWizard(
  input: WizardApplyRequest,
): Promise<WizardApplyResult> {
  const body: WizardApplyRequest = {
    ...valuesBody(input),
    modelDims: input.modelDims ?? null,
  };
  const response = await axiosForBackend({
    url: '/api/setup/wizard/apply',
    method: 'POST',
    data: body,
    headers: tokenHeaders(),
    timeout: APPLY_TIMEOUT_MS,
  });
  ensureOk(response, '保存配置失败');
  return response.data as WizardApplyResult;
}
