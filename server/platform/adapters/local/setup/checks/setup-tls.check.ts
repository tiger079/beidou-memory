import { readBoolEnv, readRawEnv } from '@server/common/utils/env';
import type {
  SetupFinding,
  SetupGroupResult,
  SetupRequestFacts,
} from '../setup.types';

/**
 * TLS / Cookie 形态体检（v1.78.4，归属 `local`）。
 *
 * 只做一件事：把「当前这次请求的协议」和「`COOKIE_SECURE` 的取值」对起来看，
 * 因为这两者的错配是内网 HTTPS 上线最贵的坑——`COOKIE_SECURE=true` 但用户走 http 时，
 * 浏览器会**拒收** Secure cookie，登录接口返回 200、后续请求却全部 401，
 * 页面表现为「登录成功后立刻退回登录页」，日志里没有任何错误。
 *
 * 判定矩阵（`req.protocol` 已受 `app.set('trust proxy', true)` 影响，
 * 反代透传 `X-Forwarded-Proto` 时它就是真实客户端协议）：
 *
 * | 请求协议 | COOKIE_SECURE | 结论 | 理由 |
 * |---|---|---|---|
 * | https | true  | ok        | 正确组合 |
 * | https | false | warn      | 能用，但 cookie 无 Secure，明文回环可被带上 |
 * | http  | true  | **fail**  | 登录态直接失效（本组存在的理由） |
 * | http  | false | ok(info)  | 内网/调试正常；对外暴露必须补 TLS |
 *
 * **不给 fixAction（有意）**：改 `COOKIE_SECURE` 要重写环境变量并重启容器，
 * 而「该开还是该关」取决于部署是否真要上 TLS——自动改错一次就是把所有人挡在登录页外。
 * 因此只输出可执行的处置步骤，由运维决定。
 */
export function collectTlsCookie(
  facts: SetupRequestFacts | null,
): SetupGroupResult {
  if (facts === null) {
    return {
      status: 'unknown',
      findings: [
        {
          code: 'tls_no_request_context',
          message:
            '本次体检没有请求上下文（后台任务/快照调用），无法判定当前协议；请在浏览器里打开体检页再看这一组',
          severity: 'info',
        },
      ],
      fixActions: [],
      detail: { note: '无请求上下文' },
    };
  }

  const cookieSecure: boolean = readBoolEnv('COOKIE_SECURE', false);
  const cookieRaw: string = readRawEnv('COOKIE_SECURE');
  const protocol: string = facts.protocol.toLowerCase();
  const isHttps: boolean = protocol === 'https';
  const proxied: boolean =
    facts.forwardedFor !== null && facts.forwardedFor !== '';
  const forwardedProto: string | null = facts.forwardedProto;

  const detail: Record<string, unknown> = {
    protocol,
    secure: facts.secure,
    cookieSecure,
    cookieSecureRaw: cookieRaw === '' ? '(未设置，按 false)' : cookieRaw,
    host: facts.host,
    forwardedProto,
    forwardedFor: facts.forwardedFor,
  };

  const findings: SetupFinding[] = [];

  if (isHttps && cookieSecure) {
    findings.push({
      code: 'tls_ok',
      message: `HTTPS + 会话 cookie 带 Secure，组合正确（协议 ${protocol}）`,
      severity: 'info',
    });
    return { status: 'ok', findings, fixActions: [], detail };
  }

  if (isHttps && !cookieSecure) {
    findings.push({
      code: 'cookie_not_secure_on_https',
      message:
        '当前是 HTTPS，但 COOKIE_SECURE=false：会话 cookie 不带 Secure，浏览器仍会在明文 http 回环上发送它。' +
        '请在 .env（或向导写入的 config/runtime.env）里设 COOKIE_SECURE=true 后重启容器，再用 https 访问确认登录态保持。',
      severity: 'warn',
    });
    return { status: 'warn', findings, fixActions: [], detail };
  }

  if (!isHttps && cookieSecure) {
    findings.push({
      code: 'cookie_secure_on_http',
      message:
        'COOKIE_SECURE=true 但本次请求是 http：浏览器会拒收 Secure cookie，' +
        '表现为「登录接口返回成功、随后仍然未登录」（登录态直接失效，日志里看不到错误）。' +
        '两种处置：① 用 https 访问（按 deploy/docker/README.md「HTTPS / 反向代理」配反代）；' +
        '② 暂时保持明文 http 部署，则把 COOKIE_SECURE 改为 false 并重启容器。',
      severity: 'fail',
    });
    detail.hint = 'cookie_secure_requires_https';
    return { status: 'fail', findings, fixActions: [], detail };
  }

  findings.push({
    code: 'plain_http_no_secure_cookie',
    message:
      '当前是明文 http，COOKIE_SECURE=false：内网/调试部署属正常组合。' +
      '若这台机器要对办公网或更远的网络开放，请配 TLS 并同步把 COOKIE_SECURE 置 true。',
    severity: 'info',
  });

  if (proxied && (forwardedProto === null || forwardedProto === '')) {
    findings.push({
      code: 'proxy_missing_forwarded_proto',
      message:
        '请求带着 X-Forwarded-For 但没有 X-Forwarded-Proto：应用侧已开 trust proxy，' +
        '缺少该头时 req.protocol 会退回 http，会话/重定向与 Secure 判定都会按明文处理。' +
        '反代必须显式设置该头（覆盖而不是追加），见 deploy/docker/README.md「HTTPS / 反向代理」。',
      severity: 'warn',
    });
    return { status: 'warn', findings, fixActions: [], detail };
  }

  return { status: 'ok', findings, fixActions: [], detail };
}
