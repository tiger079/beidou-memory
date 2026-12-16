/**
 * v1.23.0 可复跑端到端验证（一条命令）：node scripts/verify-v123.mjs
 * 前置：先跑 node scripts/run-v123-tests.mjs（产出 tmp/v123-tests 编译产物）。
 * 动线（全部走真实 HTTP API，测试库带 [API_TEST] 前缀，跑完级联清理）：
 * 1) retain 因果文本 → GET facts 查 caused_by → link-stats 查 causal 边
 * 2) ops/consolidate 预筛撤回短事实 → GET invalidated 查 causal_links 落档
 *    → POST restore → link-stats 查边重建
 * 3) 同一心智模型 refresh 两次 → history 递增且不超过上限 20
 *
 * 归属：开发验证用，自部署无需（依赖沙箱 dev server 与 webuser 身份注入）。
 */
import { randomUUID } from 'node:crypto';
import harness from '../tmp/v123-tests/server/tests/harness.js';

const { createTestContext, closeTestContext, deleteTestBank } = harness;

/* ---- 沙箱验证配置 ------------------------------------------------------------
 * 以下均为当前沙箱（app_17gbrhp6yta + 验收助手）专属默认值：沙箱内可直接跑，
 * 换到其他环境必须用环境变量覆盖，否则 basePath 与身份全错。
 *   VERIFY_PORT           client dev server 端口（缺省回退 CLIENT_DEV_PORT）
 *   VERIFY_BASE_PATH      应用 basePath（缺省回退 CLIENT_BASE_PATH）
 *   VERIFY_WEBUSER_JSON   一次性覆盖整个 webuser JSON（优先级最高）
 *   VERIFY_USER_ID / VERIFY_TENANT_ID / VERIFY_APP_ID / VERIFY_ENV
 *   VERIFY_USER_NAME_EN / VERIFY_USER_NAME_ZH
 *   VERIFY_CSRF_TOKEN     CSRF 头与 cookie 值（两处必须一致）
 * -------------------------------------------------------------------------- */
const VERIFY = {
  port: process.env.VERIFY_PORT ?? process.env.CLIENT_DEV_PORT ?? '8001',
  basePath: (
    process.env.VERIFY_BASE_PATH ??
    process.env.CLIENT_BASE_PATH ??
    '/app/app_17gbrhp6yta'
  ).replace(/\/+$/u, ''),
  csrfToken: process.env.VERIFY_CSRF_TOKEN ?? 'v123-verify',
  webuser: {
    user_id: process.env.VERIFY_USER_ID ?? '1868303418396868',
    tenant_id: Number(process.env.VERIFY_TENANT_ID ?? 63849986),
    app_id:
      process.env.VERIFY_APP_ID ?? process.env.app_id ?? 'app_17gbrhp6yta',
    env: process.env.VERIFY_ENV ?? 'preview',
    login_url: '',
    roles: null,
    user_type: '_employee',
    user_name: {
      en_us: process.env.VERIFY_USER_NAME_EN ?? 'Acceptance Assistant',
      zh_cn: process.env.VERIFY_USER_NAME_ZH ?? '验收助手',
    },
  },
};

