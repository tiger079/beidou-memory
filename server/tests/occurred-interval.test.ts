/**
 * v1.47.0 时间区间语义单测：pickOccurredEnd 守卫 + temporal 通道区间重叠 SQL 语义。
 * 运行：node scripts/run-v123-tests.mjs occurred-interval.test.js
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  pickOccurredEnd,
  pickOccurredAt,
} from '../modules/memory/retain/acceptance';

test('pickOccurredEnd：合法且严格晚于起点才保留', () => {
  const start = new Date('2026-03-01T00:00:00Z');
  const end = pickOccurredEnd('2026-03-31', start);
  assert.ok(end !== null);
  assert.equal(end.toISOString().slice(0, 10), '2026-03-31');
});

test('pickOccurredEnd：空串 / 起点为空 / 早于或等于起点 / 占位年份均返回 null', () => {
  const start = new Date('2026-03-01T00:00:00Z');
  assert.equal(pickOccurredEnd('', start), null);
  assert.equal(pickOccurredEnd('2026-03-31', null), null);
  assert.equal(pickOccurredEnd('2026-02-15', start), null);
  assert.equal(pickOccurredEnd('2026-03-01', start), null);
  assert.equal(pickOccurredEnd('1970-01-01', start), null);
  assert.equal(pickOccurredEnd('2101-01-01', start), null);
  assert.equal(pickOccurredEnd('not-a-date', start), null);
});

test('pickOccurredAt 行为不回归：提取时间优先、请求兜底', () => {
  const fallback = new Date('2026-01-01T00:00:00Z');
  assert.equal(
    pickOccurredAt('2026-05-05', fallback).toISOString().slice(0, 10),
    '2026-05-05',
  );
  assert.equal(pickOccurredAt('', fallback), fallback);
  assert.equal(pickOccurredAt('1970-01-01', fallback), fallback);
});

/** 与 channel-temporal where 分支同式的谓词（单点臂 OR 区间臂），验证边界语义 */
function matches(
  startIso: string,
  endIso: string | null,
  fromIso: string,
  toIso: string,
): boolean {
  const s = new Date(startIso).getTime();
  const e = endIso === null ? null : new Date(endIso).getTime();
  const from = new Date(fromIso).getTime();
  const to = new Date(toIso).getTime();
  const pointArm = s >= from && s < to;
  const rangeArm = e !== null && s < to && e >= from;
  return pointArm || rangeArm;
}

test('区间事件起点在查询窗之前但跨入窗口 → 命中（旧单点语义漏检的场景）', () => {
  assert.equal(
    matches('2026-02-20', '2026-03-10', '2026-03-01', '2026-04-01'),
    true,
  );
});

test('区间完全覆盖查询窗 → 命中', () => {
  assert.equal(
    matches('2026-01-01', '2026-12-31', '2026-03-01', '2026-04-01'),
    true,
  );
});

test('区间终点恰在窗首（闭边界）→ 命中；终点在窗首之前 → 不命中', () => {
  assert.equal(
    matches('2026-02-01', '2026-03-01', '2026-03-01', '2026-04-01'),
    true,
  );
  assert.equal(
    matches('2026-02-01', '2026-02-28', '2026-03-01', '2026-04-01'),
    false,
  );
});

test('单点事件行为不变：窗内命中、窗外不命中、起点恰在窗末不命中', () => {
  assert.equal(matches('2026-03-15', null, '2026-03-01', '2026-04-01'), true);
  assert.equal(matches('2026-02-15', null, '2026-03-01', '2026-04-01'), false);
  assert.equal(matches('2026-04-01', null, '2026-03-01', '2026-04-01'), false);
});

test('区间起点在窗内但终点越过窗末 → 仍命中（单点臂兜底）', () => {
  assert.equal(
    matches('2026-03-20', '2026-05-01', '2026-03-01', '2026-04-01'),
    true,
  );
});
