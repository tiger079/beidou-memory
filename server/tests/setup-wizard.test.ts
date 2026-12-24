/**
 * 安装向导后端单测（纯逻辑 + 临时目录落盘，无 DB / 无真实模型）。
 *
 * 覆盖用户轮 2 的四条验收：
 * 1. probe 返回 chat 延迟 + embed 维度，且响应里不出现 apiKey；
 * 2. apply 写 runtime.env（0600）→ 回读校验 → state=initialized → 销毁 token；
 * 3. 未解锁 401、错 token 第 6 次 429、重复 apply 409；
 * 4. 维度不一致按 banks 空 / 非空分流（rebuild-volume / migrate）。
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
import { HttpException } from '@nestjs/common';
import { readRuntimeEnvValues, runtimeEnvPath } from '@server/platform/adapters/local/setup/runtime-env';
import {
  cachedSetupState,
  ensureSetupToken,
  invalidateSetupStateCache,
  readSetupToken,
  rememberResolvedState,
  setupStatePath,
  setupTokenPath,
} from '@server/platform/adapters/local/setup/setup-state';
import type { SetupDbFacts } from '@server/platform/adapters/local/setup/setup-db-facts';
import {
  WizardAttemptLimiter,
  decideWizardAccess,
  tokenMatches,
} from '@server/platform/adapters/local/setup/wizard/setup-wizard.guard';
import {
  classifyProbeError,
  probeTimeoutMs,
  resetModelProbeCache,
  setProbeTransport,
  type ProbeTransport,
} from '@server/platform/adapters/local/setup/checks/setup-model-probe';

const TIMEOUT_ERROR = Object.assign(new Error('timeout of 30000ms exceeded'), {
  name: 'AxiosError',
  code: 'ECONNABORTED',
});
import {
  accountsIssueOf,
  validateWizardValues,
} from '@server/platform/adapters/local/setup/wizard/setup-wizard.validate';
import {
  resolveDisplayDims,
  WIZARD_DIMS_SOURCE_LABELS,
} from '@shared/setup-wizard';
import {
  SetupWizardService,
  maskSecret,
} from '@server/platform/adapters/local/setup/wizard/setup-wizard.service';

const BASE = join(process.cwd(), 'tmp', 'setup-wizard-test');
const TOKEN = 'unit-test-token-0123456789abcdef';

const LEAKY_ENV_KEYS: string[] = [
  'SESSION_SECRET',
  'CONFIG_REV',
  'CONSOLE_USERS',
  'LLM_BASE_URL',
  'LLM_API_KEY',
  'LLM_EMBED_BASE_URL',
  'LLM_EMBED_API_KEY',
  'LLM_CHAT_MODEL',
  'LLM_EMBED_MODEL',
  'LLM_EMBED_DIMS',
  'SETUP_URL_TOKEN',
  'SETUP_WIZARD',
  'SETUP_MODEL_PROBE_TIMEOUT_MS',
];

function freshDir(): string {
  mkdirSync(BASE, { recursive: true });
  const dir: string = mkdtempSync(join(BASE, 'case-'));
  process.env.SETUP_CONFIG_DIR = dir;
  for (const key of LEAKY_ENV_KEYS) delete process.env[key];
  invalidateSetupStateCache();
  // 模拟真实启动顺序：main.local 启动时会带库探测一次并记住结论（banks 为空 → uninitialized）
  rememberResolvedState('uninitialized');
  return dir;
}

function factsOf(patch: Partial<SetupDbFacts> = {}): SetupDbFacts {
  return {
    worldFactsExists: true,
    banksExists: true,
    columnType: 'vector(1024)',
    bankCount: 0,
    dbDims: 1024,
    ...patch,
  };
}

function serviceWith(facts: SetupDbFacts): SetupWizardService {
  return new SetupWizardService(async (): Promise<SetupDbFacts> => facts);
}

async function failureOf(
  fn: () => Promise<unknown>,
): Promise<{ status: number; code: string }> {
  try {
    await fn();
  } catch (error: unknown) {
    assert.ok(
      error instanceof HttpException,
      `期望 HttpException，实际：${String(error)}`,
    );
    const body: unknown = error.getResponse();
    const code: string =
      typeof body === 'object' && body !== null && typeof (body as { code?: unknown }).code === 'string'
        ? String((body as { code?: string }).code)
        : '';
    return { status: error.getStatus(), code };
  }
  throw new Error('期望抛错，但调用成功了');
}

const VALID_VALUES = {
  baseUrl: 'http://model.internal/v1',
  apiKey: 'sk-unit-test-1234567890',
  chatModel: 'qwen2.5-32b-instruct',
  embedModel: 'bge-m3',
};

const SPLIT_VALUES = {
  ...VALID_VALUES,
  sameService: false,
  embedBaseUrl: 'http://embed.internal/v1',
  embedApiKey: 'sk-embed-unit-test-0987654321',
};

after(() => {
  rmSync(BASE, { recursive: true, force: true });
});

test('访问判定：关闭 / 已初始化 / 锁定 / 无 token / 错 token / 对 token', () => {
  const base = {
    wizardDisabled: false,
    state: 'uninitialized' as const,
    tokenHeader: TOKEN,
    expectedToken: TOKEN,
    locked: false,
    retryAfterMs: 0,
  };
  const disabled = decideWizardAccess({ ...base, wizardDisabled: true });
  assert.equal(disabled.allowed, false);
  if (disabled.allowed === false) assert.equal(disabled.status, 403);

  const done = decideWizardAccess({ ...base, state: 'initialized' });
  assert.equal(done.allowed, false);
  if (done.allowed === false) assert.equal(done.code, 'already_initialized');

  const locked = decideWizardAccess({ ...base, locked: true, retryAfterMs: 60000 });
  assert.equal(locked.allowed, false);
  if (locked.allowed === false) {
    assert.equal(locked.status, 429);
    assert.equal(locked.retryAfterMs, 60000);
  }

  const noToken = decideWizardAccess({ ...base, expectedToken: null });
  assert.equal(noToken.allowed, false);
  if (noToken.allowed === false) assert.equal(noToken.status, 503);

  const missing = decideWizardAccess({ ...base, tokenHeader: undefined });
  assert.equal(missing.allowed, false);
  if (missing.allowed === false) {
    assert.equal(missing.status, 401);
    assert.equal(missing.code, 'unlock_required');
  }

  const wrong = decideWizardAccess({ ...base, tokenHeader: 'nope' });
  assert.equal(wrong.allowed, false);
  if (wrong.allowed === false) assert.equal(wrong.code, 'invalid_token');

  assert.deepEqual(decideWizardAccess(base), { allowed: true });
});

test('访问判定：已初始化优先于关闭开关与解锁，且不要求 token', () => {
  const done = decideWizardAccess({
    wizardDisabled: true,
    state: 'initialized',
    tokenHeader: undefined,
    expectedToken: null,
    locked: true,
    retryAfterMs: 60000,
  });
  assert.equal(done.allowed, false);
  if (done.allowed === false) {
    assert.equal(done.status, 409);
    assert.equal(done.code, 'already_initialized');
  }
});

test('探针默认超时 30s，可被 SETUP_MODEL_PROBE_TIMEOUT_MS 覆盖', () => {
  delete process.env.SETUP_MODEL_PROBE_TIMEOUT_MS;
  assert.equal(probeTimeoutMs(), 30000);
  process.env.SETUP_MODEL_PROBE_TIMEOUT_MS = '3000';
  assert.equal(probeTimeoutMs(), 3000);
  delete process.env.SETUP_MODEL_PROBE_TIMEOUT_MS;
});

test('探针失败分类：超时提示可重试，连接失败提示查地址', () => {
  const timeout = Object.assign(new Error('timed out'), { name: 'TimeoutError' });
  const timeoutFailure = classifyProbeError(timeout);
  assert.equal(timeoutFailure.kind, 'timeout');
  assert.match(timeoutFailure.message, /首次调用模型可能较慢/u);
  assert.match(timeoutFailure.message, /重试/u);

  // axios 超时是 AxiosError + ECONNABORTED（不是 fetch 的 TimeoutError）
  assert.equal(classifyProbeError(TIMEOUT_ERROR).kind, 'timeout');

  const cause = Object.assign(new Error('connect ECONNREFUSED'), {
    code: 'ECONNREFUSED',
  });
  const refused = new TypeError('fetch failed', { cause });
  const connectFailure = classifyProbeError(refused);
  assert.equal(connectFailure.kind, 'connect');
  assert.match(connectFailure.message, /ECONNREFUSED/u);
  assert.doesNotMatch(connectFailure.message, /首次调用模型可能较慢/u);

  assert.equal(classifyProbeError(new Error('boom')).kind, 'other');
});

test('probe：传输超时归为 timeout 且自动重试一次，响应不含 apiKey', async () => {
  freshDir();
  const service = serviceWith(factsOf());
  let attempts = 0;
  setProbeTransport(async (): Promise<{ status: number; body: unknown }> => {
    attempts += 1;
    throw TIMEOUT_ERROR;
  });
  try {
    const result = await service.probe({ ...VALID_VALUES, modelDims: null });
    assert.equal(result.chat.ok, false);
    assert.equal(result.chat.errorKind, 'timeout');
    assert.equal(result.embed.errorKind, 'timeout');
    assert.ok(attempts >= 4, `chat/embed 各应重试一次，实际 ${String(attempts)} 次`);
    assert.equal(JSON.stringify(result).includes(VALID_VALUES.apiKey), false);
  } finally {
    setProbeTransport(null);
  }
});

test('probe：首次超时后自动重试一次并成功', async () => {
  freshDir();
  resetModelProbeCache();
  const service = serviceWith(factsOf());
  const attempts = new Map<string, number>();
  const fakeTransport: ProbeTransport = async (url, init) => {
    const path: string = url.endsWith('/chat/completions') ? 'chat' : 'embed';
    attempts.set(path, (attempts.get(path) ?? 0) + 1);
    assert.equal(init.timeoutMs, 30000);
    if (attempts.get(path) === 1) throw TIMEOUT_ERROR;
    return path === 'chat'
      ? { status: 200, body: { choices: [{ message: { content: 'pong' } }] } }
      : { status: 200, body: { data: [{ embedding: new Array<number>(1024).fill(0.01) }] } };
  };
  setProbeTransport(fakeTransport);
  try {
    const result = await service.probe({ ...VALID_VALUES, modelDims: null });
    assert.equal(result.chat.ok, true);
    assert.equal(result.embed.ok, true);
    assert.equal(attempts.get('chat'), 2);
    assert.equal(attempts.get('embed'), 2);
  } finally {
    setProbeTransport(null);
    resetModelProbeCache();
  }
});

test('token 比较：相等为真，空值与不同值为假', () => {
  assert.equal(tokenMatches(TOKEN, TOKEN), true);
  assert.equal(tokenMatches('other', TOKEN), false);
  assert.equal(tokenMatches('', TOKEN), false);
  assert.equal(tokenMatches(TOKEN, ''), false);
});

test('限流：第 6 次失败锁定，锁定期内不放行，到期自动解锁', () => {
  let now = 1_000_000;
  const limiter = new WizardAttemptLimiter(() => now);
  for (let i = 1; i <= 5; i += 1) {
    const result = limiter.fail('1.1.1.1');
    assert.equal(result.locked, false, `第 ${String(i)} 次不应锁定`);
  }
  const sixth = limiter.fail('1.1.1.1');
  assert.equal(sixth.locked, true);
  assert.ok(sixth.retryAfterMs > 0);
  assert.ok(limiter.remainingLockMs('1.1.1.1') > 0);
  assert.equal(limiter.remainingLockMs('2.2.2.2'), 0);

  now += sixth.retryAfterMs + 1;
  assert.equal(limiter.remainingLockMs('1.1.1.1'), 0);

  limiter.reset('1.1.1.1');
  assert.equal(limiter.remainingLockMs('1.1.1.1'), 0);
});

test('校验：空值、非法 URL 报错；缺密钥仅告警不拦截（无鉴权 vLLM）', () => {
  const outcome = validateWizardValues({
    values: { baseUrl: 'ftp://x', chatModel: '', embedModel: '' },
    facts: { banksExists: true, banksCount: 0, dbDims: 1024 },
    modelDims: null,
    savedApiKey: false,
  });
  const codes: string[] = outcome.issues.map((item) => `${item.field}:${item.code}`);
  assert.ok(codes.includes('baseUrl:invalid_url'));
  assert.ok(codes.includes('chatModel:required'));
  assert.ok(codes.includes('embedModel:required'));
  assert.ok(codes.includes('apiKey:saved_key_missing'));
  const keyIssue = outcome.issues.find((item) => item.field === 'apiKey');
  assert.equal(keyIssue?.level, 'warn');
  assert.equal(outcome.dimsGuidance, null);
});

test('校验：拆分服务必须填写嵌入地址与嵌入密钥（除非已有保存值）', () => {
  const missing = validateWizardValues({
    values: {
      ...VALID_VALUES,
      sameService: false,
    },
    facts: { banksExists: true, banksCount: 0, dbDims: 1024 },
    modelDims: 1024,
    savedApiKey: true,
    savedEmbedApiKey: false,
  });
  const codes: string[] = missing.issues.map((item) => `${item.field}:${item.code}`);
  assert.ok(codes.includes('embedBaseUrl:required'));
  assert.ok(codes.includes('embedApiKey:saved_key_missing'));
  const embedKeyIssue = missing.issues.find((item) => item.field === 'embedApiKey');
  assert.equal(embedKeyIssue?.level, 'warn');
  assert.equal(
    missing.issues.filter((item) => item.level === 'error' && item.field === 'embedApiKey').length,
    0,
  );

  const complete = validateWizardValues({
    values: SPLIT_VALUES,
    facts: { banksExists: true, banksCount: 0, dbDims: 1024 },
    modelDims: 1024,
    savedApiKey: true,
    savedEmbedApiKey: true,
  });
  assert.equal(complete.issues.filter((item) => item.level === 'error').length, 0);
});

test('校验：账号 JSON 形状（明文口令 ≥8 位 / 支持 passwordHash）', () => {
  assert.equal(accountsIssueOf(''), null);
  assert.equal(accountsIssueOf('not-json')?.code, 'invalid_accounts');
  assert.equal(accountsIssueOf('[]')?.code, 'invalid_accounts');
  assert.equal(accountsIssueOf('[{"name":"admin","password":"short"}]')?.code, 'invalid_accounts');
  assert.equal(accountsIssueOf('[{"name":"admin","password":"Str0ng-Pass"}]'), null);
  assert.equal(
    accountsIssueOf('[{"name":"admin","passwordHash":"$2b$12$abcdefghijklmnopqrstuv"}]'),
    null,
  );
});

test('校验：示例口令放进账号就在 validate 阶段被拦（不再放行到 apply）', () => {
  const passwordIssue = accountsIssueOf('[{"name":"test","password":"password"}]');
  assert.equal(passwordIssue?.code, 'sample_password');
  assert.equal(passwordIssue?.level, 'error');
  assert.match(passwordIssue?.message ?? '', /test/u);
  assert.match(passwordIssue?.message ?? '', /示例口令/u);

  assert.equal(
    accountsIssueOf('[{"name":"admin","password":"admin123"}]')?.code,
    'sample_password',
  );
  assert.equal(
    accountsIssueOf('[{"name":"admin","password":"Admin123"}]')?.code,
    'sample_password',
  );
  // 哈希账号不受黑名单影响（哈希值本身不是示例口令）
  assert.equal(
    accountsIssueOf('[{"name":"admin","passwordHash":"$2b$12$abcdefghijklmnopqrstuv"}]'),
    null,
  );
  assert.equal(
    accountsIssueOf('[{"name":"admin","password":"Str0ng-Pass-2026"}]'),
    null,
  );
});

test('校验：validateWizardValues 把示例口令判成 error（ok=false）', () => {
  const outcome = validateWizardValues({
    values: {
      ...VALID_VALUES,
      consoleUsers: '[{"name":"test","password":"password"}]',
    },
    facts: { banksExists: true, banksCount: 0, dbDims: 1024 },
    modelDims: 1024,
    savedApiKey: true,
  });
  const sample = outcome.issues.find(
    (item): boolean => item.code === 'sample_password',
  );
  assert.ok(sample !== undefined);
  assert.equal(sample.level, 'error');
  assert.equal(
    outcome.issues.some((item): boolean => item.level === 'error'),
    true,
  );
});

test('维度展示口径：第 5 步复用第 2 步的探测结果（不再显示未探测）', () => {
  const fresh = resolveDisplayDims({
    statusDbDims: 4096,
    statusModelDims: null,
    probeModelDims: 4096,
    probeStale: false,
    validated: null,
  });
  assert.equal(fresh.model, 4096);
  assert.equal(fresh.modelSource, 'probed');
  assert.equal(fresh.match, true);
  assert.equal(WIZARD_DIMS_SOURCE_LABELS.probed, '本次探测');

  // 配置改了 → 探测过期，退回「已保存配置」，绝不过期值当本次探测
  const stale = resolveDisplayDims({
    statusDbDims: 1024,
    statusModelDims: 1024,
    probeModelDims: 4096,
    probeStale: true,
    validated: null,
  });
  assert.equal(stale.model, 1024);
  assert.equal(stale.modelSource, 'saved');
  assert.equal(stale.match, true);

  // 过期且服务端也没保存过 → 才是真的未探测
  const unknown = resolveDisplayDims({
    statusDbDims: 4096,
    statusModelDims: null,
    probeModelDims: 4096,
    probeStale: true,
    validated: null,
  });
  assert.equal(unknown.model, null);
  assert.equal(unknown.modelSource, null);
  assert.equal(unknown.match, null);

  // 校验结果优先级最高（match 由服务端算，页面文案直接用它）
  const validated = resolveDisplayDims({
    statusDbDims: 4096,
    statusModelDims: null,
    probeModelDims: null,
    probeStale: true,
    validated: { db: 4096, model: 4096, match: true },
  });
  assert.equal(validated.modelSource, 'probed');
  assert.equal(validated.match, true);
});

test('维度分流：banks 空 → 提示重建卷；banks 非空 → 只提示迁移', () => {
  const values = { ...VALID_VALUES };
  const rebuild = validateWizardValues({
    values,
    facts: { banksExists: true, banksCount: 0, dbDims: 1024 },
    modelDims: 768,
    savedApiKey: true,
  });
  assert.equal(rebuild.dims.match, false);
  assert.equal(rebuild.dimsGuidance, 'rebuild-volume');
  assert.match(rebuild.dimsGuidanceText ?? '', /down -v/u);

  const migrate = validateWizardValues({
    values,
    facts: { banksExists: true, banksCount: 3, dbDims: 1024 },
    modelDims: 768,
    savedApiKey: true,
  });
  assert.equal(migrate.dimsGuidance, 'migrate');
  // 两条分流的文案必须是不同的可执行指令（页面直接渲染它，不自己拼）
  assert.notEqual(migrate.dimsGuidanceText, rebuild.dimsGuidanceText);
  assert.match(migrate.dimsGuidanceText ?? '', /ALTER COLUMN/u);
  assert.doesNotMatch(migrate.dimsGuidanceText ?? '', /down -v/u);

  const unknownCount = validateWizardValues({
    values,
    facts: { banksExists: true, banksCount: null, dbDims: 1024 },
    modelDims: 768,
    savedApiKey: true,
  });
  assert.equal(unknownCount.dimsGuidance, 'rebuild-volume');
  assert.match(unknownCount.dimsGuidanceText ?? '', /无法确认/u);
});

test('密钥掩码：不回显原文，短串全遮', () => {
  assert.equal(maskSecret(''), '');
  assert.equal(maskSecret('short'), '****');
  const masked = maskSecret('sk-unit-test-1234567890');
  assert.notEqual(masked, 'sk-unit-test-1234567890');
  assert.ok(masked.startsWith('sk-'));
  assert.ok(masked.endsWith('7890'));
});

test('probe：拆分服务时分别请求 chat/embed 地址并报告两侧密钥来源', async () => {
  freshDir();
  const service = serviceWith(factsOf());
  const requests: string[] = [];
  setProbeTransport(async (url, init): Promise<{ status: number; body: unknown }> => {
    requests.push(`${url}|${init.headers.Authorization ?? ''}`);
    if (url.endsWith('/chat/completions')) {
      return { status: 200, body: { choices: [{ message: { content: 'pong' } }] } };
    }
    return { status: 200, body: { data: [{ embedding: new Array<number>(1024).fill(0.01) }] } };
  });
  try {
    const result = await service.probe({ ...SPLIT_VALUES, modelDims: null });
    assert.equal(result.chat.baseUrl, SPLIT_VALUES.baseUrl);
    assert.equal(result.embed.baseUrl, SPLIT_VALUES.embedBaseUrl);
    assert.equal(result.keyHint.source, 'request');
    assert.equal(result.embedKeyHint.source, 'request');
    assert.equal(result.embedKeyHint.masked.includes(SPLIT_VALUES.embedApiKey), false);
    assert.ok(requests.some((item: string) => item.startsWith(SPLIT_VALUES.baseUrl)));
    assert.ok(requests.some((item: string) => item.startsWith(SPLIT_VALUES.embedBaseUrl)));
  } finally {
    setProbeTransport(null);
  }
});

test('list-models：代理 /models 并返回排序去重后的模型；嵌入服务使用嵌入密钥', async () => {
  freshDir();
  const service = serviceWith(factsOf());
  const seen: Array<{ url: string; auth: string }> = [];
  setProbeTransport(async (url, init): Promise<{ status: number; body: unknown }> => {
    seen.push({ url, auth: init.headers.Authorization ?? '' });
    return {
      status: 200,
      body: { data: [{ id: 'Qwen3-Embedding-8B' }, { id: 'bge-m3' }, 'bge-m3'] },
    };
  });
  try {
    const result = await service.listModels({
      baseUrl: SPLIT_VALUES.embedBaseUrl,
      apiKey: SPLIT_VALUES.embedApiKey,
      service: 'embed',
    });
    assert.equal(result.ok, true);
    assert.deepEqual(result.models, ['bge-m3', 'Qwen3-Embedding-8B']);
    assert.equal(seen[0]?.url, `${SPLIT_VALUES.embedBaseUrl}/models`);
    assert.equal(seen[0]?.auth, `Bearer ${SPLIT_VALUES.embedApiKey}`);
  } finally {
    setProbeTransport(null);
  }
});

test('probe-embedding：只调用 /embeddings 并返回推荐维度', async () => {
  freshDir();
  const service = serviceWith(factsOf());
  const paths: string[] = [];
  setProbeTransport(async (url): Promise<{ status: number; body: unknown }> => {
    paths.push(url);
    return { status: 200, body: { data: [{ embedding: new Array<number>(4096).fill(0.01) }] } };
  });
  try {
    const result = await service.probeEmbedding({
      baseUrl: SPLIT_VALUES.embedBaseUrl,
      apiKey: SPLIT_VALUES.embedApiKey,
      embedModel: 'Qwen3-Embedding-8B',
    });
    assert.equal(result.ok, true);
    assert.equal(result.dims, 4096);
    assert.equal(result.model, 'Qwen3-Embedding-8B');
    assert.deepEqual(paths, [`${SPLIT_VALUES.embedBaseUrl}/embeddings`]);
  } finally {
    setProbeTransport(null);
  }
});

test('probe：返回 chat 延迟与 embed 维度，响应不含 apiKey', async () => {
  freshDir();
  const service = serviceWith(factsOf());
  const timeouts: number[] = [];
  const fakeTransport: ProbeTransport = async (url, init) => {
    timeouts.push(init.timeoutMs);
    if (url.endsWith('/chat/completions')) {
      return { status: 200, body: { choices: [{ message: { content: 'pong' } }] } };
    }
    return {
      status: 200,
      body: { data: [{ embedding: new Array<number>(1024).fill(0.01) }] },
    };
  };
  setProbeTransport(fakeTransport);
  try {
    const result = await service.probe({ ...VALID_VALUES, modelDims: null });
    assert.equal(result.chat.ok, true);
    assert.equal(result.embed.ok, true);
    assert.equal(result.embed.dims, 1024);
    assert.equal(typeof result.chat.latencyMs, 'number');
    assert.equal(result.keyHint.source, 'request');
    assert.equal(JSON.stringify(result).includes(VALID_VALUES.apiKey), false);
    assert.ok(timeouts.length >= 2);
    assert.ok(timeouts.every((value: number): boolean => value === 30000));
  } finally {
    setProbeTransport(null);
  }
});

test('apply：落盘 → 回读 → initialized → 销毁 token；重复 apply 409', async () => {
  freshDir();
  assert.equal(typeof ensureSetupToken('uninitialized'), 'string');
  const service = serviceWith(factsOf());

  const result = await service.apply({ ...VALID_VALUES, modelDims: 1024 });
  assert.equal(result.state, 'initialized');
  assert.deepEqual(result.savedKeys, [
    'LLM_API_KEY',
    'LLM_BASE_URL',
    'LLM_CHAT_MODEL',
    'LLM_EMBED_MODEL',
  ]);
  assert.equal(result.configRev.length, 16);
  assert.equal(result.restartRequired, true);
  assert.match(result.restartHint, /restart/u);

  // 单测运行器下自动重启恒为 off（否则会杀掉测试进程）；字段本身必须在契约里
  assert.equal(result.autoRestart, false);
  assert.equal(result.restartDelayMs, 0);

  const fileValues = readRuntimeEnvValues();
  assert.equal(fileValues.get('LLM_BASE_URL'), VALID_VALUES.baseUrl);
  assert.equal(fileValues.get('LLM_EMBED_MODEL'), VALID_VALUES.embedModel);
  assert.equal(fileValues.get('CONFIG_REV'), result.configRev);
  if (process.platform !== 'win32') {
    assert.equal(statSync(runtimeEnvPath()).mode & 0o777, 0o600);
  }

  const stateText: string = readFileSync(setupStatePath(), 'utf8');
  assert.match(stateText, /"state": "initialized"/u);
  assert.equal(readSetupToken(), null);
  assert.equal(existsSync(setupTokenPath()), false);
  assert.equal(cachedSetupState(), 'initialized');

  const second = await failureOf(async () =>
    service.apply({ ...VALID_VALUES, modelDims: 1024 }),
  );
  assert.equal(second.status, 409);
  assert.equal(second.code, 'already_initialized');
});

test('六步回归：同服务 + 表单账号 apply → runtime.env 含账号与旧 4 个模型键', async () => {
  freshDir();
  const service = serviceWith(factsOf());
  const consoleUsers = '[{"name":"admin","password":"Str0ng-Pass-2026"}]';
  const result = await service.apply({
    ...VALID_VALUES,
    consoleUsers,
    modelDims: 1024,
  });
  assert.equal(result.state, 'initialized');
  assert.deepEqual(result.savedKeys, [
    'CONSOLE_USERS',
    'LLM_API_KEY',
    'LLM_BASE_URL',
    'LLM_CHAT_MODEL',
    'LLM_EMBED_MODEL',
  ]);
  const fileValues = readRuntimeEnvValues();
  assert.equal(fileValues.get('CONSOLE_USERS'), consoleUsers);
  assert.equal(fileValues.get('LLM_BASE_URL'), VALID_VALUES.baseUrl);
  assert.equal(cachedSetupState(), 'initialized');
});

test('apply：拆分服务写入 LLM_EMBED_BASE_URL / LLM_EMBED_API_KEY，且单组路径保持 4 个旧键', async () => {
  freshDir();
  const service = serviceWith(factsOf());
  const result = await service.apply({ ...SPLIT_VALUES, modelDims: 1024 });
  assert.deepEqual(result.savedKeys, [
    'LLM_API_KEY',
    'LLM_BASE_URL',
    'LLM_CHAT_MODEL',
    'LLM_EMBED_API_KEY',
    'LLM_EMBED_BASE_URL',
    'LLM_EMBED_MODEL',
  ]);
  const fileValues = readRuntimeEnvValues();
  assert.equal(fileValues.get('LLM_EMBED_BASE_URL'), SPLIT_VALUES.embedBaseUrl);
  assert.equal(fileValues.get('LLM_EMBED_API_KEY'), SPLIT_VALUES.embedApiKey);

  const secondDir = freshDir();
  const single = serviceWith(factsOf());
  const singleResult = await single.apply({ ...VALID_VALUES, modelDims: 1024 });
  assert.deepEqual(singleResult.savedKeys, [
    'LLM_API_KEY',
    'LLM_BASE_URL',
    'LLM_CHAT_MODEL',
    'LLM_EMBED_MODEL',
  ]);
  const singleValues = readRuntimeEnvValues();
  assert.equal(singleValues.get('LLM_EMBED_BASE_URL'), undefined);
  assert.equal(singleValues.get('LLM_EMBED_API_KEY'), undefined);
  assert.ok(secondDir.length > 0);
});

test('apply：维度不一致且库里有数据 → 409 且不写盘', async () => {
  freshDir();
  const service = serviceWith(factsOf({ bankCount: 3 }));
  const failure = await failureOf(async () =>
    service.apply({ ...VALID_VALUES, modelDims: 768 }),
  );
  assert.equal(failure.status, 409);
  assert.equal(failure.code, 'dims_mismatch');
  assert.equal(readRuntimeEnvValues().get('LLM_BASE_URL'), undefined);
  assert.equal(existsSync(setupStatePath()), false);
});

test('apply：请求体硬塞 LLM_EMBED_DIMS → 400 denied_key', async () => {
  freshDir();
  const service = serviceWith(factsOf());
  const payload = { ...VALID_VALUES, modelDims: 1024, LLM_EMBED_DIMS: '768' };
  const failure = await failureOf(async () => service.apply(payload));
  assert.equal(failure.status, 400);
  assert.equal(failure.code, 'denied_key');
  assert.equal(readRuntimeEnvValues().get('LLM_BASE_URL'), undefined);
});

test('apply：示例口令 → 400、不写盘、不销毁 token（用户能改完重试）', async () => {
  freshDir();
  assert.equal(typeof ensureSetupToken('uninitialized'), 'string');
  const service = serviceWith(factsOf());
  const failure = await failureOf(async () =>
    service.apply({
      ...VALID_VALUES,
      modelDims: 1024,
      consoleUsers: '[{"name":"test","password":"password"}]',
    }),
  );
  assert.equal(failure.status, 400);
  assert.equal(failure.code, 'validation_failed');
  assert.equal(readRuntimeEnvValues().get('LLM_BASE_URL'), undefined);
  assert.equal(existsSync(setupStatePath()), false);
  assert.equal(typeof readSetupToken(), 'string', '拒绝时 token 不能被销毁');
});

test('apply：空 key（无鉴权自部署）成功落盘，LLM_API_KEY 写空串', async () => {
  freshDir();
  const service = serviceWith(factsOf());
  const result = await service.apply({ ...VALID_VALUES, apiKey: '', modelDims: 1024 });
  assert.equal(result.state, 'initialized');
  assert.ok(result.savedKeys.includes('LLM_API_KEY'));
  const fileValues = readRuntimeEnvValues();
  assert.equal(fileValues.get('LLM_API_KEY'), '');
  assert.equal(fileValues.get('LLM_BASE_URL'), VALID_VALUES.baseUrl);
});

test('checkAccess：初始化完成后重复提交 409，且不要求 token', async () => {
  freshDir();
  const service = serviceWith(factsOf());
  await service.apply({ ...VALID_VALUES, modelDims: 1024 });
  assert.equal(readSetupToken(), null, 'apply 成功后 token 应已销毁');

  const failure = await failureOf(async () =>
    Promise.resolve().then(() => service.checkAccess('7.7.7.7', undefined)),
  );
  assert.equal(failure.status, 409);
  assert.equal(failure.code, 'already_initialized');
});

test('checkAccess：401 → 429 的完整计数链路', () => {
  freshDir();
  process.env.SETUP_URL_TOKEN = TOKEN;
  rememberResolvedState('uninitialized');
  const service = serviceWith(factsOf());

  for (let i = 1; i <= 5; i += 1) {
    let status = 0;
    try {
      service.checkAccess('9.9.9.9', 'wrong');
    } catch (error: unknown) {
      status = error instanceof HttpException ? error.getStatus() : 0;
    }
    assert.equal(status, 401, `第 ${String(i)} 次应为 401`);
  }
  let sixth = 0;
  try {
    service.checkAccess('9.9.9.9', 'wrong');
  } catch (error: unknown) {
    sixth = error instanceof HttpException ? error.getStatus() : 0;
  }
  assert.equal(sixth, 429);

  // 锁定期内即便 token 正确也不放行
  let lockedRight = 0;
  try {
    service.checkAccess('9.9.9.9', TOKEN);
  } catch (error: unknown) {
    lockedRight = error instanceof HttpException ? error.getStatus() : 0;
  }
  assert.equal(lockedRight, 429);

  // 另一个来源不受影响，且正确 token 放行
  assert.doesNotThrow(() => service.checkAccess('8.8.8.8', TOKEN));
});
