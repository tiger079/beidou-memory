#!/usr/bin/env node
/**
 * 技能卡自动生成黄金集评测（设计稿 §6.3）。
 *
 * 前置：dev 或运行态已设 SKILL_AUTOGEN_MODE=suggest；准备一个 active 的 [API_TEST] 智能体/记忆库。
 *
 * 用法：
 *   node scripts/eval-skill-autogen.mjs --agent <agentId> --bank <bankId> \
 *     [--agent-key <openapi key>] [--limit 6] [--all] [--tag create|merge|supersede|skip] \
 *     [--ids c01,c02] [--fresh-bank] [--accept-supersede] [--cleanup] [--out tmp/eval.json]
 *
 * --fresh-bank：每组新建独立 [API_TEST] 智能体/记忆库（expect=create 隐含空库假设，
 * 同库连跑会互相污染期望）；--accept-supersede：分类器判 supersede 的候选走 accept
 * 验证退役落库（旧卡 archived + superseded_by + superseded 事件）；--cleanup：结束后
 * 停用并删除本轮新建的智能体（级联删库，仅限本轮自建）。
 *
 * 流程：逐用例灌入 golden episodes（同簇）→ 触发扫描 → 读候选 → 按 evidence.episodeIds
 * 定位本轮候选 → 比对 classifier.action 与期望（skip 期望候选不落池或落 verify_failed）。
 * 指标：命中率（按 expect 分组）、误建率（expect=skip 却落 pending）、错误数。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const BASE = process.env.EVAL_BASE_URL ?? 'http://127.0.0.1:8001/app';
const APP_ID = process.env.APP_ID ?? process.env.app_id ?? '';
const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};
const flag = (name) => args.includes(`--${name}`);

const agentIdArg = argOf('agent', '');
const bankIdArg = argOf('bank', '');
const agentKey = argOf('agent-key', process.env.EVAL_AGENT_KEY ?? '');
const limit = flag('all') ? Number.POSITIVE_INFINITY : Number(argOf('limit', '6'));
const onlyTag = argOf('tag', '');
const onlyIds = argOf('ids', '').split(',').map((s) => s.trim()).filter((s) => s !== '');
const freshBank = flag('fresh-bank');
const acceptSupersede = flag('accept-supersede');
const cleanup = flag('cleanup');
const outFile = argOf('out', '');
// 本地入口不经平台网关，API Key 不生效（身份为空会被 RLS 拒）；
// 未传 Key 时带 CSRF 双头走 dev server 注入的登录态（与手写 curl 同款）
const localCsrf = agentKey === '' ? randomUUID().replace(/-/g, '') : '';
// 本地入口不经平台网关，openapi 路由拿不到身份（RLS 会拒写）；
// 生产用 EVAL_AGENT_KEY，本地自测用 EVAL_WEBUSER 传平台身份头（与 api_request 工具同款）
const webuser = process.env.EVAL_WEBUSER ?? '';

if (!APP_ID) {
  console.error('缺少 APP_ID/app_id 环境变量');
  process.exit(2);
}
if (!freshBank && (agentIdArg === '' || bankIdArg === '')) {
  console.error('缺少 --agent <agentId> 或 --bank <bankId>（或改用 --fresh-bank）');
  process.exit(2);
}

let agentId = agentIdArg;
let bankId = bankIdArg;
const createdAgents = [];

const golden = JSON.parse(
  readFileSync(new URL('./eval/skill-autogen-golden.json', import.meta.url), 'utf8'),
);

const openapiUrl = (path) => `${BASE}/${APP_ID}/openapi/memory/agents/${agentId}${path}`;
const apiUrl = (path) => `${BASE}/${APP_ID}/api/memory${path}`;

function jsonHeaders() {
  const h = { 'content-type': 'application/json' };
  if (agentKey !== '') {
    h.authorization = `Bearer ${agentKey}`;
  } else {
    h.cookie = `suda-csrf-token=${localCsrf}`;
    h['x-suda-csrf-token'] = localCsrf;
    if (webuser !== '') h['x-larkgw-suda-webuser'] = webuser;
  }
  return h;
}

async function call(url, method, body, auth = false) {
  const res = await fetch(url, {
    method,
    headers: jsonHeaders(),
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(180000),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${method} ${url} → ${res.status}: ${text.slice(0, 200)}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${method} ${url} 返回非 JSON：${text.slice(0, 120)}`);
  }
}

async function ingestEpisodes(item, runId) {
  const ids = [];
  for (const [index, episode] of item.episodes.entries()) {
    const result = await call(
      openapiUrl('/episodes'),
      'POST',
      {
        agentId,
        taskId: `eval-${item.id}-${runId}-${index}`,
        goal: episode.goal,
        outcome: episode.outcome,
        steps: episode.steps,
        occurredAt: new Date(Date.now() - (item.episodes.length - index) * 60000).toISOString(),
      },
      true,
    );
    if (result.episodeId !== undefined) ids.push(result.episodeId);
  }
  return ids;
}

// 预置旧卡走控制台同步 retain：openapi retain 是异步受理，排空由 record_change
// 触发器投递到已发布版本（跑旧代码），新增入参字段与本地改动都不生效且要盲等
async function seedExistingCard(item, runId) {
  if (item.existingCard === undefined) return;
  await call(
    apiUrl('/retain'),
    'POST',
    {
      bankId,
      source: 'eval-golden',
      content: `${item.existingCard.name}：${item.existingCard.invocationGuide ?? ''}`,
      taskId: `eval-${item.id}-${runId}-card`,
      skillCard: {
        name: item.existingCard.name,
        invocationGuide: item.existingCard.invocationGuide,
        procedure: (item.existingCard.procedure ?? []).map((step) => ({ step: step.step })),
        ...(item.existingCard.eta !== undefined ? { eta: item.existingCard.eta } : {}),
      },
    },
    true,
  );
}

async function createFreshAgent(caseId, runId) {
  const agent = await call(apiUrl('/agents'), 'POST', {
    agentName: `[API_TEST] eval-golden-${caseId}-${runId}`,
    agentType: 'other',
    channel: 'C',
    description: '黄金集评测独立库（用后即删）',
    bankName: `[API_TEST] eval-golden-bank-${caseId}-${runId}`,
  });
  agentId = agent.id;
  bankId = agent.bankId;
  createdAgents.push(agent.id);
}

async function deleteAgent(id) {
  await call(apiUrl(`/agents/${id}`), 'PATCH', { status: 'disabled' });
  await call(apiUrl(`/agents/${id}`), 'DELETE');
}

async function verifySupersedeAccept(candidate) {
  const targetId = candidate.classifier?.targetId;
  if (targetId === undefined || targetId === '') return { ok: false, detail: '无 targetId' };
  const decided = await call(
    apiUrl(`/skill-candidates/${candidate.id}/accept`),
    'POST',
    { bankId },
  );
  if (decided.status !== 'superseded') {
    return { ok: false, detail: `accept 返回 status=${decided.status}` };
  }
  const page = await call(`${apiUrl('/skill-cards')}?bankId=${bankId}&page=1&pageSize=100`, 'GET');
  const old = (page.items ?? []).find((card) => card.id === targetId);
  if (old === undefined) return { ok: false, detail: '旧卡不在列表' };
  const retired = old.status === 'archived' && old.supersededBy === decided.skillId;
  return { ok: retired, detail: `旧卡 status=${old.status} supersededBy=${old.supersededBy ?? 'null'}` };
}

const results = [];
let executed = 0;

for (const item of golden.cases) {
  if (executed >= limit) break;
  if (onlyTag !== '' && item.expect !== onlyTag) continue;
  if (onlyIds.length > 0 && !onlyIds.includes(item.id)) continue;
  executed += 1;
  const runId = randomUUID().slice(0, 8);
  process.stdout.write(`[${item.id}] expect=${item.expect} …`);
  try {
    if (freshBank) await createFreshAgent(item.id, runId);
    await seedExistingCard(item, runId);
    const episodeIds = await ingestEpisodes(item, runId);
    await call(apiUrl('/ops/skill-autogen-scan'), 'POST', { bankId });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const page = await call(
      `${apiUrl('/skill-candidates')}?bankId=${bankId}&page=1&pageSize=100`,
      'GET',
    );
    const mine = (page.items ?? []).filter((candidate) =>
      (candidate.evidence?.episodeIds ?? []).some((id) => episodeIds.includes(id)),
    );
    const latest = mine.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )[0];
    const actual = latest === undefined ? 'skip' : latest.classifier?.action ?? 'skip';
    let pass = actual === item.expect;
    let acceptDetail;
    if (acceptSupersede && actual === 'supersede' && latest !== undefined) {
      const verdict = await verifySupersedeAccept(latest);
      acceptDetail = verdict.detail;
      pass = pass && verdict.ok;
    }
    results.push({ id: item.id, expect: item.expect, actual, pass, ...(acceptDetail !== undefined ? { acceptDetail } : {}) });
    console.log(` ${pass ? 'PASS' : 'MISS'}（actual=${actual}${acceptDetail !== undefined ? `，accept：${acceptDetail}` : ''}）`);
  } catch (error) {
    console.log(` ERROR：${error instanceof Error ? error.message : String(error)}`);
    results.push({ id: item.id, expect: item.expect, actual: 'error', pass: false });
  }
}

const byTag = new Map();
for (const r of results) {
  const key = r.expect;
  const bucket = byTag.get(key) ?? { total: 0, pass: 0 };
  bucket.total += 1;
  if (r.pass) bucket.pass += 1;
  byTag.set(key, bucket);
}
console.log('\n=== 汇总 ===');
for (const [tag, bucket] of byTag.entries()) {
  console.log(`${tag}: ${bucket.pass}/${bucket.total} 命中`);
}
const errors = results.filter((r) => r.actual === 'error').length;
console.log(`总数 ${results.length}，错误 ${errors}`);

if (outFile !== '') {
  writeFileSync(outFile, JSON.stringify({ results, byTag: Object.fromEntries(byTag) }, null, 2));
  console.log(`结果已写入 ${outFile}`);
}
if (cleanup) {
  for (const id of createdAgents) {
    try {
      await deleteAgent(id);
    } catch (error) {
      console.error(`清理失败 ${id}：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  console.log(`已清理本轮新建智能体 ${createdAgents.length} 个`);
}
process.exit(errors === 0 ? 0 : 1);
