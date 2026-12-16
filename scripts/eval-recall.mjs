/**
 * 召回质量评测（一条命令）：node scripts/eval-recall.mjs
 *
 * 口径（与 scripts/eval/golden-queries.json 的 notes 一致）：
 * - 固定 rerank 缺省 false（无 LLM 随机性，同数据两次运行指标一致，可复现）
 * - 指标：recall@5 / recall@10 / MRR / nDCG@10（二元相关，IDCG 按真值集大小封顶 10）
 * - 负例：返回为空或全部候选带 lowRelevance 记 pass，否则 fail 并列明细
 * - 报告落盘 tmp/eval/（缺省文件名带时间戳；基线报告用 --md-out 指定固定文件名）
 *
 * 参数：
 * - --out <path>  把逐题结果写成机器可读 JSON（供 scripts/eval/lib/paired-compare.mjs
 *   做两次运行的配对对比）；不传则不写文件，其余行为与历史一致
 * - --md-out <path>  Markdown 报告路径（缺省 tmp/eval/recall-run-<时间戳>.md）
 * - 兼容旧用法：--out 指向 .md 时仍按 Markdown 报告路径处理（历史基线命令）
 *
 * 归属：开发验证用，只读，不写任何数据。
 */
import {
  writeFileSync,
  mkdirSync,
  existsSync,
  readFileSync,
} from 'node:fs';
import { dirname } from 'node:path';

const VERIFY = {
  port: process.env.VERIFY_PORT ?? process.env.CLIENT_DEV_PORT ?? '8001',
  basePath: (
    process.env.VERIFY_BASE_PATH ??
    process.env.CLIENT_BASE_PATH ??
    '/app/app_17gbrhp6yta'
  ).replace(/\/+$/u, ''),
  csrfToken: process.env.VERIFY_CSRF_TOKEN ?? 'eval-recall',
  webuser: {
    user_id: process.env.VERIFY_USER_ID ?? '1868303418396868',
    tenant_id: Number(process.env.VERIFY_TENANT_ID ?? 63849986),
    app_id: process.env.VERIFY_APP_ID ?? 'app_17gbrhp6yta',
    env: process.env.VERIFY_ENV ?? 'preview',
    login_url: '',
    roles: null,
    user_type: '_employee',
    user_name: { en_us: 'Eval Bot', zh_cn: '评测助手' },
  },
};

const BASE = `http://127.0.0.1:${VERIFY.port}${VERIFY.basePath}`;
const HEADERS = {
  'Content-Type': 'application/json',
  Accept: 'application/json',
  'x-suda-csrf-token': VERIFY.csrfToken,
  cookie: `suda-csrf-token=${VERIFY.csrfToken}`,
  'x-larkgw-suda-webuser': encodeURIComponent(JSON.stringify(VERIFY.webuser)),
};

const TOKEN_BUDGET = Number(process.env.EVAL_TOKEN_BUDGET ?? 12000);
const RERANK = process.env.EVAL_RERANK === 'true';
// 固定关闭 LLM 判重：bank 缺省 dedup=true 会引入运行间非确定性（同参数两次候选集不同），
// 与 rerank=false 同理，评测只考察确定性检索链路；EVAL_DEDUP=true 可显式打开对照
const DEDUP = process.env.EVAL_DEDUP === 'true';
// 第六路 graph 扩散由 bank 级 recallGraphEnabled 控制（请求不发该参数），用 EVAL_GRAPH 显式
// 记录本次运行对应的库开关状态（缺省 false，与生产库一致），供 paired-compare 判口径是否可比
const GRAPH = process.env.EVAL_GRAPH === 'true';

const args = process.argv.slice(2);
const flagOf = (name) => {
  const idx = args.indexOf(name);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : null;
};

const outArg = flagOf('--out');
const mdOutArg = flagOf('--md-out');
// 兼容旧用法：--out 指向 .md 时是 Markdown 报告路径，不是 JSON
const legacyMdOut = outArg !== null && outArg.endsWith('.md') ? outArg : null;
const jsonOutPath = outArg !== null && legacyMdOut === null ? outArg : null;

