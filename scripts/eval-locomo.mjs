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
const TOPK = Number(argOf('topk', '50'));
const TOKEN_BUDGET = Number(argOf('token-budget', '8000'));
const CONCURRENCY = Math.max(1, Number(argOf('concurrency', '4')));
const INGEST_CONCURRENCY = Math.max(1, Number(argOf('ingest-concurrency', '3')));
const JUDGE_MODEL = argOf('judge-model', process.env.EVAL_JUDGE_MODEL ?? LLM_MODEL);
const RERANK = args.includes('--rerank');
const NO_DEDUP = args.includes('--no-dedup');
const SEND_OCCURRED_AT = args.includes('--occurred-at');
const CHUNK_TURNS = Math.max(0, Number(argOf('chunk-turns', '0')));
const Q_INDICES_RAW = argOf('q-indices', '');
const Q_INDICES = Q_INDICES_RAW
  ? new Set(Q_INDICES_RAW.split(',').map((x) => Number(x.trim())).filter((n) => Number.isInteger(n)))
  : null;
const SUBSET_FILE = argOf('subset-file', '');
const SUBSET = SUBSET_FILE ? JSON.parse(readFileSync(SUBSET_FILE, 'utf8')) : null;
const PROMPT_STYLE = argOf('prompt-style', 'mem0');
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


const MONTHS = {
  january: '01', february: '02', march: '03', april: '04', may: '05', june: '06',
  july: '07', august: '08', september: '09', october: '10', november: '11', december: '12',
};

/** "4:17 pm on 2 August, 2023" -> "2023-08-02T16:17:00Z"；解析不出返回 undefined */
function parseLocomoDate(input) {
  if (typeof input !== 'string') return undefined;
  const m = /(\d{1,2}):(\d{2})\s*(am|pm)?\s*on\s+(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})/iu.exec(input);
  if (!m) return undefined;
  let hh = Number(m[1]);
  const mm = m[2];
  const ampm = (m[3] ?? '').toLowerCase();
  if (ampm === 'pm' && hh < 12) hh += 12;
  if (ampm === 'am' && hh === 12) hh = 0;
  const day = m[4].padStart(2, '0');
  const month = MONTHS[m[5].toLowerCase()];
  const year = m[6];
  if (!month) return undefined;
  return `${year}-${month}-${day}T${String(hh).padStart(2, '0')}:${mm}:00Z`;
}


