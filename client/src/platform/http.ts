/**
 * HTTP 出口（主线默认本地实现）。
 *
 * 默认走 `./local/http`：标准 axios 实例 + CSRF 双提交头 + **403 作为
 * fulfilled 响应返回**（`api/memory/http-guard.ts` 与各 api 文件依赖此语义）。
 *
 * 业务侧约定不变：读 `response.data` 前先看 `response.status === 403`。
 */
export { axiosForBackend } from './local/http';