async function recallOnce(bankId, query) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120000);
  try {
    const res = await fetch(`${BASE}/api/memory/recall`, {
      method: 'POST',
      headers: HEADERS,
      signal: controller.signal,
      body: JSON.stringify({
        bankId,
        query,
        rerank: RERANK,
        dedup: DEDUP,
        tokenBudget: TOKEN_BUDGET,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    return res.json();
  } finally {
    clearTimeout(timer);
  }
}

function nDCGAtK(hits, expectSet, k) {
  let dcg = 0;
  for (let i = 0; i < Math.min(hits.length, k); i += 1) {
    if (expectSet.has(hits[i].id)) {
      dcg += 1 / Math.log2(i + 2);
    }
  }
  const idealHits = Math.min(expectSet.size, k);
  let idcg = 0;
  for (let i = 0; i < idealHits; i += 1) {
    idcg += 1 / Math.log2(i + 2);
  }
  return idcg === 0 ? null : dcg / idcg;
}

function firstHitRank(hits, expectSet) {
  for (let i = 0; i < hits.length; i += 1) {
    if (expectSet.has(hits[i].id)) {
      return i + 1;
    }
  }
  return null;
}

async function main() {
  const goldenPath =
    process.env.EVAL_GOLDEN ?? 'scripts/eval/golden-queries.json';
  const golden = JSON.parse(readFileSync(goldenPath, 'utf8'));
  const bankId = flagOf('--bank') ?? golden.bankId;
  const positives = golden.queries.filter((x) => !x.negative);
  const negatives = golden.queries.filter((x) => x.negative);

  const rows = [];
  let recallSum5 = 0;
  let recallSum10 = 0;
  let mrrSum = 0;
  let ndcgSum = 0;

  for (const item of positives) {
    const expectSet = new Set(item.expect);
    const resp = await recallOnce(bankId, item.q);
    const hits = resp.items ?? [];
    const top5 = hits.slice(0, 5).filter((h) => expectSet.has(h.id)).length;
    const top10 = hits.slice(0, 10).filter((h) => expectSet.has(h.id)).length;
    const recall5 = top5 / expectSet.size;
    const recall10 = top10 / expectSet.size;
    const rank = firstHitRank(hits, expectSet);
    const mrr = rank === null ? 0 : 1 / rank;
    const ndcg = nDCGAtK(hits, expectSet, 10) ?? 0;
    recallSum5 += recall5;
    recallSum10 += recall10;
    mrrSum += mrr;
    ndcgSum += ndcg;
    rows.push({
      id: item.id,
      q: item.q,
      truth: expectSet.size,
      returned: hits.length,
      recall5,
      recall10,
      mrr,
      ndcg,
      firstRank: rank ?? '-',
    });
    console.log(
      `[${item.id}] recall@5=${recall5.toFixed(2)} @10=${recall10.toFixed(2)} ` +
        `MRR=${mrr.toFixed(2)} nDCG@10=${ndcg.toFixed(2)} 首命中第${rank ?? '∞'}位 ` +
        `(返回${hits.length}条) ${item.q}`,
    );
  }

  const negativeResults = [];
  for (const item of negatives) {
    const resp = await recallOnce(bankId, item.q);
    const hits = resp.items ?? [];
    const nonLow = hits.filter((h) => !h.lowRelevance);
    const pass = hits.length === 0 || nonLow.length === 0;
    negativeResults.push({
      id: item.id,
      q: item.q,
      returned: hits.length,
      nonLowRelevance: nonLow.length,
      pass,
      topSample: nonLow.slice(0, 2).map((h) => h.content.slice(0, 40)),
    });
    console.log(
      `[${item.id}] ${pass ? 'PASS' : 'FAIL'} 返回${hits.length}条/非低相关${nonLow.length}条 ${item.q}`,
    );
  }

  const n = positives.length;
  const summary = {
    runAt: new Date().toISOString(),
    bankId,
    rerank: RERANK,
    dedup: DEDUP,
    tokenBudget: TOKEN_BUDGET,
    positives: n,
    negatives: negatives.length,
    meanRecallAt5: recallSum5 / n,
    meanRecallAt10: recallSum10 / n,
    meanMRR: mrrSum / n,
    meanNDCGAt10: ndcgSum / n,
    negativePass: negativeResults.filter((x) => x.pass).length,
  };
  console.log('\n==== 汇总 ====');
  console.log(JSON.stringify(summary, null, 2));

  const pct = (v) => (v * 100).toFixed(1);
  const md = [
    `# 召回评测报告 ${summary.runAt}`,
    '',
    `- 库：${summary.bankId}`,
    `- 参数：rerank=${summary.rerank}，dedup=${summary.dedup}，tokenBudget=${summary.tokenBudget}`,
    `- 黄金集：${summary.positives} 正例 + ${summary.negatives} 负例（${goldenPath}）`,
    '',
    '## 汇总指标',
    '',
    '| 指标 | 值 |',
    '|---|---|',
    `| recall@5 | ${pct(summary.meanRecallAt5)}% |`,
    `| recall@10 | ${pct(summary.meanRecallAt10)}% |`,
    `| MRR | ${summary.meanMRR.toFixed(3)} |`,
    `| nDCG@10 | ${summary.meanNDCGAt10.toFixed(3)} |`,
    `| 负例通过 | ${summary.negativePass}/${summary.negatives} |`,
    '',
    '## 正例明细',
    '',
    '| id | 查询 | 真值数 | 返回数 | recall@5 | recall@10 | MRR | nDCG@10 | 首命中 |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows.map(
      (r) =>
        `| ${r.id} | ${r.q} | ${r.truth} | ${r.returned} | ${pct(r.recall5)}% | ${pct(r.recall10)}% | ${r.mrr.toFixed(2)} | ${r.ndcg.toFixed(2)} | ${r.firstRank} |`,
    ),
    '',
    '## 负例明细',
    '',
    '| id | 查询 | 返回数 | 非低相关 | 结果 | 非低相关样例 |',
    '|---|---|---|---|---|---|',
    ...negativeResults.map(
      (r) =>
        `| ${r.id} | ${r.q} | ${r.returned} | ${r.nonLowRelevance} | ${r.pass ? 'PASS' : 'FAIL'} | ${r.topSample.join(' / ') || '-'} |`,
    ),
    '',
  ].join('\n');

  const outDir = 'tmp/eval';
  if (!existsSync(outDir)) {
    mkdirSync(outDir, { recursive: true });
  }
  const outPath =
    mdOutArg ?? legacyMdOut ??
    `${outDir}/recall-run-${Date.now()}.md`;
  writeFileSync(outPath, `${md}\n`, 'utf8');
  console.log(`\n报告已落盘：${outPath}`);

  if (jsonOutPath) {
    // 逐题结果落盘：字段沿用上面已算出的逐题指标，不重算
    const perQuestion = {
      generatedAt: summary.runAt,
      bankId,
      switches: { rerank: RERANK, dedup: DEDUP, graph: GRAPH },
      aggregate: {
        recall5: summary.meanRecallAt5,
        recall10: summary.meanRecallAt10,
        mrr: summary.meanMRR,
        ndcg: summary.meanNDCGAt10,
      },
      items: rows.map((r) => ({
        id: r.id,
        question: r.q,
        recall5: r.recall5,
        recall10: r.recall10,
        mrr: r.mrr,
        ndcg: r.ndcg,
        firstRank: r.firstRank === '-' ? null : r.firstRank,
      })),
    };
    mkdirSync(dirname(jsonOutPath), { recursive: true });
    writeFileSync(jsonOutPath, `${JSON.stringify(perQuestion, null, 2)}\n`, 'utf8');
    console.log(`逐题结果已落盘：${jsonOutPath}`);
  }
}

main().catch((err) => {
  console.error('评测失败：', err);
  process.exit(1);
});