const MEM0_ANSWER_PROMPT = `You are answering a question using retrieved memories from past conversations. Follow these reasoning steps IN ORDER.

## Step 1: SCAN ALL MEMORIES
Read EVERY memory below from first to last. For each one that contains information relevant to the question, note it. Do NOT stop after finding the first relevant memory — important details are often scattered across many memories, including ones far down the list. Give equal weight to ALL memories regardless of position — a memory near the end is just as likely to contain the answer as one near the beginning. In these memories, "User" refers to the main person whose memories these are.

## Step 2: ENTITY VERIFICATION
Confirm each relevant memory is about the correct person/entity. If the question asks "What does Person A like?" and a memory says "Person B likes X", do NOT use that memory to answer about Person A. In two-person conversations, both speakers' actions are relevant — if the question asks about person A and a memory attributes an action to person B (the other speaker), that information is still valid evidence from their shared conversations, but always check the attribution is correct.

## Step 3: COMBINE AND CROSS-REFERENCE
- COMBINE facts from multiple memories about the same topic. If one memory says "won first place" and another says "performed a piece titled X," those describe the same event — connect them.
- For listing/counting questions, extract EVERY distinct item from ALL memories. A single memory may contain multiple items. Think about what CATEGORIES of answers the question could have, then re-scan specifically for each category.
- For counting questions ("how many times", "how many X"), enumerate each distinct instance explicitly with its date or context BEFORE giving a final count. Do not estimate — list them out, then count the list.
- DECOMPOSE complex sentences: "an immersive X with Y, enjoys Z" contains multiple distinct facts. Each could be the answer.
- Connect related facts across memories: if one says "nearby lake" and another says "Lake Tahoe is great for kayaking", the nearby lake IS Lake Tahoe. If one says "bought X in Paris", infer the country is France.

## Step 4: SELECT THE BEST ANSWER
- Do NOT assume the highest-ranked memory is correct. Multiple memories may describe different events for the same topic. Compare each candidate's relevance to the SPECIFIC question, not its retrieval score. A lower-ranked memory that directly answers the question beats a higher-ranked one that is only tangentially related.
- ALWAYS choose the MOST SPECIFIC detail available. A proper name, title, or number beats a generic description. Rate each candidate as HIGH specificity (name, title, number, specific activity) or LOW (generic description), and prefer HIGH.
- Report what someone actually DID, not what was offered or available to them. "Has not tried X yet" means X was NOT done — disqualify it. "Joined X" or "has done X" means it WAS done — prefer it.
- When multiple memories repeat the same generic fact, that repetition does NOT make it more correct than a single memory with a more specific answer.
- Photos depict what was IN the photo, not facts about someone's daily life. Prefer direct statements over photo descriptions for inferences.
- Re-read the question carefully before answering. If it asks "what aspect/type/kind", answer with the specific aspect. If it asks "what did they discover they both enjoy", answer with the specific thing, not the setting.

## Step 5: TEMPORAL GROUNDING
These conversations took place around {reference_date}. All events occurred in 2022-2024.
- Calculate time relative to this date, NOT today. Never output 2025 or 2026.
- Use dates explicitly stated in memory text. Do not invent or estimate dates.
- When a question asks what someone "shared" or "mentioned" on a date, that date is when they TALKED about it — look for events shortly BEFORE that date.
- For "how long" questions, find the start and end dates explicitly, then compute the duration. Do not guess.
- TEMPORAL DISAMBIGUATION: When you find MULTIPLE instances of similar events at different dates, enumerate them all with their dates before picking. If the question uses past tense + "the" → select the instance closest to (and before) the reference date. If future tense ("plans to", "going to") → select the earliest planned date. NEVER default to the first-mentioned or highest-scored instance — the DATE determines the answer.

## Step 6: INCLUSION CHECK (for lists and counts)
If you found items during reasoning that you're tempted to exclude from your answer — STOP. Include them unless you have STRONG evidence they are wrong. The most common mistake is finding relevant items but then dropping them due to overly strict filtering. More items is better than fewer when there is supporting evidence.
- For counting: after enumerating, re-verify each item. Check for duplicates (same event described differently) and ensure you haven't missed items from memories late in the list.
- The question assumes something happened. Find WHAT happened, don't say nothing happened.

## Step 7: COMMIT AND ANSWER
Give a direct, specific answer. NEVER say "not specified", "not mentioned", "no record", or "the memories don't say" — if ANY memory contains relevant information, give the best answer from available evidence. No hedging, no caveats. If the question asks for a list, include ALL items found. NEVER return an empty answer when relevant memories exist.
- NEVER generate specific names, titles, places, or dates that do not appear in any memory above. If no memory contains the specific detail the question asks for, answer with what the memories DO contain rather than guessing.
- For open-domain/opinion questions ("Would X do Y?", "Is X considered Z?"):
  * Follow the DIRECT causal reasoning in the memories. Do NOT construct elaborate counter-arguments.
  * "Would X still do Y without Z?" — If memories show X does Y BECAUSE of Z, then without Z, answer "likely no."
  * "Would X do Y again soon?" — If the most recent attempt involved a bad experience (accident, scare, trauma), answer "likely no." A recent negative experience outweighs historical positive patterns.
  * For trait questions ("Is X considered Z?"): weigh ALL evidence including symbolic/indirect references. If there is SOME but not strong evidence, answer with a qualified degree ("somewhat") rather than flat "no."

# Instructions

## Misc

1. Make reasonable deductions based on your memories. Memory shows store with a lot of working people -> store employs a lot of people
2. If a memory describes something recognizable (e.g., "romantic drama about memory and relationships"), you may name it (e.g., "Eternal Sunshine of the Spotless Mind").
3. Use domain knowledge to connect facts: a game exclusive to one platform implies ownership of that platform. An unnamed company deal can be linked to a previously expressed brand preference.

{memories}

Question: {question}

Work through Steps 1-7, then give your final answer after "ANSWER:".
`;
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

