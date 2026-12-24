/**
 * 自部署地址拼接：同源 + 部署子路径（`CLIENT_BASE_PATH`，缺省 `/`）。
 * 外部绝对地址原样返回，便于接入卡里贴其它系统的链接。
 */
export function resolveAppUrl(path: string): string {
  if (/^https?:\/\//iu.test(path)) return path;
  const rawBase: string = process.env.CLIENT_BASE_PATH || '/';
  const base: string = rawBase.replace(/\/+$/u, '');
  const normalized: string = path.startsWith('/') ? path : `/${path}`;
  return `${window.location.origin}${base}${normalized}`;
}
