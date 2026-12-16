import { resolveAppUrl } from '@client/src/platform/resolve-app-url';

/**
 * 整页导航（v1.92.1）。
 *
 * 用途只有一类：跨过一次服务重启之后。此时 SPA 内存里的模块图 / 已缓存的
 * 动态 import 可能指向刚刚重启过的服务（失败结果还会被浏览器缓存），
 * 只有重新加载文档才能拿到干净的资源图。普通页面跳转仍用 React Router。
 */
export function hardNavigate(path: string): void {
  window.location.replace(resolveAppUrl(path));
}