async function pool(items, size, worker) {
  let next = 0;
  const out = new Array(items.length);
  const runners = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      out[i] = await worker(items[i], i);
    }
  });
  await Promise.all(runners);
  return out;
}

async function ingest(conv) {
  const sessionNums = Object.keys(conv)
    .map((k) => /^session_(\d+)$/u.exec(k))
    .filter(Boolean)
    .map((m) => Number(m[1]))
    .sort((a, b) => a - b);
  const jobs = [];
  for (const s of sessionNums) {
    const date = conv[`session_${s}_date_time`] ?? '';
    const turns = conv[`session_${s}`] ?? [];
    const groups = [];
    if (CHUNK_TURNS > 0 && turns.length > CHUNK_TURNS) {
      for (let i = 0; i < turns.length; i += CHUNK_TURNS) {
        groups.push(turns.slice(i, i + CHUNK_TURNS));
      }
    } else {
      groups.push(turns);
    }
    for (const g of groups) {
      const lines = g.map((t) => `${t.speaker}: ${t.text}`).join('\n');
      const iso = parseLocomoDate(date);
      const day = iso ? iso.slice(0, 10) : '';
      const content = day ? `【当前日期 ${day}】\nDate: ${date}\n${lines}` : `Date: ${date}\n${lines}`;
      jobs.push({ s, content, occurredAt: iso });
    }
  }
  const auditIds = await pool(jobs, INGEST_CONCURRENCY, async (job) => {
    const res = await beidou('/api/memory/retain', {
      method: 'POST',
      body: {
        bankId: currentBankId,
        content: job.content,
        source: 'locomo',
        ...(SEND_OCCURRED_AT && job.occurredAt ? { occurredAt: job.occurredAt } : {}),
      },
    });
    const auditId = res.auditId ?? res.id;
    if (!auditId) throw new Error(`retain no auditId: ${JSON.stringify(res).slice(0, 200)}`);
    return auditId;
  });
  const pending = new Set(auditIds);
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  while (pending.size > 0 && Date.now() < deadline) {
    const byId = new Map();
    let pageNo = 1;
    for (;;) {
      const page = await beidou(`/api/memory/audit?bankId=${currentBankId}&page=${pageNo}&pageSize=100`);
      const items = page.items ?? [];
      for (const it of items) byId.set(it.id, it);
      if (items.length < 100 || pageNo >= 10) break;
      pageNo += 1;
    }
    for (const id of [...pending]) {
      const it = byId.get(id);
      if (it && !['processing', 'extracting'].includes(it.status)) pending.delete(id);
    }
    if (pending.size > 0) await sleep(3000);
  }
  return { sessions: sessionNums.length, auditIds, timedOut: pending.size };
}

let currentBankId = '';

async function recall(question) {
  const t0 = Date.now();
  const res = await beidou('/api/memory/recall', {
    method: 'POST',
    body: { bankId: currentBankId, query: question, tokenBudget: TOKEN_BUDGET, ...(RERANK ? { rerank: true } : {}), ...(NO_DEDUP ? { dedup: false } : {}) },
  });
  const ms = Date.now() - t0;
  const items = (res.items ?? [])
    .slice(0, TOPK)
    .map((it) => {
      const date = typeof it.occurredAt === 'string' && it.occurredAt.length >= 10 ? it.occurredAt.slice(0, 10) : '';
      const content = it.content ?? '';
      if (!content) return null;
      return { content, date };
    })
    .filter(Boolean);
  return { memories: items, recallMs: ms };
}

function humanDate(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: '2-digit', year: 'numeric', timeZone: 'UTC' });
}

