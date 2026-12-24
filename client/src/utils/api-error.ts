import { isAxiosError } from 'axios';

interface ApiErrorBody {
  error?: { message?: string; fieldErrors?: Record<string, string[]> };
}

/**
 * 错误文案唯一出口：优先后端 error.message，其次第一条 fieldErrors，
 * 再其次本地抛出的 Error（如 403 拦截），最后才是兜底文案。
 * 不使用 axios 的 error.message，避免把 "Request failed with status code 500" 展示给用户。
 */
export function getErrorMessage(err: unknown, fallback: string): string {
  if (isAxiosError<ApiErrorBody>(err)) {
    const body = err.response?.data?.error;
    const message: string | undefined = body?.message;
    if (message && message.length > 0) return message;
    const fieldErrors = body?.fieldErrors;
    if (fieldErrors) {
      for (const messages of Object.values(fieldErrors)) {
        const first: string | undefined = messages[0];
        if (first && first.length > 0) return first;
      }
    }
    return fallback;
  }
  if (err instanceof Error && err.message.length > 0) return err.message;
  return fallback;
}
