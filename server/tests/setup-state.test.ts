/**
 * 安装向导落盘与三态机单测（纯文件系统 + 假库探针，无 DB / 无网络）。
 *
 * 覆盖 v1.60.0 / v1.60.1 的硬契约：
 * - `runtime.env` 只认白名单键（`LLM_EMBED_DIMS` / `DATABASE_URL` 必须被拒）；
 * - bcrypt 哈希 `$2b$12$...` 逐字保留（当初否决 shell `source` 的原因）；
 * - SESSION_SECRET 自动生成后重启保持不变，且不构成「已开始配置」信号；
 * - **存量部署回归**：`CONSOLE_USERS` 非空 / `banks` 有行都必须判 initialized，
 *   否则升级上来的客户会被弹回向导、`/api/*` 全 503（v1.60.1 P0）；
 * - `LLM_*`（`env.example` 自带示例值）不算信号，否则向导永不出现。
 */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  configRevOf,
  loadRuntimeEnv,
  mergeRuntimeEnv,
  parseRuntimeEnv,
  readRuntimeEnvValues,
  runtimeEnvPath,
  writeRuntimeEnvValues,
} from '@server/platform/adapters/local/setup/runtime-env';
import {
  cachedSetupState,
  clearSetupToken,
  ensureSessionSecret,
  ensureSetupToken,
  invalidateSetupStateCache,
  missingRequiredFromValues,
  readSetupToken,
  resolveSetupState,
  setupTokenPath,
  type BankProbe,
  writeSetupState,
} from '@server/platform/adapters/local/setup/setup-state';

const BASE = join(process.cwd(), 'tmp', 'setup-state-test');

const NO_BANKS: BankProbe = { hasAnyBank: async (): Promise<boolean> => false };
const HAS_BANKS: BankProbe = { hasAnyBank: async (): Promise<boolean> => true };
const DB_DOWN: BankProbe = { hasAnyBank: async (): Promise<null> => null };
const CONSOLE_USER: string = '[{"name":"admin","password":"Str0ng-Pass-2026"}]';

const LEAKY_ENV_KEYS: string[] = [
  'SESSION_SECRET',
  'SETUP_URL_TOKEN',
  'SETUP_WIZARD',
  'CONFIG_REV',
  'CONSOLE_USERS',
  'LLM_BASE_URL',
  'LLM_API_KEY',
  'LLM_EMBED_BASE_URL',
  'LLM_EMBED_API_KEY',
  'LLM_CHAT_MODEL',
  'LLM_EMBED_MODEL',
];

function freshDir(): string {
  mkdirSync(BASE, { recursive: true });
  const dir: string = mkdtempSync(join(BASE, 'case-'));
  process.env.SETUP_CONFIG_DIR = dir;
  for (const key of LEAKY_ENV_KEYS) delete process.env[key];
  invalidateSetupStateCache();
  return dir;
}

function fullConfig(): Map<string, string> {
  return new Map<string, string>([
    ['LLM_BASE_URL', 'http://model.internal/v1'],
    ['LLM_API_KEY', 'sk-test'],
    ['LLM_CHAT_MODEL', 'qwen2.5-32b-instruct'],
    ['LLM_EMBED_MODEL', 'bge-m3'],
  ]);
}

after(() => {
  rmSync(BASE, { recursive: true, force: true });
});

test('空目录 + banks 为空 → uninitialized', async () => {
  freshDir();
  assert.equal(await resolveSetupState(NO_BANKS), 'uninitialized');
});

test('只有自动生成的 SESSION_SECRET 不算开始配置', async () => {
  freshDir();
  assert.equal(ensureSessionSecret().generated, true);
  assert.equal(readRuntimeEnvValues().get('LLM_BASE_URL'), undefined);
  assert.equal(await resolveSetupState(NO_BANKS), 'uninitialized');
});

test('必填键只配了一部分 → configuring', async () => {
  freshDir();
  const partial = new Map<string, string>([['LLM_BASE_URL', 'http://x/v1']]);
  writeRuntimeEnvValues(partial);
  invalidateSetupStateCache();
  assert.equal(missingRequiredFromValues(partial).length, 2);
  assert.equal(await resolveSetupState(NO_BANKS), 'configuring');
});

test('无鉴权部署：缺 LLM_API_KEY 但其余必填键齐全 → initialized', async () => {
  freshDir();
  const values = fullConfig();
  values.delete('LLM_API_KEY');
  writeRuntimeEnvValues(values);
  invalidateSetupStateCache();
  assert.equal(missingRequiredFromValues(values).length, 0);
  assert.equal(await resolveSetupState(NO_BANKS), 'initialized');
});