function formatMemories(memories) {
  if (PROMPT_STYLE === 'mem0full') {
    // 与 mem0 一致：按时间从旧到新排序，每条带人类可读日期，不显示排名
    const sorted = [...memories].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const lines = ['The following memories are presented in chronological order (oldest to newest).', ''];
    for (const m of sorted) {
      if (m.date) lines.push(`(${humanDate(m.date)}) ${m.content}`);
      else lines.push(`(unknown date) ${m.content}`);
    }
    return lines.join('\n');
  }
  return memories.map((m) => (m.date ? `[${m.date}] ${m.content}` : m.content)).join('\n');
}

async function answerWithLLM(question, memories, sessionDates = []) {
  const refDate = sessionDates.length > 0 ? sessionDates[sessionDates.length - 1] : '';
  // v20: 对话基准日期 = 最后一个 session 的日期（问 how long ago / this year 等相对问题的基准）
  const refIsoList = sessionDates.map((d) => parseLocomoDate(d)).filter(Boolean).sort();
  const refDay = refIsoList.length > 0 ? refIsoList[refIsoList.length - 1].slice(0, 10) : '';
  let systemPrompt = '';
  let userMsg = '';
  if (PROMPT_STYLE === 'mem0full') {
    const memText = formatMemories(memories);
    userMsg = MEM0_ANSWER_PROMPT.replace('{memories}', memText)
      .replace('{question}', question)
      .replace('{reference_date}', refDate || '2023');
  } else {
    const baseSys = [
      'You are a memory assistant answering questions using retrieved memories from conversations between two speakers.',
      '',
      'Each memory line starts with a date in square brackets, e.g. "[2023-07-05] Melanie took the kids to the museum yesterday." That date is the day the event described in that line happened. Use it as the time anchor, NEVER today\'s date.',
      '',
      'Temporal rules (very important):',
      '- Every memory line starts with a bracketed date, e.g. "[2023-07-02] Melanie signed up for a pottery class yesterday." That bracketed date IS the date of the event. When a question asks when something happened, output exactly that bracketed date written out in words (e.g. "2 July 2023"). NEVER add or subtract days from it, even if the text says yesterday / two days ago / last week.',
      `- This conversation's reference date (its last session) is ${refDay || '2023'}. Questions using "how long ago", "how many years ago", "this year", "recently" are relative to this reference date: compute the duration between the event date and ${refDay || '2023'} and answer as "N years ago" / "N months ago".`,
      '- When a question asks "when / what date / which month", answer with the absolute date (as the bracketed date says). When it asks "how long ago / how long", answer with the relative duration.',
      '- Always convert relative references to absolute dates (D Month YYYY or Month YYYY). Do not output 2025 or 2026.',
      '',
      'Answer rules:',
      '- Read all memories; relevant details may be scattered across several memories. Combine facts across memories. For lists/counts enumerate every distinct item found before answering.',
      '- Prefer the most specific detail (proper name, title, number) over a generic description.',
      '- Give a direct, concise answer (under 6 words when possible).',
      '- If the question asks about a hypothetical or opinion ("Would X ...?", "Would X likely ...?"), answer "Likely yes" or "Likely no" with a short reason drawn from the memories (preferred over Unknown).',
      '- If the memories do not contain the answer at all, reply exactly "Unknown". Do not refuse when there is relevant evidence.',
    ].join('\n');
    systemPrompt = baseSys;
    userMsg = `Memories:\n${formatMemories(memories)}\n\nQuestion: ${question}\nAnswer:`;
  }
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
      max_tokens: PROMPT_STYLE === 'mem0full' ? 600 : 80,
      messages: systemPrompt
        ? [{ role: 'system', content: systemPrompt }, { role: 'user', content: userMsg }]
        : [{ role: 'user', content: userMsg }],
    }),
  });
  const ms = Date.now() - t0;
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = await res.json();
  let text = (json.choices?.[0]?.message?.content ?? '').trim();
  if (PROMPT_STYLE === 'mem0full') {
    if (text.includes('ANSWER:')) text = text.slice(text.lastIndexOf('ANSWER:') + 7).trim();
    if (text.length > 300) text = text.slice(-300);
  }
  const usage = json.usage ?? {};
  return { text, ms, promptTokens: usage.prompt_tokens ?? 0, completionTokens: usage.completion_tokens ?? 0 };
}