const BASE = `http://127.0.0.1:${VERIFY.port}${VERIFY.basePath}`;
const WEBUSER = encodeURIComponent(
  process.env.VERIFY_WEBUSER_JSON ?? JSON.stringify(VERIFY.webuser),
);
const HEADERS = {
  'Content-Type': 'application/json',
  Accept: 'application/json',
  'x-suda-csrf-token': VERIFY.csrfToken,
  cookie: `suda-csrf-token=${VERIFY.csrfToken}`,
  'x-larkgw-suda-webuser': WEBUSER,
};

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} — ${detail}`);
  if (!ok) failures += 1;
};
const preview = (text) =>
  typeof text === 'string' ? text.slice(0, 40) : String(text);

const api = async (method, path, body, timeoutMs = 180000) => {
  const response = await fetch(`${BASE}/api/memory${path}`, {
    method,
    headers: HEADERS,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = data?.error?.message ?? JSON.stringify(data)?.slice(0, 200);
    throw new Error(`${method} ${path} → HTTP ${response.status}: ${message}`);
  }
  return data;
};

const causalCount = async (bankId) => {
  const stats = await api('GET', `/link-stats?bankId=${bankId}`);
  return stats.byFamily.find((row) => row.family === 'causal')?.count ?? 0;
};

const runTag = randomUUID().slice(0, 8);
const causeText = `测试库连接池配置被误改为2导致高峰期连接耗尽-${runTag}`;
const effectText = `业务系统在高峰期大面积超时的原因是${causeText}`;


const ctx = await createTestContext();
let bankId = null;
try {
  const bank = await api('POST', '/banks', {
    name: `[API_TEST] v123-verify-${runTag}`,
    background: 'v1.23.0 端到端验证临时库，跑完即删',
  });
  bankId = bank.id;
  console.log(`测试库: ${bank.name} (${bankId})`);

  console.log('\n[1] retain 带因果 → facts.caused_by 与 causal 边');
  const retain1 = await api('POST', '/retain', {
    bankId,
    content: causeText,
    source: `v123-verify-${runTag}`,
    occurredAt: '2026-11-20T08:00:00.000Z',
    skipIntegration: true,
  });
  console.log(`  retain#1 audit=${retain1.auditId.slice(0, 8)} degraded=${retain1.degraded} facts=${retain1.extracted.facts.length}`);
  const retain2 = await api('POST', '/retain', {
    bankId,
    content: effectText,
    source: `v123-verify-${runTag}`,
    occurredAt: '2026-11-20T09:00:00.000Z',
    skipIntegration: true,
  });
  console.log(`  retain#2 audit=${retain2.auditId.slice(0, 8)} degraded=${retain2.degraded} facts=${retain2.extracted.facts.length}`);
  check('retain 未降级', retain1.degraded === false && retain2.degraded === false,
    `degraded=${retain1.degraded}/${retain2.degraded}`);

  const facts = await api('GET', `/facts?bankId=${bankId}&pageSize=50`);
  const withCause = facts.items.filter((fact) => (fact.causedBy ?? []).length > 0);
  check('facts.caused_by 非空', withCause.length > 0,
    `${facts.items.length} 条事实中 ${withCause.length} 条带 causedBy`);
  for (const fact of withCause) {
    console.log(`  causedBy: ${JSON.stringify(fact.causedBy)} ← ${fact.content.slice(0, 40)}`);
  }
  const edgesAfterRetain = await causalCount(bankId);
  check('causal 边已建', edgesAfterRetain >= 1, `link-stats causal=${edgesAfterRetain}`);

  console.log('\n[2] 巩固撤回 → causal_links 落档 → 还原 → 边重建');
  const run = await api('POST', '/ops/consolidate', { bankId, limit: 100 });
  console.log(`  consolidate run=${run.runId.slice(0, 8)} candidates=${run.candidates} merged=${run.merged} invalidated=${run.invalidated}`);
  check('巩固产生真实撤回', run.merged + run.invalidated >= 1,
    `merged=${run.merged} invalidated=${run.invalidated}（重复对预筛本地合并）`);
  const archived = (await api('GET', `/invalidated?bankId=${bankId}&pageSize=50`))
    .items.find((unit) => unit.restorable && (unit.causalLinks ?? []).length > 0);
  check('带边撤回存档存在', archived !== undefined,
    archived
      ? `reason=${archived.reason} causalLinks=${archived.causalLinks.length}`
      : '无 restorable 且带边的存档');
  if (archived === undefined) throw new Error('带边撤回存档缺失，无法验证还原链路');

  const edgesBeforeRestore = await causalCount(bankId);
  const restored = await api('POST', `/invalidated/${archived.id}/restore`);
  check('还原成功', restored.restoredId === archived.sourceId && restored.rebuiltLinks >= 1,
    `restoredId=${restored.restoredId.slice(0, 8)} rebuilt=${restored.rebuiltLinks} dropped=${restored.droppedLinks}`);
  const backFact = (await api('GET', `/facts?bankId=${bankId}&pageSize=50`))
    .items.find((fact) => fact.id === archived.sourceId);
  check('原行已重插', backFact !== undefined, backFact ? backFact.content.slice(0, 40) : '缺失');
  const edgesAfterRestore = await causalCount(bankId);
  check('还原后 causal 边重建', edgesAfterRestore >= edgesBeforeRestore + 1,
    `还原前=${edgesBeforeRestore} 还原后=${edgesAfterRestore}`);

  console.log('\n[3] 同一模型刷新两次 → history 递增');
  const model = await api('POST', '/mental-models', {
    bankId,
    question: '测试库连接耗尽故障的原因与处置是什么？',
  });
  const refresh1 = await api('POST', `/mental-models/${model.id}/refresh`);
  check('第一次刷新 history+1 且存空答案前像',
    refresh1.history.length === model.history.length + 1 && refresh1.history[0]?.answer === '',
    `history=${model.history.length}→${refresh1.history.length}，history[0].answer=${JSON.stringify(refresh1.history[0]?.answer)}`);
  const refresh2 = await api('POST', `/mental-models/${model.id}/refresh`);
  check('第二次刷新 history 再+1', refresh2.history.length === refresh1.history.length + 1,
    `history=${refresh1.history.length}→${refresh2.history.length}`);
  check('history 最新在前且为上次答案',
    refresh2.history[0]?.answer === refresh1.answer,
    `history[0]="${preview(refresh2.history[0]?.answer)}" / 上次答案="${preview(refresh1.answer)}"`);
  check('history 长度不超过上限 20', refresh2.history.length <= 20,
    `refresh2.history.length=${refresh2.history.length}`);
} catch (error) {
  failures += 1;
  console.error(`ERROR ${error.message}`);
} finally {
  if (bankId !== null) {
    await deleteTestBank(ctx, bankId);
    console.log(`\n清理: 测试库 ${bankId.slice(0, 8)} 已级联删除`);
  }
  await closeTestContext(ctx);
}

console.log(`\nverify-v123: ${failures === 0 ? 'ALL PASS' : `${failures} FAILED`}`);
process.exit(failures === 0 ? 0 : 1);