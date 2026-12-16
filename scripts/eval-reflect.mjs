/**
 * reflect 推理质量评测运行器。
 * 用法: node scripts/eval-reflect.mjs [--out tmp/eval/reflect-xxx.md] [--ids r01,r02]
 *
 * 说明：
 * - 运行配置固定 writeBack/notify/applyRevisions=false（只读推理，零写入副作用）。
 * - reflect 依赖 LLM 深度推理，单次 10-60 秒；8 题全跑约 3-8 分钟，总预算 10 分钟。
 * - 判分由人工完成：脚本输出每题的 answer + citations，人工按四维度（各 0-2 分）打分。
 *   基线判分结果记录在 tmp/eval/recall-baseline.md 的「reflect 基线判分」节或独立报告。
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const VERIFY = {
  port: process.env.CLIENT_DEV_PORT ?? '8001',
  basePath: (process.env.CLIENT_BASE_PATH ?? '/app/app_17gbrhp6yta').replace(/\/+$/u, ''),
  csrfToken: 'eval-reflect',
  webuser: {
    user_id: '1868303418396868',
    tenant_id: 63849986,
    app_id: 'app_17gbrhp6yta',
    env: 'preview',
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

function parseArgs(argv) {
  const args = { out: null, ids: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out') args.out = argv[i + 1];
    if (argv[i] === '--ids') args.ids = argv[i + 1].split(',').map((s) => s.trim());
  }
  return args;
}

async function runReflect(bankId, query) {
  const res = await fetch(`${BASE}/api/memory/reflect`, {
    method: 'POST',
    headers: HEADERS,
    signal: AbortSignal.timeout(120_000),
    body: JSON.stringify({ bankId, query, writeBack: false, notify: false, applyRevisions: false }),
  });
  const raw = await res.text();
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new Error(
      `HTTP ${res.status} 响应体非 JSON（前 200 字符）: ${raw.slice(0, 200) || '(空)'}`,
    );
  }
  if (!res.ok) {
    const message = body?.error?.message ?? `HTTP ${res.status}`;
    throw new Error(message);
  }
  return body;
}

const cases = JSON.parse(readFileSync('scripts/eval/reflect-cases.json', 'utf8'));
const args = parseArgs(process.argv.slice(2));
const bankId = cases.meta.bankId;
const questions = args.ids
  ? cases.questions.filter((q) => args.ids.includes(q.id))
  : cases.questions;

const lines = [];
lines.push(`# reflect 判分集运行记录`);
lines.push('');
lines.push(`- 运行时间: ${new Date().toISOString()}`);
lines.push(`- 库: ${cases.meta.bankName} (${bankId})`);
lines.push(`- 判分维度: groundedness / coverage / absence / hedging（各 0-2 分）`);
lines.push('');

for (const q of questions) {
  console.log(`[${q.id}] ${q.query}`);
  try {
    const body = await runReflect(bankId, q.query);
    lines.push(`## ${q.id} ${q.query}`);
    lines.push('');
    lines.push(`期望要点: ${q.expectedPoints.join('；')}`);
    lines.push('');
    lines.push('### answer');
    lines.push('');
    lines.push(body.answer ?? '(空)');
    lines.push('');
    lines.push(
      `citations: ${(body.citations ?? []).length} 条 | confidence: ${body.confidence ?? '-'}`,
    );
    const cits = (body.citations ?? [])
      .slice(0, 6)
      .map((c) => `- [${c.network}] ${String(c.content ?? '').slice(0, 60)}`);
    if (cits.length > 0) lines.push(cits.join('\n'));
    lines.push('');
    lines.push('### 人工判分');
    lines.push('');
    lines.push('| groundedness | coverage | absence | hedging | 备注 |');
    lines.push('|---|---|---|---|---|');
    lines.push('| /2 | /2 | /2 | /2 | |');
    lines.push('');
    console.log(`  answer ${String(body.answer ?? '').length} 字, citations ${(body.citations ?? []).length} 条`);
  } catch (e) {
    lines.push(`## ${q.id} ${q.query}`);
    lines.push('');
    lines.push(`运行失败: ${e.message}`);
    lines.push('');
    console.error(`  FAIL ${e.message}`);
  }
}

const outPath = args.out ?? `tmp/eval/reflect-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.md`;
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, lines.join('\n'), 'utf8');
console.log(`\n判分清单已落盘：${outPath}`);
