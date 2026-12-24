/**
 * 两次召回评测的配对逐题对比（描述性统计，刻意不做显著性检验）。
 *
 * 用法：
 *   node scripts/eval-recall.mjs --out tmp/eval/run-a.json
 *   node scripts/eval-recall.mjs --out tmp/eval/run-b.json
 *   node scripts/eval/lib/paired-compare.mjs tmp/eval/run-a.json tmp/eval/run-b.json
 * 也可 import { compareRuns } from './paired-compare.mjs'（纯函数，无 IO）。
 *
 * 口径（刻意保持简单，本项目吃过亏的部分都在这里）：
 * - 只比较两侧都存在的题（按 items[].id 配对）；缺失题丢弃并计数，**不补 0**
 *   ——补 0 会把「跑失败/没跑」变成「指标掉到 0」，制造假回退。
 * - 逐题差值绝对值 < 1e-9 记 tie（浮点噪声不算 win/loss）。
 * - 不实现 bootstrap 重采样 / sign-flip 检验 / Holm 校正：
 *   单次 A/B 只有一组比较（m=1），Holm 恒等于不校正；17 题下限样本的重采样 CI
 *   宽到没有判定力。当前样本量下只做描述性统计并显式声明功效不足。
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const METRIC_KEYS = ['recall5', 'recall10', 'mrr', 'ndcg'];
const SWITCH_KEYS = ['rerank', 'dedup', 'graph'];
/** 低于该配对数不足以判定小幅差异（黄金集只有 17 正例，扩集后才可能达标）。 */
export const MIN_MATCHED_FOR_POWER = 30;
const TIE_EPSILON = 1e-9;

const round6 = (value) => Math.round(value * 1e6) / 1e6;

function powerNoteOf(matched) {
  if (matched >= MIN_MATCHED_FOR_POWER) return '';
  return (
    `样本量 ${matched} 题，不足以判定小幅差异；` +
    '点估计变化不代表真实提升或回退，需扩大黄金集。'
  );
}

/**
 * 配对比较两次运行的逐题结果。
 * @param {{ items?: Array<Record<string, unknown>> }} baseline 基线运行
 * @param {{ items?: Array<Record<string, unknown>> }} candidate 候选运行
 * @returns {{
 *   matched: number,
 *   dropped: number,
 *   metrics: Record<string, { delta: number, wins: number, losses: number, ties: number }>,
 *   minMatched: number,
 *   powerNote: string,
 * }}
 */
export function compareRuns(baseline, candidate) {
  const baselineItems = Array.isArray(baseline?.items) ? baseline.items : [];
  const candidateItems = Array.isArray(candidate?.items) ? candidate.items : [];
  const candidateById = new Map(candidateItems.map((item) => [item.id, item]));
  const baselineIds = new Set(baselineItems.map((item) => item.id));

  const pairs = [];
  let dropped = 0;
  for (const baseItem of baselineItems) {
    const candItem = candidateById.get(baseItem.id);
    if (!candItem) {
      dropped += 1;
      continue;
    }
    pairs.push({ baseItem, candItem });
  }
  // 只在候选侧出现的题同样丢弃计数，不参与任何指标
  for (const candItem of candidateItems) {
    if (!baselineIds.has(candItem.id)) dropped += 1;
  }

  const metrics = {};
  for (const key of METRIC_KEYS) {
    let wins = 0;
    let losses = 0;
    let ties = 0;
    let diffSum = 0;
    for (const { baseItem, candItem } of pairs) {
      const diff = (Number(candItem[key]) || 0) - (Number(baseItem[key]) || 0);
      diffSum += diff;
      if (Math.abs(diff) < TIE_EPSILON) ties += 1;
      else if (diff > 0) wins += 1;
      else losses += 1;
    }
    metrics[key] = {
      delta: pairs.length === 0 ? 0 : round6(diffSum / pairs.length),
      wins,
      losses,
      ties,
    };
  }

  const matched = pairs.length;
  return {
    matched,
    dropped,
    metrics,
    minMatched: MIN_MATCHED_FOR_POWER,
    powerNote: powerNoteOf(matched),
  };
}

/* ------------------------------- CLI 部分 ------------------------------- */