test('四个必填键齐全但无 marker → initialized（手工写文件也算完成）', async () => {
  freshDir();
  writeRuntimeEnvValues(fullConfig());
  invalidateSetupStateCache();
  assert.equal(await resolveSetupState(NO_BANKS), 'initialized');
});

test('runtime.env 完整优先于残留 configuring marker（配置齐全=可用，不因残 marker 503）', async () => {
  freshDir();
  writeRuntimeEnvValues(fullConfig());
  writeSetupState({ state: 'configuring', startedAt: '2026-12-10T00:00:00Z' });
  assert.equal(await resolveSetupState(NO_BANKS), 'initialized');
});

test('configuring marker + runtime.env 不完整 → configuring（向导可续填）', async () => {
  freshDir();
  writeRuntimeEnvValues(new Map<string, string>([['LLM_BASE_URL', 'http://x/v1']]));
  writeSetupState({ state: 'configuring', startedAt: '2026-12-10T00:00:00Z' });
  assert.equal(await resolveSetupState(NO_BANKS), 'configuring');
});

test('残留 configuring marker + 存量账号 → 仍 initialized（绝不对在用部署 503）', async () => {
  freshDir();
  process.env.CONSOLE_USERS = CONSOLE_USER;
  writeSetupState({ state: 'configuring', startedAt: '2026-12-10T00:00:00Z' });
  assert.equal(await resolveSetupState(NO_BANKS), 'initialized');
});

test('state=initialized 后即使 runtime.env 丢失仍判已初始化（fail-closed）', async () => {
  freshDir();
  writeSetupState({ state: 'initialized', completedAt: '2026-12-10T01:00:00Z' });
  rmSync(runtimeEnvPath(), { force: true });
  invalidateSetupStateCache();
  assert.equal(await resolveSetupState(NO_BANKS), 'initialized');
});

test('P0 回归：存量部署（CONSOLE_USERS + 无 runtime.env）判 initialized', async () => {
  freshDir();
  process.env.CONSOLE_USERS = CONSOLE_USER;
  assert.equal(runtimeEnvValuesSize(), 0);
  assert.equal(await resolveSetupState(NO_BANKS), 'initialized');
  // 守卫走的是同步缓存路径，也必须放行
  assert.equal(cachedSetupState(), 'initialized');
});

test('有 CONSOLE_USERS 但清空记忆库（banks 为空）仍 initialized', async () => {
  freshDir();
  process.env.CONSOLE_USERS = CONSOLE_USER;
  assert.equal(await resolveSetupState(NO_BANKS), 'initialized');
});

test('LLM_* 不算信号：只在 .env 里配好 LLM、banks 为空 → uninitialized', async () => {
  freshDir();
  process.env.LLM_BASE_URL = 'http://model.internal/v1';
  process.env.LLM_API_KEY = 'sk-from-dotenv';
  process.env.LLM_CHAT_MODEL = 'qwen2.5-32b-instruct';
  process.env.LLM_EMBED_MODEL = 'bge-m3';
  assert.equal(await resolveSetupState(NO_BANKS), 'uninitialized');
});

test('banks 有行（无任何配置）→ initialized', async () => {
  freshDir();
  assert.equal(await resolveSetupState(HAS_BANKS), 'initialized');
  assert.equal(cachedSetupState(), 'initialized');
});

test('DB 不可达 → initialized（fail-closed，不把正常部署挡在 503 后）', async () => {
  freshDir();
  assert.equal(await resolveSetupState(DB_DOWN), 'initialized');
});

test('库探针抛错按不可达处理（initialized）', async () => {
  freshDir();
  const throwing: BankProbe = {
    hasAnyBank: async (): Promise<boolean> => {
      throw new Error('connection refused');
    },
  };
  assert.equal(await resolveSetupState(throwing), 'initialized');
});

test('缓存路径在未定稿且无探测结论时默认 initialized（绝不误 503）', () => {
  freshDir();
  assert.equal(cachedSetupState(), 'initialized');
});

