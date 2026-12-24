/**
 * axiosForBackend 会把 403 作为 fulfilled 响应返回，读 data 前必须显式拦截。
 *
 * 文案优先取服务端原文：403 不只有「无权」一种成因——CSRF cookie 过期时
 * 服务端返回的是「CSRF 校验失败，请刷新页面后重试」，统一显示成「无权」
 * 会把一个刷新就能自助恢复的问题误导成权限问题。
 */
export const FORBIDDEN_MESSAGE = '当前账号无权执行该治理操作（403）';

interface ForbiddenBody {
  error?: { message?: string };
}

export interface ForbiddenResponse {
  status: number;
  data?: ForbiddenBody | null;
}

export function assertNotForbidden(
  response: ForbiddenResponse,
  fallback: string = FORBIDDEN_MESSAGE,
): void {
  if (response.status !== 403) return;
  const serverMessage: string | undefined = response.data?.error?.message;
  throw new Error(
    serverMessage !== undefined && serverMessage.length > 0
      ? serverMessage
      : fallback,
  );
}
