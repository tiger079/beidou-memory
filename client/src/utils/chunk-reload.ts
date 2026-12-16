/**
 * 懒加载 chunk 失败的一次性自愈（v1.92.1）。
 *
 * 真实事故（自部署 18103，v1.91.0）：向导自动重启生效后，前端在重启窗口里
 * 拉 `LoginPage-*.js` 失败，浏览器会缓存这次失败的动态 import，之后不再重试
 * ——用户只能手动刷新。这里做两件事：
 * 1. 监听 Vite 的 `vite:preloadError`（预加载依赖失败时触发），一次性 reload；
 * 2. 给错误兜底页一个判定函数：消息是「动态导入失败」就一次性 reload。
 *
 * 「一次性」用 sessionStorage 时间戳守卫：30s 内最多 reload 一次，
 * 否则服务真挂时会把用户卷进无限刷新。
 */

const RELOAD_STAMP_KEY = 'beidou-chunk-reload-at';
const RELOAD_GUARD_MS = 30_000;

const CHUNK_FAILURE_PATTERN =
  /dynamically imported module|Importing a module script failed|error loading dynamically imported module/iu;

export function isChunkLoadFailure(message: string): boolean {
  return CHUNK_FAILURE_PATTERN.test(message);
}

/** 尝试为 chunk 失败 reload 一次；守卫窗口内或文档还没加载完时返回 false */
export function reloadOnceForChunkFailure(now: number = Date.now()): boolean {
  // 启动期（模块还在拉）出错不在这里刷：那会把「一次失败」放大成整页重来，
  // 交给 Vite overlay / 错误兜底页处理；只有页面已经跑起来、后续懒加载失败才自愈
  if (document.readyState !== 'complete') return false;
  let allowed = true;
  try {
    const raw: string | null = window.sessionStorage.getItem(RELOAD_STAMP_KEY);
    const last: number = raw === null ? 0 : Number(raw);
    allowed = !(Number.isFinite(last) && last > 0 && now - last < RELOAD_GUARD_MS);
    if (allowed) window.sessionStorage.setItem(RELOAD_STAMP_KEY, String(now));
  } catch {
    // sessionStorage 不可用（隐私模式/被禁用）时仍允许一次，退化成「可能多刷一次」
  }
  if (allowed) window.location.reload();
  return allowed;
}

/** 装一次即可；`preventDefault()` 阻止 Vite 把同一个错误再抛给调用方 */
export function installChunkReloadHandler(): void {
  window.addEventListener('vite:preloadError', (event: Event) => {
    event.preventDefault();
    reloadOnceForChunkFailure();
  });
}
