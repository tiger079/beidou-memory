/**
 * v1.46.0 图通道三信号计分单测（纯函数，无 DB）：
 * ① temporal 边保持 0.5×边权单信号；② semantic/causal 取信号叠加，
 * causal ×2 放大；③ 共享实体 tanh 信号与 lower 归一去重；
 * ④ 全零信号 entity 边回退 1.0 保持既有行为。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  edgeScore,
  sharedEntityCount,
  type GraphSignalConfig,
} from '../modules/memory/recall/graph-signals';

/** 官方三信号配置（v1.46.0 试点口径） */
const OFFICIAL: GraphSignalConfig = {
  entitySignal: 1,
  causalBoost: 2,
  semanticSignal: 1,
  rrfWeight: 1,
};
/** 缺省单信号配置（现行生产口径） */
const DEFAULT: GraphSignalConfig = {
  entitySignal: 0,
  causalBoost: 0,
  semanticSignal: 0,
  rrfWeight: 1,
};

const edge = (
  linkFamily: string,
  weight: number,
): { srcMemoryId: string; dstMemoryId: string; linkFamily: string; weight: number } => ({
  srcMemoryId: 'seed',
  dstMemoryId: 'neighbor',
  linkFamily,
  weight,
});

test('temporal 边保持 0.5×边权单信号，不受共享实体与配置影响', () => {
  assert.equal(edgeScore(edge('temporal', 0.8), 1.0, 3, OFFICIAL), 0.4);
  assert.equal(edgeScore(edge('temporal', 0.8), 1.0, 3, DEFAULT), 0.4);
});

test('缺省配置下各族回退现行单信号口径', () => {
  assert.equal(edgeScore(edge('entity', 1.0), 0.7, 5, DEFAULT), 0.7);
  assert.equal(edgeScore(edge('causal', 1.0), 0.7, 5, DEFAULT), 0.7);
  // semantic 信号关闭时回退 1.0（现行生产口径即如此）
  assert.equal(edgeScore(edge('semantic', 0.9), 0.7, 0, DEFAULT), 0.7);
});

test('semantic 边 = tanh(共享实体×0.5) + 边权（官方配置）', () => {
  const score = edgeScore(edge('semantic', 0.9), 1.0, 2, OFFICIAL);
  assert.ok(Math.abs(score - (Math.tanh(1) + 0.9)) < 1e-9);
});

test('causal 边信号 ×2 放大，同权重下高于 entity 边（官方配置）', () => {
  const causal = edgeScore(edge('causal', 1.0), 1.0, 1, OFFICIAL);
  const entity = edgeScore(edge('entity', 1.0), 1.0, 1, OFFICIAL);
  assert.ok(causal > entity);
  assert.ok(Math.abs(causal - (Math.tanh(0.5) + 2.0)) < 1e-9);
});

test('entity 边零共享实体回退 1.0（保持既有行为）', () => {
  assert.equal(edgeScore(edge('entity', 1.0), 0.5, 0, OFFICIAL), 0.5);
});

test('共享实体计数 lower 归一并去重', () => {
  assert.equal(
    sharedEntityCount(['F1020', 'f1020', 'Reth3'], ['f1020', 'RETH3']),
    2,
  );
  assert.equal(sharedEntityCount([], ['a']), 0);
  assert.equal(sharedEntityCount(['a'], []), 0);
});

test('种子分线性缩放邻居得分', () => {
  const full = edgeScore(edge('semantic', 0.9), 1.0, 2, OFFICIAL);
  const half = edgeScore(edge('semantic', 0.9), 0.5, 2, OFFICIAL);
  assert.ok(Math.abs(half - full / 2) < 1e-9);
});

test('信号系数可独立调节：仅开实体信号时 causal 无放大', () => {
  const cfg: GraphSignalConfig = {
    entitySignal: 1,
    causalBoost: 0,
    semanticSignal: 0,
    rrfWeight: 0.3,
  };
  const causal = edgeScore(edge('causal', 1.0), 1.0, 2, cfg);
  assert.ok(Math.abs(causal - Math.tanh(1)) < 1e-9);
});
