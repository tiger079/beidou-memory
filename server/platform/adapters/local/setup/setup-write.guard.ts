import { readIntEnv } from '@server/common/utils/env';
import { readAccounts } from '../local-session';
import {
  SETUP_ACTION_META,
  SETUP_DESTRUCTIVE_ACTIONS,
  SETUP_FIX_ACTIONS,
  SETUP_WRITE_LOCKING_ACTIONS,
  isSetupDestructive,
  isSetupFixAction,
  type SetupAuthMode,
  type SetupFixAction,
  type SetupGuardInfo,
} from './setup.types';

/**
 * 修复动作的鉴权判定（纯函数，可单测；不依赖 Nest 上下文）。
 *
 * 为什么不是一次性 token：控制台现有接口本来就能删库 / 整库导入，
 * 同一威胁模型下 token 不提升安全性，只把「一键修复」变成「先翻容器日志」。
 * 因此：
 * - 配置了 `CONSOLE_USERS` → 要求登录会话（cookie + CSRF 双提交由既有中间件负责）；
 * - 未配置（免登录内网模式）→ 要求 `X-Setup-Confirm: <action>` 请求头，并打 WARN；
 * - 破坏性动作（`rebuild-ann-columns` / `reindex-ann-invalid`）额外要求
 *   请求体 `confirm: "<action>"`；
 * - `SETUP_TOKEN` 是可选项：设置了才校验，未设置不启用。
 */

export const SETUP_CONFIRM_HEADER = 'x-setup-confirm';
export const SETUP_TOKEN_HEADER = 'x-setup-token';
export const SETUP_EXPLAIN_TIMEOUT_ENV = 'SETUP_EXPLAIN_TIMEOUT_MS';
export const DEFAULT_EXPLAIN_TIMEOUT_MS = 5000;

export interface SetupWriteInput {
  action: string;
  accountCount: number;
  userId: string | undefined;
  confirmHeader: string | undefined;
  confirmBody: string | undefined;
  tokenHeader: string | undefined;
  expectedToken: string;
}

export type SetupWriteDecision =
  | { allowed: true; action: SetupFixAction; authMode: SetupAuthMode }
  | {
      allowed: false;
      status: 400 | 401 | 403;
      code: string;
      message: string;
    };

export function decideSetupWrite(input: SetupWriteInput): SetupWriteDecision {
  if (!isSetupFixAction(input.action)) {
    return {
      allowed: false,
      status: 400,
      code: 'invalid_action',
      message: `未知修复动作：${input.action}。可用：${SETUP_FIX_ACTIONS.join(' / ')}`,
    };
  }

  const expectedToken: string = input.expectedToken.trim();
  if (expectedToken.length > 0 && (input.tokenHeader ?? '').trim() !== expectedToken) {
    return {
      allowed: false,
      status: 403,
      code: 'invalid_token',
      message: `已配置 SETUP_TOKEN，请求必须带正确的 ${SETUP_TOKEN_HEADER} 请求头`,
    };
  }

  let authMode: SetupAuthMode;
  if (input.accountCount > 0) {
    if (input.userId === undefined || input.userId.length === 0) {
      return {
        allowed: false,
        status: 401,
        code: 'login_required',
        message: '已配置 CONSOLE_USERS，修复动作需要登录会话',
      };
    }
    authMode = 'session';
  } else {
    if ((input.confirmHeader ?? '').trim() !== input.action) {
      return {
        allowed: false,
        status: 400,
        code: 'confirm_header_required',
        message: `免登录模式下修复动作要求请求头 ${SETUP_CONFIRM_HEADER}: ${input.action}`,
      };
    }
    authMode = 'header-confirm';
  }

  if (
    isSetupDestructive(input.action) &&
    (input.confirmBody ?? '').trim() !== input.action
  ) {
    return {
      allowed: false,
      status: 400,
      code: 'confirm_required',
      message: `破坏性动作 ${input.action} 需要请求体 confirm: "${input.action}"`,
    };
  }

  return { allowed: true, action: input.action, authMode };
}

/** 体检响应里回显的鉴权边界，便于部署方核对「到底需要什么」。 */
export function describeSetupGuard(): SetupGuardInfo {
  const accountCount: number = readAccounts().length;
  const token: string = (process.env.SETUP_TOKEN ?? '').trim();
  return {
    authMode: accountCount > 0 ? 'session' : 'header-confirm',
    tokenRequired: token.length > 0,
    explainTimeoutMs: readIntEnv(SETUP_EXPLAIN_TIMEOUT_ENV, DEFAULT_EXPLAIN_TIMEOUT_MS, true),
    destructiveActions: [...SETUP_DESTRUCTIVE_ACTIONS],
    writeLockingActions: [...SETUP_WRITE_LOCKING_ACTIONS],
    actions: SETUP_FIX_ACTIONS.map((id) => ({
      id,
      label: SETUP_ACTION_META[id].label,
      description: SETUP_ACTION_META[id].description,
      destructive: SETUP_ACTION_META[id].destructive,
      writeLocking: SETUP_ACTION_META[id].writeLocking,
      longRunning: SETUP_ACTION_META[id].longRunning,
      relatedChecks: [...SETUP_ACTION_META[id].relatedChecks],
    })),
  };
}
