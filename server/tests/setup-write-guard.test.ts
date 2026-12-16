import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  decideSetupWrite,
  type SetupWriteInput,
} from '@server/platform/adapters/local/setup/setup-write.guard';
import {
  SETUP_DESTRUCTIVE_ACTIONS,
  SETUP_FIX_ACTIONS,
} from '@server/platform/adapters/local/setup/setup.types';

/**
 * 修复动作鉴权判定（v1.57.6 一期第 1 轮）。
 *
 * 这些断言是「一键修复」的安全边界：判定顺序错了会让免登录实例变成
 * 任何人都能建/删索引的 DDL 入口，或者让正常登录用户被无谓挡住。
 */

const BASE: SetupWriteInput = {
  action: 'create-ann-index',
  accountCount: 1,
  userId: 'local-admin',
  confirmHeader: undefined,
  confirmBody: undefined,
  tokenHeader: undefined,
  expectedToken: '',
};

function decide(overrides: Partial<SetupWriteInput>) {
  return decideSetupWrite({ ...BASE, ...overrides });
}

test('已登录 + 非破坏性动作：放行，模式 session', () => {
  const decision = decide({});
  assert.equal(decision.allowed, true);
  assert.equal(decision.allowed === true ? decision.authMode : '', 'session');
});

test('已配置账号但未登录：401 login_required', () => {
  const decision = decide({ userId: undefined });
  assert.equal(decision.allowed, false);
  assert.equal(decision.allowed === false ? decision.status : 0, 401);
  assert.equal(decision.allowed === false ? decision.code : '', 'login_required');
});

test('免登录模式缺 X-Setup-Confirm：400，且不因「无账号」直接放行', () => {
  const decision = decide({ accountCount: 0, userId: 'local-admin' });
  assert.equal(decision.allowed, false);
  assert.equal(decision.allowed === false ? decision.code : '', 'confirm_header_required');
});

test('免登录模式带匹配的 X-Setup-Confirm：放行，模式 header-confirm', () => {
  const decision = decide({
    accountCount: 0,
    userId: 'local-admin',
    confirmHeader: 'create-ann-index',
  });
  assert.equal(decision.allowed, true);
  assert.equal(decision.allowed === true ? decision.authMode : '', 'header-confirm');
});

test('免登录模式 header 与 action 不一致：拒绝（防复制粘贴错动作）', () => {
  const decision = decide({
    accountCount: 0,
    confirmHeader: 'rebuild-ann-columns',
  });
  assert.equal(decision.allowed, false);
  assert.equal(decision.allowed === false ? decision.status : 0, 400);
});

test('破坏性动作缺 body confirm：400 confirm_required（即便已登录）', () => {
  const decision = decide({ action: 'rebuild-ann-columns' });
  assert.equal(decision.allowed, false);
  assert.equal(decision.allowed === false ? decision.code : '', 'confirm_required');
});

test('破坏性动作 confirm 匹配：放行', () => {
  const decision = decide({
    action: 'rebuild-ann-columns',
    confirmBody: 'rebuild-ann-columns',
  });
  assert.equal(decision.allowed, true);
});

test('非破坏性动作带多余 confirm：不因多余字段被拒', () => {
  const decision = decide({ confirmBody: 'whatever' });
  assert.equal(decision.allowed, true);
});

test('未知动作：400 invalid_action，且先于鉴权判定（不泄露动作是否存在）', () => {
  const decision = decide({ action: 'drop-everything', userId: undefined });
  assert.equal(decision.allowed, false);
  assert.equal(decision.allowed === false ? decision.code : '', 'invalid_action');
});

test('配置了 SETUP_TOKEN 但请求头缺失/错误：403 invalid_token', () => {
  const missing = decide({ expectedToken: 's3cret' });
  assert.equal(missing.allowed, false);
  assert.equal(missing.allowed === false ? missing.status : 0, 403);
  assert.equal(missing.allowed === false ? missing.code : '', 'invalid_token');

  const wrong = decide({ expectedToken: 's3cret', tokenHeader: 'nope' });
  assert.equal(wrong.allowed, false);

  const ok = decide({ expectedToken: 's3cret', tokenHeader: 's3cret' });
  assert.equal(ok.allowed, true);
});

test('SETUP_TOKEN 未配置：不校验请求头（不启用即无感）', () => {
  const decision = decide({ expectedToken: '   ', tokenHeader: undefined });
  assert.equal(decision.allowed, true);
});

test('破坏性动作清单与动作清单自洽', () => {
  for (const action of SETUP_DESTRUCTIVE_ACTIONS) {
    assert.ok(
      (SETUP_FIX_ACTIONS as readonly string[]).includes(action),
      `${action} 必须是合法动作`,
    );
  }
});
