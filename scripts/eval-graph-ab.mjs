/**
 * v1.46.0 图通道三信号 A/B 对照探针：
 * 对黄金集全部正例逐题跑 recall 两次（graph 关/开），对比 top5 命中与首命中位次。
 * 开关走 PATCH banks/:id 的 recallGraphEnabled（库级），finally 恢复原值。
 * 只读记忆数据；唯一的写是对目标库 graph 开关的临时翻转（结束即还原并回读核验）。
 * 运行：node scripts/eval-graph-ab.mjs [--bank <id>]
 */
import { readFileSync, writeFileSync } from 'node:fs';

const PORT = process.env.CLIENT_DEV_PORT ?? '8001';
const BASE_PATH = (process.env.CLIENT_BASE_PATH ?? '/app/app_17gbrhp6yta').replace(/\/+$/u, '');
const CSRF = 'eval-graph-ab';
const BASE = `http://127.0.0.1:${PORT}${BASE_PATH}`;
const HEADERS = {
  'Content-Type': 'application/json',
  Accept: 'application/json',
  'x-suda-csrf-token': CSRF,
  cookie: `suda-csrf-token=${CSRF}`,
  'x-larkgw-suda-webuser': encodeURIComponent(JSON.stringify({
    user_id: process.env.VERIFY_USER_ID ?? '1868303418396868',
    tenant_id: Number(process.env.VERIFY_TENANT_ID ?? 63849986),
    app_id: 'app_17gbrhp6yta',
    env: 'preview',
    login_url: '',
    roles: null,
    user_type: '_employee',
    user_name: { en_us: 'Eval Bot', zh_cn: '评测助手' },
  })),
};

async function call(path, method, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: HEADERS,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

async function recall(bankId, query) {
  const resp = await call('/api/memory/recall', 'POST', {
    bankId, query, rerank: false, dedup: false, tokenBudget: 12000,
  });
  return resp.items ?? [];
}

function metrics(hits, expectSet) {
  const top5 = hits.slice(0, 5).filter((h) => expectSet.has(h.id)).length;
  let rank = null;
  for (let i = 0; i < hits.length; i += 1) {
    if (expectSet.has(hits[i].id)) { rank = i + 1; break; }
  }
  return { top5, recall5: top5 / expectSet.size, rank };
}

const golden = JSON.parse(readFileSync('scripts/eval/golden-queries.json', 'utf8'));
const args = process.argv.slice(2);
const bankIdx = args.indexOf('--bank');
const bankId = bankIdx >= 0 ? args[bankIdx + 1] : golden.bankId;
const positives = golden.queries.filter((x) => !x.negative);

const bankBefore = await call(`/api/memory/banks/${bankId}`, 'GET');
const original = bankBefore.recallGraphEnabled;
console.log(`bank=${bankId} 原 graph 开关=${original}`);

const rows = [];
try {
  for (const mode of [false, true]) {
    await call(`/api/memory/banks/${bankId}`, 'PATCH', { recallGraphEnabled: mode });
    for (const item of positives) {
      const hits = await recall(bankId, item.q);
      const m = metrics(hits, new Set(item.expect));
      const row = rows.find((r) => r.id === item.id) ?? { id: item.id, q: item.q, truth: item.expect.length };
      row[mode ? 'on' : 'off'] = m;
      row.graphHits = mode ? hits.filter((h) => (h.channels ?? []).includes?.('graph')).length : row.graphHits;
      if (!rows.includes(row)) rows.push(row);
      console.log(`[${item.id}] graph=${mode ? 'on ' : 'off'} recall@5=${m.recall5.toFixed(2)} 首命中=${m.rank ?? '∞'}`);
    }
  }
} finally {
  await call(`/api/memory/banks/${bankId}`, 'PATCH', { recallGraphEnabled: original });
  const bankAfter = await call(`/api/memory/banks/${bankId}`, 'GET');
  if (bankAfter.recallGraphEnabled !== original) {
    throw new Error(`开关恢复失败！当前=${bankAfter.recallGraphEnabled} 期望=${original}`);
  }
  console.log(`开关已恢复=${original}`);
}

const sum = (key, field) => rows.reduce((acc, r) => acc + (r[key]?.[field] ?? 0), 0) / rows.length;
const improved = rows.filter((r) => r.on.recall5 > r.off.recall5);
const regressed = rows.filter((r) => r.on.recall5 < r.off.recall5);
const rankBetter = rows.filter((r) => (r.on.rank ?? 99) < (r.off.rank ?? 99));
const rankWorse = rows.filter((r) => (r.on.rank ?? 99) > (r.off.rank ?? 99));

const lines = [
  '# v1.46.0 图通道三信号 A/B 对照（graph 关 vs 开）',
  '',
  `- 日期：${new Date().toISOString().slice(0, 10)}；库：${bankId}；${positives.length} 正例，rerank=false + dedup=false`,
  `- 开关走 PATCH banks（库级），结束恢复原值=${original} 并回读核验`,
  '',
  '| 口径 | recall@5 均值 | 首命中位次改善题数 | 恶化题数 |',
  '|---|---|---|---|',
  `| graph 关（五路基线） | ${(sum('off', 'recall5') * 100).toFixed(1)}% | - | - |`,
  `| graph 开（三信号） | ${(sum('on', 'recall5') * 100).toFixed(1)}% | ${rankBetter.length} | ${rankWorse.length} |`,
  '',
  `- recall@5 提升题：${improved.map((r) => r.id).join(', ') || '无'}`,
  `- recall@5 回退题：${regressed.map((r) => r.id).join(', ') || '无'}`,
  '',
  '| id | 查询 | 真值数 | 关 recall@5 | 开 recall@5 | 关首命中 | 开首命中 |',
  '|---|---|---|---|---|---|---|',
  ...rows.map((r) => `| ${r.id} | ${r.q} | ${r.truth} | ${(r.off.recall5 * 100).toFixed(1)}% | ${(r.on.recall5 * 100).toFixed(1)}% | ${r.off.rank ?? '∞'} | ${r.on.rank ?? '∞'} |`),
  '',
];
writeFileSync('tmp/eval/graph-ab-v146.md', lines.join('\n'));
console.log('报告已落盘 tmp/eval/graph-ab-v146.md');
