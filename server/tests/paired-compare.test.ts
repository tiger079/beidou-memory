/**
 * 两次召回评测配对对比单测（纯函数，无 DB / 无网络）：
 * 被测对象是 scripts/eval/lib/paired-compare.mjs（ESM），按 run-v123-tests 的
 * 用绝对路径动态 import 加载：编译产物在 tmp/v123-tests 下（静态相对路径会指错位置），
 * 绝对路径的 import 在 ESM / CJS 两种产物里都能解析到真实脚本文件。
 *
 * 覆盖：全同值 / 候选全面更高 / 缺题丢弃不补 0 / powerNote 阈值边界 / 浮点噪声记 tie。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';

interface MetricCompare {
  delta: number;
  wins: number;
  losses: number;
  ties: number;
}

interface CompareResult {
  matched: number;
  dropped: number;
  metrics: Record<string, MetricCompare>;
  minMatched: number;
  powerNote: string;
}

interface RunItem {
  id: string;
  question: string;
  recall5: number;
  recall10: number;
  mrr: number;
  ndcg: number;
  firstRank: number | null;
}

interface RunFile {
  items: RunItem[];
}

interface CompareModule {
  compareRuns: (baseline: RunFile, candidate: RunFile) => CompareResult;
  MIN_MATCHED_FOR_POWER: number;
}

const METRIC_KEYS: string[] = ['recall5', 'recall10', 'mrr', 'ndcg'];
const MODULE_PATH: string = resolve(
  process.cwd(),
  'scripts/eval/lib/paired-compare.mjs',
);
let modulePromise: Promise<CompareModule> | null = null;

function loadModule(): Promise<CompareModule> {
  if (modulePromise === null) {
    modulePromise = (async (): Promise<CompareModule> => {
      const loaded: CompareModule = await import(MODULE_PATH);
      return loaded;
    })();
  }
  return modulePromise;
}

function itemOf(id: string, value: number): RunItem {
  return {
    id,
    question: `查询 ${id}`,
    recall5: value,
    recall10: value,
    mrr: value,
    ndcg: value,
    firstRank: value > 0 ? 1 : null,
  };
}

function runOf(values: number[]): RunFile {
  return {
    items: values.map((value: number, index: number) =>
      itemOf(`q${index + 1}`, value),
    ),
  };
}

test('全同值 → 各指标 ties == matched、delta == 0、无 win/loss', async () => {
  const { compareRuns } = await loadModule();
  const values: number[] = [1, 0.67, 0.5, 0];
  const result: CompareResult = compareRuns(runOf(values), runOf(values));
  assert.equal(result.matched, values.length);
  assert.equal(result.dropped, 0);
  for (const key of METRIC_KEYS) {
    const metric: MetricCompare = result.metrics[key];
    assert.equal(metric.ties, result.matched);
    assert.equal(metric.wins, 0);
    assert.equal(metric.losses, 0);
    assert.equal(metric.delta, 0);
  }
});

test('候选全面更高 → wins == matched、losses == 0', async () => {
  const { compareRuns } = await loadModule();
  const baseline: RunFile = runOf([0.1, 0.2, 0.3, 0.4, 0.5]);
  const candidate: RunFile = runOf([0.6, 0.7, 0.8, 0.9, 1]);
  const result: CompareResult = compareRuns(baseline, candidate);
  assert.equal(result.matched, 5);
  for (const key of METRIC_KEYS) {
    const metric: MetricCompare = result.metrics[key];
    assert.equal(metric.wins, result.matched);
    assert.equal(metric.losses, 0);
    assert.equal(metric.ties, 0);
    assert.ok(metric.delta > 0);
  }
});

test('一侧缺题 → 丢弃不补 0、matched 不含该题、dropped 计数正确', async () => {
  const { compareRuns } = await loadModule();
  const baseline: RunFile = runOf([1, 1, 1]);
  const candidate: RunFile = {
    items: [itemOf('q1', 1), itemOf('q3', 1)],
  };
  const result: CompareResult = compareRuns(baseline, candidate);
  assert.equal(result.matched, 2);
  assert.equal(result.dropped, 1);
  // 缺题不补 0：否则 delta 会被拉成负值
  for (const key of METRIC_KEYS) {
    assert.equal(result.metrics[key].delta, 0);
    assert.equal(result.metrics[key].ties, 2);
  }

  // 相邻题号错位不算命中（必须按 id 配对，不能按顺序）
  const shifted: RunFile = {
    items: [itemOf('q2', 1), itemOf('q3', 1)],
  };
  const shiftedResult: CompareResult = compareRuns(runOf([1, 1, 1]), shifted);
  assert.equal(shiftedResult.matched, 2);
  assert.equal(shiftedResult.dropped, 1);
});

test('powerNote：配对数 < 30 非空，≥ 30 为空字符串', async () => {
  const { compareRuns, MIN_MATCHED_FOR_POWER } = await loadModule();
  const belowMatch: CompareResult = compareRuns(
    runOf(Array.from({ length: 29 }, () => 0.5)),
    runOf(Array.from({ length: 29 }, () => 0.5)),
  );
  assert.equal(belowMatch.matched, 29);
  assert.equal(belowMatch.minMatched, MIN_MATCHED_FOR_POWER);
  assert.equal(typeof belowMatch.powerNote, 'string');
  assert.ok(belowMatch.powerNote.length > 0);
  assert.ok(belowMatch.powerNote.includes('29'));

  const atMatch: CompareResult = compareRuns(
    runOf(Array.from({ length: 30 }, () => 0.5)),
    runOf(Array.from({ length: 30 }, () => 0.5)),
  );
  assert.equal(atMatch.matched, 30);
  assert.equal(atMatch.powerNote, '');
});

test('差值极小（1e-12 级）→ 判为 tie 而非 win/loss', async () => {
  const { compareRuns } = await loadModule();
  const values: number[] = [0.5, 0.25, 0.75];
  const baseline: RunFile = runOf(values);
  const candidate: RunFile = runOf(
    values.map((value: number) => value + 1e-12),
  );
  const result: CompareResult = compareRuns(baseline, candidate);
  assert.equal(result.matched, values.length);
  for (const key of METRIC_KEYS) {
    const metric: MetricCompare = result.metrics[key];
    assert.equal(metric.ties, result.matched);
    assert.equal(metric.wins, 0);
    assert.equal(metric.losses, 0);
  }
});
