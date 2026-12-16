import axios, {
  type AxiosInstance,
  type InternalAxiosRequestConfig,
} from 'axios';

/**
 * 自部署 HTTP 客户端：复刻平台 axiosForBackend 的两条关键语义。
 *
 * 1. 每个请求带 CSRF 双提交头（cookie `hm-csrf` → header `x-hm-csrf-token`）。
 * 2. **403 作为 fulfilled 响应返回** —— 业务层（http-guard.ts 与各 api 文件）
 *    都按 `response.status === 403` 判断，换成 reject 会破坏错误文案链。
 *
 * 其余状态码与网络错误保持 axios 默认（2xx 成功、其他 reject）。
 */

const CSRF_COOKIE = 'hm-csrf';
const CSRF_HEADER = 'x-hm-csrf-token';

function readCookie(name: string): string {
  const target = `${name}=`;
  for (const part of document.cookie.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(target)) {
      return decodeURIComponent(trimmed.slice(target.length));
    }
  }
  return '';
}

function attachCsrf(config: InternalAxiosRequestConfig): InternalAxiosRequestConfig {
  const token = readCookie(CSRF_COOKIE);
  if (token.length > 0) {
    config.headers.set(CSRF_HEADER, token);
  }
  return config;
}

export function createBackendClient(baseURL = '/'): AxiosInstance {
  const instance = axios.create({
    baseURL,
    withCredentials: true,
    validateStatus: (status: number): boolean =>
      (status >= 200 && status < 300) || status === 403,
  });
  instance.interceptors.request.use(attachCsrf);
  return instance;
}

export const axiosForBackend: AxiosInstance = createBackendClient();