function readRun(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function meanOf(items, key) {
  if (items.length === 0) return 0;
  let sum = 0;
  for (const item of items) {
    const value = Number(item[key]);
    if (Number.isFinite(value)) sum += value;
  }
  return sum / items.length;
}

function switchesOf(run) {
  const switches = run?.switches ?? {};
  return SWITCH_KEYS.map((key) => {
    const value = switches[key];
    return `${key}=${value === undefined ? '未记录' : String(Boolean(value))}`;
  }).join(' ');
}

function switchMismatches(a, b) {
  const swA = a?.switches ?? {};
  const swB = b?.switches ?? {};
  return SWITCH_KEYS.filter((key) => swA[key] !== undefined
    && swB[key] !== undefined
    && Boolean(swA[key]) !== Boolean(swB[key]));
}

const pct = (value) => `${(value * 100).toFixed(1)}%`;
const fmtMean = (key, value) => (key.startsWith('recall')
  ? pct(value)
  : value.toFixed(3));
const fmtDelta = (key, value) => {
  const base = `${value > 0 ? '+' : ''}${value.toFixed(4)}`;
  return key.startsWith('recall') ? `${base} (${(value * 100).toFixed(1)}pp)` : base;
};

function runCli(argv) {
  const [baselinePath, candidatePath] = argv;
  if (!baselinePath || !candidatePath) {
    console.error(
      '用法：node scripts/eval/lib/paired-compare.mjs <baseline.json> <candidate.json>',
    );
    process.exit(1);
  }

  const baseline = readRun(baselinePath);
  const candidate = readRun(candidatePath);
  const result = compareRuns(baseline, candidate);

  const baselineItems = Array.isArray(baseline.items) ? baseline.items : [];
  const candidateItems = Array.isArray(candidate.items) ? candidate.items : [];
  const candidateById = new Map(candidateItems.map((item) => [item.id, item]));
  const baselineById = new Map(baselineItems.map((item) => [item.id, item]));
  const matchedBaseline = baselineItems.filter((item) => candidateById.has(item.id));
  const matchedCandidate = candidateItems.filter((item) => baselineById.has(item.id));

  const mismatched = switchMismatches(baseline, candidate);
  const out = [];
  out.push('=== 召回评测配对对比（描述性统计，非显著性检验）===');
  if (mismatched.length > 0) {
    out.push('');
    out.push(
      `!! 口径警告：两侧开关不一致（${mismatched.join(', ')}），` +
        '数值不可直接比较，请先统一开关后重跑！',
    );
  }
  out.push('');
  out.push(
    `基线：${baselinePath}  ${baseline.generatedAt ?? '未记录生成时间'}  ` +
      `库 ${baseline.bankId ?? '未记录'}  口径 ${switchesOf(baseline)}`,
  );
  out.push(
    `候选：${candidatePath}  ${candidate.generatedAt ?? '未记录生成时间'}  ` +
      `库 ${candidate.bankId ?? '未记录'}  口径 ${switchesOf(candidate)}`,
  );
  if (baseline.bankId && candidate.bankId && baseline.bankId !== candidate.bankId) {
    out.push(`!! 注意：两次运行不是同一个库（${baseline.bankId} vs ${candidate.bankId}）。`);
  }
  out.push('');
  out.push(`配对 ${result.matched} 题，丢弃 ${result.dropped} 题（缺失题不补 0）。`);
  out.push('');
  out.push('| 指标 | 基线均值 | 候选均值 | Δ(候选-基线) | wins | losses | ties |');
  out.push('|---|---|---|---|---|---|---|');
  for (const key of METRIC_KEYS) {
    const metric = result.metrics[key];
    out.push(
      `| ${key} | ${fmtMean(key, meanOf(matchedBaseline, key))} | ` +
        `${fmtMean(key, meanOf(matchedCandidate, key))} | ` +
        `${fmtDelta(key, metric.delta)} | ${metric.wins} | ${metric.losses} | ${metric.ties} |`,
    );
  }
  out.push('');
  if (result.powerNote) {
    out.push(`⚠ 功效声明：${result.powerNote}`);
  } else {
    out.push(
      `功效：配对 ${result.matched} 题（≥ ${result.minMatched}），` +
        '本次仍未做显著性检验，差异仅作描述性参考。',
    );
  }
  out.push('');
  out.push('逐题 win/loss/ties 看的是同一道题两次的数值高低，不代表单题真实优劣。');
  console.log(out.join('\n'));
}

const invokedDirectly = process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  try {
    runCli(process.argv.slice(2));
  } catch (err) {
    console.error('对比失败：', err);
    process.exit(1);
  }
}