test('parseRuntimeEnv 拒绝维度与连接类键，并逐字保留 bcrypt 哈希', () => {
  const bcrypt = '$2b$12$abcdefghijklmnopqrstuv';
  const hashLine = `CONSOLE_USERS=[{"name":"admin","passwordHash":"${bcrypt}"}]`;
  const parsed = parseRuntimeEnv(
    [
      '# 注释行应被跳过',
      '',
      'LLM_EMBED_DIMS=4096',
      'DATABASE_URL=postgres://evil/db',
      'LLM_BASE_URL=http://model.internal/v1',
      hashLine,
      'CONFIG_REV=0123456789abcdef',
    ].join('\n'),
  );
  assert.deepEqual(parsed.ignored, ['LLM_EMBED_DIMS', 'DATABASE_URL']);
  assert.equal(parsed.values.get('LLM_BASE_URL'), 'http://model.internal/v1');
  assert.equal(parsed.values.get('CONSOLE_USERS'), hashLine.slice('CONSOLE_USERS='.length));
  assert.equal(parsed.values.get('CONFIG_REV'), '0123456789abcdef');
});

test('loadRuntimeEnv 覆盖同名进程环境（runtime.env 优先级最高）', () => {
  freshDir();
  writeRuntimeEnvValues(new Map<string, string>([['LLM_BASE_URL', 'http://from-file/v1']]));
  process.env.LLM_BASE_URL = 'http://from-dotenv/v1';
  const loaded = loadRuntimeEnv();
  assert.equal(loaded.exists, true);
  assert.deepEqual(loaded.loaded, ['LLM_BASE_URL']);
  assert.equal(process.env.LLM_BASE_URL, 'http://from-file/v1');
});

test('原子写 0600 且不留 .tmp 残留', () => {
  freshDir();
  mergeRuntimeEnv({ LLM_CHAT_MODEL: 'qwen2.5-32b-instruct' });
  const path: string = runtimeEnvPath();
  assert.equal(existsSync(`${path}.tmp`), false);
  if (process.platform !== 'win32') {
    assert.equal(statSync(path).mode & 0o777, 0o600);
  }
  assert.match(readFileSync(path, 'utf8'), /^LLM_CHAT_MODEL=qwen2\.5-32b-instruct$/mu);
});

test('configRev 与键序无关，且不含 CONFIG_REV 自身', () => {
  const a = new Map<string, string>([
    ['LLM_BASE_URL', 'http://x/v1'],
    ['LLM_EMBED_MODEL', 'bge-m3'],
  ]);
  const b = new Map<string, string>([
    ['LLM_EMBED_MODEL', 'bge-m3'],
    ['LLM_BASE_URL', 'http://x/v1'],
  ]);
  assert.equal(configRevOf(a), configRevOf(b));
  assert.equal(configRevOf(a).length, 16);
  const withRev = new Map<string, string>(a);
  withRev.set('CONFIG_REV', 'deadbeefdeadbeef');
  assert.equal(configRevOf(withRev), configRevOf(a));
  assert.equal(configRevOf(new Map<string, string>()), '');
});

test('SESSION_SECRET 生成一次后重启复用（不换密钥）', () => {
  freshDir();
  assert.equal(ensureSessionSecret().generated, true);
  const first: string | undefined = readRuntimeEnvValues().get('SESSION_SECRET');
  assert.ok(first !== undefined && first.length >= 32);

  delete process.env.SESSION_SECRET;
  loadRuntimeEnv();
  assert.equal(ensureSessionSecret().generated, false);
  assert.equal(process.env.SESSION_SECRET, first);
});

test('向导 token：只有非 initialized 才生成；初始化后不再生成并可清理', async () => {
  freshDir();
  const state = await resolveSetupState(NO_BANKS);
  const token: string | null = ensureSetupToken(state);
  assert.ok(token !== null && token.length >= 32);
  assert.equal(readSetupToken(), token);
  if (process.platform !== 'win32') {
    assert.equal(statSync(setupTokenPath()).mode & 0o777, 0o600);
  }

  clearSetupToken();
  assert.equal(readSetupToken(), null);

  writeSetupState({ state: 'initialized', completedAt: '2026-12-10T02:00:00Z' });
  assert.equal(ensureSetupToken('initialized'), null);
});

test('SETUP_WIZARD=off 时不生成 token（合规关闭场景）', async () => {
  freshDir();
  process.env.SETUP_WIZARD = 'off';
  const state = await resolveSetupState(NO_BANKS);
  assert.equal(ensureSetupToken(state), null);
  assert.equal(existsSync(setupTokenPath()), false);
});

function runtimeEnvValuesSize(): number {
  return readRuntimeEnvValues().size;
}
