/**
 * 登录页地址的构造与校验（自部署登录闭环共用）。
 *
 * 为什么要单点：向导「自动重启生效」后、门禁拦未登录请求时、登录页读参数时
 * 都要拼 `/login?...`。三处各拼一次就会出现「token 被带进地址栏」「next 被
 * 拼成外站」这类问题——口令与安装 token 都不该在 URL 留痕。
 */

export const LOGIN_PATH = '/login';

/** 不应出现在登录页地址里的参数：安装 token、口令类、以及登录页自己的标记 */
const RESERVED_PARAMS = ['t', 'token', 'setup', 'intro', 'next'];

function isSafeInternalPath(value: string): boolean {
  return value.startsWith('/') && !value.startsWith('//') && !value.startsWith(LOGIN_PATH);
}

/** `next` 只接受站内路径，其余一律回控制台根，避免开放重定向 */
export function safeNext(raw: string | null | undefined): string {
  const value: string = (raw ?? '').trim();
  if (value.length === 0) return '/';
  return isSafeInternalPath(value) ? value : '/';
}

/** 当前页面的 `next` 值；登录页自身不产生 next（否则会自己指自己） */
export function nextTargetOf(pathname: string, search: string): string | null {
  if (pathname === LOGIN_PATH) return null;
  const target: string = `${pathname}${search}`;
  return isSafeInternalPath(pathname) ? target : null;
}

/**
 * `/login` 的完整地址。
 *
 * - `setupDone`：显示「初始化已完成，请用第 4 步设置的账号登录」；
 * - `carrySearch`：把来源页面的查询串带过来（剔除 token 与保留参数）；
 * - `next`：登录成功后回到哪里。
 */
export function loginHref(input: {
  setupDone?: boolean;
  next?: string | null;
  carrySearch?: string;
}): string {
  const params = new URLSearchParams(input.carrySearch ?? '');
  for (const key of RESERVED_PARAMS) params.delete(key);
  if (input.setupDone === true) params.set('setup', 'done');
  const next: string | null = input.next ?? null;
  if (next !== null) params.set('next', next);
  const query: string = params.toString();
  return query.length > 0 ? `${LOGIN_PATH}?${query}` : LOGIN_PATH;
}
