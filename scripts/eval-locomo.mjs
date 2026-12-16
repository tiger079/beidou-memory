#!/usr/bin/env node
/**
 * LoCoMo 端到端评测（retain → recall → answer），零依赖 Node ≥ 22。
 *
 * 流程（每个 LoCoMo 会话样本一个独立记忆库）：
 * 1. 按 session 把对话逐段 retain 进北斗（内容带日期头，source=locomo），逐条轮询 audit 至落库完成；
 * 2. 对每个 QA：用问题做 recall，取召回记忆拼进 prompt，交 LLM 生成简短回答；
 * 3. 用标准 token-F1（SQuAD 归一化：小写 / 去标点 / 去冠词）对 gold answer 打分，按类别汇总。
 *
 * 这不是官方 LoCoMo 评测脚本：回答模型、召回参数、prompt 都在本文件里写死，属于
 * 「用本系统默认配置跑一遍」的公开可复现口径，结果受 LLM 与 embedding 模型影响。
 *
 * 环境变量：
 *   EVAL_BASE         北斗实例地址（默认 http://127.0.0.1:18140）
 *   EVAL_USER / EVAL_PASSWORD   控制台账号（用于建库 / retain / recall）
 *   EVAL_LLM_BASE     OpenAI 兼容端点（含 /v1），用于生成回答
 *   EVAL_LLM_KEY      端点 key（可空）
 *   EVAL_LLM_MODEL    回答模型 id
 *
 * 用法：
 *   node scripts/eval-locomo.mjs --data locomo10.json --sample 0 --out tmp/eval/locomo-sample0.json
 *   可选：--sample 0,1  --max-qa 50  --md-out tmp/eval/locomo-sample0.md --answer-model <id>
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};

const BASE = (process.env.EVAL_BASE ?? 'http://127.0.0.1:18140').replace(/\/+$/u, '');
const USER = process.env.EVAL_USER ?? 'eval';
const PASSWORD = process.env.EVAL_PASSWORD ?? '';
const LLM_BASE = (process.env.EVAL_LLM_BASE ?? '').replace(/\/+$/u, '');
const LLM_KEY = process.env.EVAL_LLM_KEY ?? '';
const LLM_MODEL = argOf('answer-model', process.env.EVAL_LLM_MODEL ?? '');

const DATA_PATH = argOf('data', 'locomo10.json');
const SAMPLES = String(argOf('sample', '0')).split(',').map((s) => Number(s.trim()));
const MAX_QA = argOf('max-qa', '') === '' ? 0 : Number(argOf('max-qa', '0'));
const OUT_JSON = argOf('out', 'tmp/eval/locomo-run.json');
const MD_OUT = argOf('md-out', '');
const TOPK = Number(argOf('topk', '10'));
const POLL_TIMEOUT_MS = Number(argOf('poll-timeout-ms', '420000'));
const EXISTING_BANK = argOf('bank', '');

if (!PASSWORD) throw new Error('EVAL_PASSWORD 未设置');
if (!LLM_BASE || !LLM_MODEL) throw new Error('EVAL_LLM_BASE / EVAL_LLM_MODEL 未设置');

let cookieHeader = '';
let csrfToken = '';

async function beidou(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookieHeader) headers.Cookie = cookieHeader;
  if (method !== 'GET' && csrfToken) headers['x-hm-csrf-token'] = csrfToken;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  if (!res.ok) {
    throw new Error(`${method} ${path} -> ${res.status}: ${typeof json === 'string' ? json.slice(0, 200) : JSON.stringify(json).slice(0, 200)}`);
  }
  return json;
}

function collectCookies(res) {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  const jar = new Map();
  for (const c of cookieHeader ? cookieHeader.split('; ') : []) {
    const i = c.indexOf('=');
    if (i > 0) jar.set(c.slice(0, i), c.slice(i + 1));
  }
  for (const raw of list) {
    const pair = raw.split(';')[0];
    const i = pair.indexOf('=');
    if (i > 0) jar.set(pair.slice(0, i), pair.slice(i + 1));
  }
  cookieHeader = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  csrfToken = jar.get('hm-csrf') ?? csrfToken;
}

async function login() {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: USER, password: PASSWORD }),
  });
  if (!res.ok) throw new Error(`login failed ${res.status}: ${(await res.text()).slice(0, 200)}`);
  collectCookies(res);
  if (!csrfToken) {
    const me = await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cookieHeader } });
    collectCookies(me);
  }
  if (!csrfToken) throw new Error('登录后没有拿到 hm-csrf cookie');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitAuditDone(bankId, auditId) {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const page = await beidou(`/api/memory/audit?bankId=${bankId}&page=1&pageSize=100`);
    const item = (page.items ?? []).find((it) => it.id === auditId);
    if (item && !['processing', 'extracting'].includes(item.status)) return item.status;
    await sleep(2000);
  }
  return 'timeout';
}

async function ingest(conv) {
  const sessionNums = Object.keys(conv)
    .map((k) => /^session_(\d+)$/u.exec(k))
    .filter(Boolean)
    .map((m) => Number(m[1]))
    .sort((a, b) => a - b);
  const auditIds = [];
  for (const s of sessionNums) {
    const date = conv[`session_${s}_date_time`] ?? '';
    const turns = conv[`session_${s}`] ?? [];
    const lines = turns.map((t) => `${t.speaker}: ${t.text}`).join('\n');
    const content = `Date: ${date}\n${lines}`;
    const res = await beidou('/api/memory/retain', {
      method: 'POST',
      body: { bankId: currentBankId, content, source: 'locomo' },
    });
    const auditId = res.auditId ?? res.id;
    if (!auditId) throw new Error(`retain 无 auditId: ${JSON.stringify(res).slice(0, 200)}`);
    await waitAuditDone(currentBankId, auditId);
    auditIds.push(auditId);
  }
  return { sessions: sessionNums.length, auditIds };
}

let currentBankId = '';

async function recall(question) {
  const t0 = Date.now();
  const res = await beidou('/api/memory/recall', {
    method: 'POST',
    body: { bankId: currentBankId, query: question },
  });
  const ms = Date.now() - t0;
  const items = (res.items ?? []).slice(0, TOPK).map((it) => it.content).filter(Boolean);
  return { memories: items, recallMs: ms };
}

async function answerWithLLM(question, memories) {
  const sys = 'You answer questions about a past conversation between two people. Use only the memory notes provided. Be concise (short phrase or sentence). If the memories do not contain the answer, reply exactly "Unknown".';
  const userMsg = `Memory notes:\n${memories.map((m, i) => `[${i + 1}] ${m}`).join('\n')}\n\nQuestion: ${question}\nAnswer:`;
  const t0 = Date.now();
  const res = await fetch(`${LLM_BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(LLM_KEY ? { Authorization: `Bearer ${LLM_KEY}` } : {}),
    },
    body: JSON.stringify({
      model: LLM_MODEL,
      temperature: 0,
      max_tokens: 80,
      messages: [
        { role: 'system', content: sys },
        { role: 'user', content: userMsg },
      ],
    }),
  });
  const ms = Date.now() - t0;
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = await res.json();
  const text = (json.choices?.[0]?.message?.content ?? '').trim();
  const usage = json.usage ?? {};
  return { text, ms, promptTokens: usage.prompt_tokens ?? 0, completionTokens: usage.completion_tokens ?? 0 };
}

function normalize(s) {
  return String(s)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/gu, ' ')
    .replace(/\b(a|an|the)\b/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

function tokenF1(pred, gold) {
  const p = normalize(pred).split(' ').filter(Boolean);
  const g = normalize(gold).split(' ').filter(Boolean);
  if (p.length === 0 && g.length === 0) return 1;
  if (p.length === 0 || g.length === 0) return 0;
  const counts = new Map();
  for (const t of g) counts.set(t, (counts.get(t) ?? 0) + 1);
  let common = 0;
  for (const t of p) {
    const c = counts.get(t) ?? 0;
    if (c > 0) {
      common += 1;
      counts.set(t, c - 1);
    }
  }
  if (common === 0) return 0;
  const precision = common / p.length;
  const recall = common / g.length;
  return (2 * precision * recall) / (precision + recall);
}

const CAT_NAMES = {
  1: 'multi-hop',
  2: 'temporal',
  3: 'open-domain',
  4: 'single-hop',
  5: 'adversarial',
};

async function main() {
  const data = JSON.parse(readFileSync(DATA_PATH, 'utf8'));
  await login();
  const results = [];

  for (const idx of SAMPLES) {
    const sample = data[idx];
    if (!sample) throw new Error(`sample ${idx} 不存在`);
    let ing = { sessions: 0, auditIds: [] };
    if (EXISTING_BANK) {
      currentBankId = EXISTING_BANK;
      console.log(`[sample ${idx}] reuse bank=${currentBankId} (skip ingest)`);
    } else {
      const bank = await beidou('/api/memory/banks', {
        method: 'POST',
        body: { name: `locomo-${sample.sample_id}-${Date.now()}` },
      });
      currentBankId = bank.id;
      console.log(`[sample ${idx}] ${sample.sample_id} bank=${bank.id}`);

      const t0 = Date.now();
      ing = await ingest(sample.conversation);
      console.log(`[sample ${idx}] ingested ${ing.sessions} sessions in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    }

    const qas = MAX_QA > 0 ? sample.qa.slice(0, MAX_QA) : sample.qa;
    for (let qi = 0; qi < qas.length; qi += 1) {
      const qa = qas[qi];
      try {
        const { memories, recallMs } = await recall(qa.question);
        const ans = await answerWithLLM(qa.question, memories);
        const f1 = tokenF1(ans.text, qa.answer);
        results.push({
          sample: idx,
          sampleId: sample.sample_id,
          qIndex: qi,
          category: qa.category,
          question: qa.question,
          gold: String(qa.answer),
          pred: ans.text,
          f1,
          recallMs,
          answerMs: ans.ms,
          promptTokens: ans.promptTokens,
          completionTokens: ans.completionTokens,
          memoriesUsed: memories.length,
        });
      } catch (err) {
        results.push({
          sample: idx,
          sampleId: sample.sample_id,
          qIndex: qi,
          category: qa.category,
          question: qa.question,
          gold: String(qa.answer),
          error: err instanceof Error ? err.message : String(err),
        });
      }
      if ((qi + 1) % 10 === 0 || qi + 1 === qas.length) {
        console.log(`[sample ${idx}] QA ${qi + 1}/${qas.length}`);
      }
    }
  }

  const ok = results.filter((r) => !r.error);
  const agg = (rows) => ({
    n: rows.length,
    f1: rows.length ? rows.reduce((s, r) => s + r.f1, 0) / rows.length : 0,
    recallMsAvg: rows.length ? rows.reduce((s, r) => s + r.recallMs, 0) / rows.length : 0,
    answerMsAvg: rows.length ? rows.reduce((s, r) => s + r.answerMs, 0) / rows.length : 0,
    promptTokensAvg: rows.length ? rows.reduce((s, r) => s + r.promptTokens, 0) / rows.length : 0,
  });
  const byCat = {};
  for (const c of [1, 2, 3, 4, 5]) {
    const rows = ok.filter((r) => r.category === c);
    if (rows.length) byCat[CAT_NAMES[c]] = agg(rows);
  }
  const report = {
    dataset: 'locomo10 (snap-research/locomo)',
    samples: SAMPLES,
    answerModel: LLM_MODEL,
    recall: { topk: TOPK },
    total: results.length,
    errors: results.length - ok.length,
    overall: agg(ok),
    byCategory: byCat,
    generatedAt: new Date().toISOString(),
    results,
  };
  mkdirSync(dirname(OUT_JSON), { recursive: true });
  writeFileSync(OUT_JSON, JSON.stringify(report, null, 2));
  console.log('OVERALL', JSON.stringify(report.overall));
  console.log('BYCAT', JSON.stringify(byCat));
  if (MD_OUT) {
    const lines = [
      '# LoCoMo 评测结果',
      '',
      `- 数据集：locomo10（snap-research/locomo），样本 ${SAMPLES.join(', ')}`,
      `- 回答模型：${LLM_MODEL}（temperature 0，max_tokens 80）`,
      `- 召回：默认参数，top-${TOPK} 条拼入 prompt`,
      `- 指标：token-F1（SQuAD 归一化），按类别平均`,
      `- 题数：${ok.length}（错误 ${results.length - ok.length}）`,
      `- 生成时间：${report.generatedAt}`,
      '',
      '| 类别 | n | F1 | recall ms | answer ms |',
      '|---|---:|---:|---:|---:|',
      ...Object.entries(byCat).map(
        ([k, v]) => `| ${k} | ${v.n} | ${v.f1.toFixed(3)} | ${v.recallMsAvg.toFixed(0)} | ${v.answerMsAvg.toFixed(0)} |`,
      ),
      `| **overall** | ${report.overall.n} | **${report.overall.f1.toFixed(3)}** | ${report.overall.recallMsAvg.toFixed(0)} | ${report.overall.answerMsAvg.toFixed(0)} |`,
      '',
    ];
    mkdirSync(dirname(MD_OUT), { recursive: true });
    writeFileSync(MD_OUT, lines.join('\n'));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