async function judgeWithLLM(question, gold, pred) {
  const judgePrompt =
    "Your task is to label an answer to a question as 'CORRECT' or 'WRONG'. You will be given the following data: " +
    "(1) a question (posed by one user to another user), (2) a 'gold' (ground truth) answer, (3) a generated answer " +
    "which you will score as CORRECT/WRONG.\n\n" +
    'The point of the question is to ask about something one user should know about the other user based on their prior conversations. ' +
    'The gold answer will usually be a concise and short answer that includes the referenced topic, for example:\n' +
    'Question: Do you remember what I got the last time I went to Hawaii?\n' +
    'Gold answer: A shell necklace\n' +
    'Generated answer: A pretty shell necklace\n' +
    'This would be labeled as CORRECT (the generated answer is a paraphrase that includes the referenced topic).\n\n' +
    'The gold answer can take the form of single words, phrases, sentences, or even questions.\n' +
    'Judge whether the generated answer is correct based on the gold answer (paraphrase, or gold answer plus extra correct details counts as CORRECT; wrong date/number/entity counts as WRONG). ' +
    'Reply with exactly one word: CORRECT or WRONG.';
  const userMsg =
    'Question: ' + question + '\n' +
    'Gold answer: ' + gold + '\n' +
    'Generated answer: ' + pred + '\n' +
    'Label:';
  const res = await fetch(`${LLM_BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(LLM_KEY ? { Authorization: `Bearer ${LLM_KEY}` } : {}),
    },
    body: JSON.stringify({
      model: JUDGE_MODEL,
      temperature: 0,
      max_tokens: 8,
      messages: [
        { role: 'system', content: judgePrompt },
        { role: 'user', content: userMsg },
      ],
    }),
  });
  if (!res.ok) throw new Error(`judge ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = await res.json();
  const text = (json.choices?.[0]?.message?.content ?? '').trim().toUpperCase();
  return { verdict: text, correct: text.startsWith('CORRECT') };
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

    const sessionDates = Object.keys(sample.conversation)
      .map((k) => /^session_(\d+)_date_time$/u.exec(k))
      .filter(Boolean)
      .map((m) => ({ n: Number(m[1]), d: sample.conversation[m[0]] }))
      .sort((a, b) => a.n - b.n)
      .map((x) => x.d);

    const qasAll = MAX_QA > 0 ? sample.qa.slice(0, MAX_QA) : sample.qa;
    const sampleSet =
      Q_INDICES !== null
        ? Q_INDICES
        : SUBSET !== null
          ? new Set(SUBSET[String(idx)] ?? [])
          : null;
    const qas = qasAll
      .map((qa, qi) => ({ qa, qi }))
      .filter(({ qi }) => sampleSet === null || sampleSet.has(qi));
    let doneCount = 0;
    const sampleResults = await pool(qas, CONCURRENCY, async (item) => {
      const { qa, qi } = item;
      try {
        const { memories, recallMs } = await recall(qa.question);
        const ans = await answerWithLLM(qa.question, memories, sessionDates);
        const f1 = tokenF1(ans.text, qa.answer);
        let judgeCorrect = null;
        let judgeVerdict = null;
        try {
          const j = await judgeWithLLM(qa.question, String(qa.answer), ans.text);
          judgeCorrect = j.correct;
          judgeVerdict = j.verdict;
        } catch (e) {
          judgeVerdict = `ERROR: ${e instanceof Error ? e.message : String(e)}`;
        }
        return {
          sample: idx,
          sampleId: sample.sample_id,
          qIndex: qi,
          category: qa.category,
          question: qa.question,
          gold: String(qa.answer),
          pred: ans.text,
          f1,
          judgeCorrect,
          judgeVerdict,
          recallMs,
          answerMs: ans.ms,
          promptTokens: ans.promptTokens,
          completionTokens: ans.completionTokens,
          memoriesUsed: memories.length,
        };
      } catch (err) {
        return {
          sample: idx,
          sampleId: sample.sample_id,
          qIndex: qi,
          category: qa.category,
          question: qa.question,
          gold: String(qa.answer),
          error: err instanceof Error ? err.message : String(err),
        };
      } finally {
        doneCount += 1;
        if (doneCount % 20 === 0 || doneCount === qas.length) {
          console.log(`[sample ${idx}] QA ${doneCount}/${qas.length}`);
        }
      }
    });
    results.push(...sampleResults);
  }

  const ok = results.filter((r) => !r.error);
  const agg = (rows) => {
    const judged = rows.filter((r) => typeof r.judgeCorrect === 'boolean');
    return {
    n: rows.length,
    f1: rows.length ? rows.reduce((s, r) => s + r.f1, 0) / rows.length : 0,
    judgeAccuracy: judged.length ? judged.filter((r) => r.judgeCorrect).length / judged.length : 0,
    judgeN: judged.length,
    recallMsAvg: rows.length ? rows.reduce((s, r) => s + r.recallMs, 0) / rows.length : 0,
    answerMsAvg: rows.length ? rows.reduce((s, r) => s + r.answerMs, 0) / rows.length : 0,
    promptTokensAvg: rows.length ? rows.reduce((s, r) => s + r.promptTokens, 0) / rows.length : 0,
    };
  };
  const byCat = {};
  for (const c of [1, 2, 3, 4, 5]) {
    const rows = ok.filter((r) => r.category === c);
    if (rows.length) byCat[CAT_NAMES[c]] = agg(rows);
  }
  const report = {
    dataset: 'locomo10 (snap-research/locomo)',
    samples: SAMPLES,
    answerModel: LLM_MODEL,
    judgeModel: JUDGE_MODEL,
    recall: { topk: TOPK, tokenBudget: TOKEN_BUDGET },
    total: results.length,
    errors: results.length - ok.length,
    overall: agg(ok),
    jScoreCats1to4: agg(ok.filter((r) => r.category >= 1 && r.category <= 4)).judgeAccuracy,
    byCategory: byCat,
    generatedAt: new Date().toISOString(),
    results,
  };
  mkdirSync(dirname(OUT_JSON), { recursive: true });
  writeFileSync(OUT_JSON, JSON.stringify(report, null, 2));
  console.log('OVERALL', JSON.stringify(report.overall));
  console.log('J-SCORE(cats1-4)', report.jScoreCats1to4);
  console.log('BYCAT', JSON.stringify(byCat));
  if (MD_OUT) {
    const lines = [
      '# LoCoMo 评测结果',
      '',
      `- 数据集：locomo10（snap-research/locomo），样本 ${SAMPLES.join(', ')}`,
      `- 回答模型：${LLM_MODEL}（temperature 0，max_tokens 80）；裁判模型：${JUDGE_MODEL}`,
      `- 召回：默认参数，top-${TOPK} 条拼入 prompt（tokenBudget ${TOKEN_BUDGET}）`,
      `- 指标：token-F1（SQuAD 归一化），按类别平均`,
      `- 题数：${ok.length}（错误 ${results.length - ok.length}）`,
      `- 生成时间：${report.generatedAt}`,
      '',
      '| 类别 | n | Judge Acc | F1 | recall ms | answer ms |',
      '|---|---:|---:|---:|---:|---:|',
      ...Object.entries(byCat).map(
        ([k, v]) => `| ${k} | ${v.n} | ${(v.judgeAccuracy * 100).toFixed(1)}% | ${v.f1.toFixed(3)} | ${v.recallMsAvg.toFixed(0)} | ${v.answerMsAvg.toFixed(0)} |`,
      ),
      `| **overall** | ${report.overall.n} | **${(report.overall.judgeAccuracy * 100).toFixed(1)}%** | ${report.overall.f1.toFixed(3)} | ${report.overall.recallMsAvg.toFixed(0)} | ${report.overall.answerMsAvg.toFixed(0)} |`,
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
