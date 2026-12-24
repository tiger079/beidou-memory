/**
 * 示例口令黑名单（安装向导与启动期校验共用一份）。
 *
 * 背景（v1.90.1 实测事故）：这些值公开写在 `deploy/docker/env.example` 里，
 * 直接拿去部署等于把控制台口令公开。启动期 `assertConsoleUsers` 会拒绝启动，
 * 而向导当时放行了 `password` —— 结果是「保存成功 → token 销毁 → 重启起不来」，
 * 用户既进不去也回不到向导。因此黑名单只能有一份定义，向导三层（表单、
 * validate、apply）都调这里，不允许各抄一份正则。
 */

const SAMPLE_SECRET_PATTERN =
  /^(?:change[-_]?me(?:[-_].*)?|changeme|password|passwd|admin|admin123|123456|secret)$/i;

/** 命中黑名单时的统一提示（前端行内错误与服务端 issue 文案同源） */
export const SAMPLE_SECRET_HINT =
  '示例口令（password / admin123 之类）：重启后 app 会拒绝启动，请换一个足够长的随机口令';

/** 带上账号名的一句话（服务端 issue / apply 拒绝共用） */
export function samplePasswordMessage(names: string[]): string {
  return `账号 ${names.join('、')} 的口令是${SAMPLE_SECRET_HINT}`;
}

export function isSampleSecret(value: string): boolean {
  return SAMPLE_SECRET_PATTERN.test(value.trim());
}

interface ConsoleAccountRecord {
  name?: unknown;
  password?: unknown;
}

/**
 * 从 `CONSOLE_USERS` 的 JSON 文本里挑出仍用示例口令的账号名。
 *
 * 解析失败或不是数组时返回空数组：形状问题由调用方各自的形状校验报，
 * 这里只负责「形状合法但口令是示例值」这一种额外风险。
 */
export function samplePasswordNamesOf(consoleUsersJson: string): string[] {
  const text: string = consoleUsersJson.trim();
  if (text.length === 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const names: string[] = [];
  for (const item of parsed) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as ConsoleAccountRecord;
    if (typeof record.password !== 'string') continue;
    if (!isSampleSecret(record.password)) continue;
    const name: string =
      typeof record.name === 'string' && record.name.trim().length > 0
        ? record.name.trim()
        : '(未命名账号)';
    names.push(name);
  }
  return names;
}
