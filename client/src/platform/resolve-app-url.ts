/**
 * 绝对地址出口（主线默认本地实现）。
 *
 * 默认走 `./local/resolve-app-url`：同源 + 部署子路径（`CLIENT_BASE_PATH`）。
 */
export { resolveAppUrl } from './local/resolve-app-url';
