import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canClusterNewNames,
  canMergeIntoExisting,
  diffIsDecorative,
} from '@server/modules/memory/entity-similarity';

/**
 * v1.51.2 手动合并：终判收紧后的正反例。
 * 期望值均为对真实库名对的实测结果，不是推断值。
 * 反例（不得归并）：单侧厂商词 + 泛核心词、既有铁律形态。
 * 正例（仍可归并）：具体型号前缀增删、大小写/空格变体、IP 装饰。
 */

test('单侧厂商词 + 泛核心词不得归并', () => {
  assert.equal(diffIsDecorative('核心交换机', 'Cisco核心10.253.30.6'), false);
  assert.equal(
    diffIsDecorative('核心交换机', 'Cisco核心交换机10.253.30.6'),
    false,
  );
  assert.equal(diffIsDecorative('核心交换机', '核心交换机10.253.30.6'), false);
});

test('泛核心词形态不得归并（主墙/备墙/主备）', () => {
  assert.equal(diffIsDecorative('华为主墙', '华为防火墙主墙'), false);
  assert.equal(diffIsDecorative('华为主备', '华为主备防火墙'), false);
});

test('具体型号的前缀增删仍可归并', () => {
  assert.equal(diffIsDecorative('USG6565F', '华为USG6565F'), true);
  assert.equal(diffIsDecorative('采集器v1.13.1', '华为采集器v1.13.1'), true);
});

test('既有铁律形态不得归并', () => {
  assert.equal(diffIsDecorative('F1020', 'F1030'), false);
  assert.equal(diffIsDecorative('OBS', 'OBS-29'), false);
  assert.equal(diffIsDecorative('Ubuntu', 'Ubuntu 24.04'), false);
  assert.equal(diffIsDecorative('UPS表', 'UPS设备'), false);
});

test('大小写与标点变体仍视为同一实体', () => {
  assert.equal(diffIsDecorative('PostgreSQL', 'postgresql'), true);
  assert.equal(diffIsDecorative('React19', 'React 19'), true);
  assert.equal(diffIsDecorative('艾泰', '艾泰(192.168.1.1)'), true);
});

test('两个归并入口与终判同源', () => {
  assert.equal(canMergeIntoExisting('USG6565F', '华为USG6565F'), true);
  assert.equal(
    canClusterNewNames('核心交换机', 'Cisco核心10.253.30.6'),
    false,
  );
});
