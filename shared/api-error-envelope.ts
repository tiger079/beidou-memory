/**
 * 后端错误 envelope 的拆解：排障要的是 `code / message / jobId` 三样，
 * 而不是一句「请求失败」。
 *
 * 归属 `shared`：纯函数、零依赖，前端页面与 server 单测共用。
 *
 * 全局异常过滤器把 `HttpException` 统一成
 * `{ error: { code: <按状态码映射>, message, details: <原始响应 JSON 字符串> } }`，
 * 所以 `fix_in_progress`、`confirm_required` 这类**业务码在 details 里**，
 * `error.code` 只是 `CONFLICT` / `BAD_REQUEST` 这类状态码别名。两处都读，
 * 业务码优先——否则页面只能显示 "CONFLICT"，运维无法区分原因。
 */

export interface ApiErrorInfo {
  status: number | null;
  code: string;
  message: string;
  jobId: string | null;
}

interface RawRecord {
  [key: string]: unknown;
}

function asRecord(value: unknown): RawRecord | null {
  if (typeof value !== 'object' || value === null) return null;
  return value as RawRecord;
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function parseDetails(value: unknown): RawRecord | null {
  if (typeof value === 'string') {
    try {
      return asRecord(JSON.parse(value));
    } catch {
      return null;
    }
  }
  return asRecord(value);
}

/** 从哪些位置找业务码：details（原始响应体）> error.code > 顶层 code */
export function describeApiError(
  error: unknown,
  fallback: string,
): ApiErrorInfo {
  const outer = asRecord(error);
  const response = asRecord(outer?.response);
  const body = asRecord(response?.data);
  const errorBody = asRecord(body?.error);
  const details = parseDetails(errorBody?.details) ?? parseDetails(body?.details);

  const status =
    typeof response?.status === 'number' ? (response.status as number) : null;

  const code: string =
    asText(details?.code) ??
    asText(errorBody?.code) ??
    asText(body?.code) ??
    (status === null ? 'UNKNOWN' : `HTTP_${status}`);

  const message: string =
    asText(details?.message) ??
    asText(errorBody?.message) ??
    asText(body?.message) ??
    asText(outer?.message) ??
    fallback;

  const jobId: string | null =
    asText(details?.jobId) ?? asText(errorBody?.jobId) ?? null;

  return { status, code, message, jobId };
}

/** 同一个错误的一句话版（banner 用），保留三要素可读性 */
export function formatApiError(info: ApiErrorInfo, fallback: string): string {
  const parts: string[] = [info.message.length > 0 ? info.message : fallback];
  parts.push(`code=${info.code}`);
  if (info.status !== null) parts.push(`HTTP ${info.status}`);
  if (info.jobId !== null) parts.push(`jobId=${info.jobId}`);
  return parts.join(' · ');
}
