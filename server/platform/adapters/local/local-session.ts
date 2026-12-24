import {
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import bcrypt from 'bcryptjs';
import { readBoolEnv } from '@server/common/utils/env';

/**
 * 自部署会话：HMAC-SHA256 签名的无状态 cookie，不建用户表。
 *
 * 账号来源 `CONSOLE_USERS`（JSON 数组，口令可哈希）：
 *   [{"name":"admin","passwordHash":"$2b$12$..."}]
 *   [{"name":"admin","password":"强口令"}]        // 兼容旧配置，启动期告警
 * 未配置时退化为固定身份 `local-admin`（纯内网隔离场景），须在部署文档标注风险。
 *
 * `passwordHash` 支持 bcrypt（`$2a/$2b/$2y`）与 `scrypt$<salt>$<digest>`（node:crypto
 * 内置，无需额外工具），命中时优先于明文 `password`。
 *
 * 会话签名掺入 `SESSION_EPOCH`（缺省 1）：改这个值即让全部已签发 cookie 立即失效，
 * 用来弥补充状态 token 无法单个吊销的缺口（详见 deploy/docker/README.md）。
 *
 * 身份合同与平台一致：中间件把 `{ userId, userName }` 挂到 `req.userContext`，
 * 业务代码 7 个消费点只读 `userId`，零改动。
 */

export const SESSION_COOKIE = 'hm_session';
export const CSRF_COOKIE = 'hm-csrf';
export const CSRF_HEADER = 'x-hm-csrf-token';
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const DEFAULT_USER_ID = 'local-admin';

export interface ConsoleAccount {
  name: string;
  /** 明文口令（兼容旧配置；启动期会告警，示例值会被拒绝） */
  password?: string;
  /** bcrypt（$2a/$2b/$2y）或 `scrypt$<salt>$<digest>`；命中时优先于明文 */
  passwordHash?: string;
}

interface SessionPayload {
  sub: string;
  name: string;
  exp: number;
  epoch: number;
}

const DEFAULT_SESSION_EPOCH = 1;

/**
 * 示例口令黑名单只有一份定义（`shared/sample-secret.ts`）：
 * 启动期、向导表单、向导 validate/apply 必须同一口径，否则会出现
 * 「向导放行 → 重启起不来 → token 已销毁」的死局。
 */
export { isSampleSecret } from '@shared/sample-secret';

export function readAccounts(): ConsoleAccount[] {
  const raw: string = process.env.CONSOLE_USERS ?? '';
  if (raw.trim().length === 0) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item: unknown): ConsoleAccount[] => {
      if (typeof item !== 'object' || item === null) return [];
      const record = item as Record<string, unknown>;
      const name: unknown = record.name;
      const password: unknown = record.password;
      const passwordHash: unknown = record.passwordHash;
      if (typeof name !== 'string' || name.length === 0) return [];
      const plain: string =
        typeof password === 'string' && password.length > 0 ? password : '';
      const hashed: string =
        typeof passwordHash === 'string' && passwordHash.trim().length > 0
          ? passwordHash.trim()
          : '';
      if (plain.length === 0 && hashed.length === 0) return [];
      const account: ConsoleAccount = { name };
      if (plain.length > 0) account.password = plain;
      if (hashed.length > 0) account.passwordHash = hashed;
      return [account];
    });
  } catch {
    return [];
  }
}

/** 未配置账号时的固定身份（单用户内网部署） */
export function fallbackIdentity(): { userId: string; userName: string } {
  return {
    userId: process.env.LOCAL_ADMIN_USER ?? DEFAULT_USER_ID,
    userName: process.env.LOCAL_ADMIN_NAME ?? '本地管理员',
  };
}

function sessionSecret(): string {
  const secret: string = process.env.SESSION_SECRET ?? '';
  if (secret.trim().length === 0) {
    throw new Error(
      '自部署模式缺少 SESSION_SECRET：请提供一个随机字符串用于会话签名',
    );
  }
  return secret.trim();
}

function sign(body: string): string {
  return createHmac('sha256', sessionSecret()).update(body).digest('base64url');
}

export function issueSession(userId: string, userName: string): string {
  const payload: SessionPayload = {
    sub: userId,
    name: userName,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
    epoch: sessionEpoch(),
  };
  const body: string = Buffer.from(JSON.stringify(payload)).toString(
    'base64url',
  );
  return `${body}.${sign(body)}`;
}

export function verifySession(token: string): SessionPayload | null {
  const dot: number = token.lastIndexOf('.');
  if (dot <= 0) return null;
  const body: string = token.slice(0, dot);
  const signature: string = token.slice(dot + 1);
  const expected: string = sign(body);
  const left: Buffer = Buffer.from(signature);
  const right: Buffer = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    return null;
  }
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    );
    if (typeof payload !== 'object' || payload === null) return null;
    const record = payload as Record<string, unknown>;
    if (
      typeof record.sub !== 'string' ||
      typeof record.name !== 'string' ||
      typeof record.exp !== 'number'
    ) {
      return null;
    }
    // epoch 不匹配 = 部署者主动轮换了 SESSION_EPOCH，旧 cookie 全部作废
    if (record.epoch !== sessionEpoch()) return null;
    if (record.exp * 1000 < Date.now()) return null;
    return {
      sub: record.sub,
      name: record.name,
      exp: record.exp,
      epoch: record.epoch,
    };
  } catch {
    return null;
  }
}

export function verifyCredentials(
  accounts: ConsoleAccount[],
  name: string,
  password: string,
): ConsoleAccount | null {
  const target: Buffer = digestOf(password);
  for (const account of accounts) {
    if (account.name !== name) continue;
    if (verifyAccountPassword(account, password, target)) return account;
  }
  return null;
}

function verifyAccountPassword(
  account: ConsoleAccount,
  password: string,
  passwordDigest: Buffer,
): boolean {
  if (account.passwordHash !== undefined) {
    return verifyPasswordHash(password, account.passwordHash);
  }
  if (account.password === undefined) return false;
  return timingSafeEqual(passwordDigest, digestOf(account.password));
}

function digestOf(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/**
 * 校验口令哈希：bcrypt（`$2a$/$2b$/$2y$`）或 `scrypt$<salt>$<digest>`（base64url）。
 * 格式不认识一律返回 false（fail-closed），不抛错到请求层。
 */
export function verifyPasswordHash(password: string, hash: string): boolean {
  if (/^\$2[aby]\$/.test(hash)) {
    try {
      return bcrypt.compareSync(password, hash);
    } catch {
      return false;
    }
  }
  const scrypt = parseScryptHash(hash);
  if (scrypt === null) return false;
  const actual: Buffer = scryptSync(password, scrypt.salt, scrypt.digest.length);
  return timingSafeEqual(actual, scrypt.digest);
}

function parseScryptHash(
  hash: string,
): { salt: string; digest: Buffer } | null {
  if (!hash.startsWith('scrypt$')) return null;
  const parts: string[] = hash.split('$');
  if (parts.length !== 3) return null;
  const salt: string = parts[1] ?? '';
  const encoded: string = parts[2] ?? '';
  if (salt.length === 0 || encoded.length === 0) return null;
  try {
    const digest: Buffer = Buffer.from(encoded, 'base64url');
    if (digest.length < 16) return null;
    return { salt, digest };
  } catch {
    return null;
  }
}

/** 启动期用它拒绝「写得像哈希但根本验不了」的配置，避免登录永远失败 */
export function isSupportedPasswordHash(hash: string): boolean {
  if (/^\$2[aby]\$/.test(hash)) return true;
  return parseScryptHash(hash) !== null;
}

/** 会话签名用的代际值：轮换它等于强制全体下线 */
export function sessionEpoch(): number {
  const raw: string = (process.env.SESSION_EPOCH ?? '').trim();
  if (raw.length === 0) return DEFAULT_SESSION_EPOCH;
  const parsed: number = Number(raw);
  return Number.isFinite(parsed) && parsed > 0
    ? Math.floor(parsed)
    : DEFAULT_SESSION_EPOCH;
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const eq: number = part.indexOf('=');
    if (eq <= 0) continue;
    const key: string = part.slice(0, eq).trim();
    const value: string = part.slice(eq + 1).trim();
    if (key.length === 0) continue;
    // 同域下别的项目写入的坏 cookie（如 `foo=%`）不能拖垮本应用整站请求：
    // 单条 decode 失败就保留原始值，不抛 URIError。
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

export function newCsrfToken(): string {
  return randomBytes(24).toString('base64url');
}

/** 写方法统一要求双提交 CSRF（与前端 shim 的请求头约定一致） */
export function requiresCsrf(method: string): boolean {
  const verb: string = method.toUpperCase();
  return (
    verb === 'POST' ||
    verb === 'PUT' ||
    verb === 'PATCH' ||
    verb === 'DELETE'
  );
}

export function sessionCookieOptions(): {
  httpOnly: boolean;
  sameSite: 'lax';
  path: string;
  maxAge: number;
  secure: boolean;
} {
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS * 1000,
    secure: readBoolEnv('COOKIE_SECURE', false),
  };
}
