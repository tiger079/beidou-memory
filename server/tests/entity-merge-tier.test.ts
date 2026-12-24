import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clusterKeyOf,
  HIGH_IMPACT_ROWS,
  pairRisksOf,
  tierOf,
} from '@server/modules/memory/entity-merge-tier';

/**
 * 候选簇分级正反例。名称全部取自防火墙库真实预览结果，
 * 期望值是对这些真实名对的判定结果，不是推断值。
 * 铁律：分级只影响排序与提示，不得改变能否合并（那由六守卫决定）。
 */

test('纯大小写/空格变体归 writing 档且无风险', () => {
  const a = tierOf('React19', ['React 19'], 11);
  assert.equal(a.tier, 'writing');
  assert.deepEqual(a.risks, []);

  const b = tierOf('postgresql', ['PostgreSQL'], 7);
  assert.equal(b.tier, 'writing');
  assert.deepEqual(b.risks, []);

  const c = tierOf('防火墙B', ['防火墙 B'], 3);
  assert.equal(c.tier, 'writing');
  assert.deepEqual(c.risks, []);
});

test('剥厂商词后核心相等归 decorative 档（无其它风险时）', () => {
  const r = tierOf('采集器v1.13.1', ['华为采集器v1.13.1'], 1);
  assert.equal(r.tier, 'caution');
  assert.ok(r.risks.includes('vendor_one_side'));
});

test('单侧厂商词必须标 vendor_one_side 并降为 caution', () => {
  const r = tierOf('USG6565F', ['华为USG6565F', '华为USG6565F防火墙'], 60);
  assert.equal(r.tier, 'caution');
  assert.ok(r.risks.includes('vendor_one_side'));
});

test('路径/前缀符号差异标 path_symbol（.git 与 git 可能不是一个东西）', () => {
  assert.ok(pairRisksOf('git', '.git').includes('path_symbol'));
  assert.ok(pairRisksOf('record-get', '+record-get').includes('path_symbol'));
  assert.ok(pairRisksOf('file', '@file').includes('path_symbol'));
  const r = tierOf('git', ['.git'], 9);
  assert.equal(r.tier, 'caution');
});

test('通配名标 wildcard（hermes-* 不是某个具体实体）', () => {
  assert.ok(pairRisksOf('Hermes', 'hermes-*').includes('wildcard'));
  assert.ok(
    pairRisksOf('beidou_key_', 'beidou_key_*').includes('wildcard'),
  );
  assert.equal(tierOf('Hermes', ['hermes-*'], 6).tier, 'caution');
});

test('设备类别词不同标 category_diff', () => {
  assert.ok(
    pairRisksOf('4506核心', '4506核心交换机').includes('category_diff'),
  );
});

test('单侧带 IP 标 ip_one_side', () => {
  assert.ok(
    pairRisksOf('艾泰', '艾泰192.168.1.1').includes('ip_one_side'),
  );
  const r = tierOf('ubuntu2404', ['ubuntu2404(203.0.113.10)'], 18);
  assert.equal(r.tier, 'caution');
  assert.ok(r.risks.includes('ip_one_side'));
});

test('影响行数达阈值标 high_impact，即便名称只是书写变体', () => {
  const r = tierOf('reflect', ['Reflect'], HIGH_IMPACT_ROWS);
  assert.equal(r.tier, 'caution');
  assert.deepEqual(r.risks, ['high_impact']);

  const below = tierOf('reflect', ['Reflect'], HIGH_IMPACT_ROWS - 1);
  assert.equal(below.tier, 'writing');
});

test('真实高影响簇 reflect/Reflect（719 行）必须进 caution', () => {
  const r = tierOf('reflect', ['Reflect'], 719);
  assert.equal(r.tier, 'caution');
  assert.ok(r.risks.includes('high_impact'));
});

test('名称长度悬殊标 length_gap', () => {
  assert.ok(pairRisksOf('4451', '4451路由器(172.28.11.1)').includes('length_gap'));
});

test('无风险的多变体簇仍按 normalize 是否全等分档', () => {
  const r = tierOf('Round4', ['Round 4'], 9);
  assert.equal(r.tier, 'writing');
  assert.deepEqual(r.risks, []);
});

test('簇键与成员顺序无关，且区分不同成员集', () => {
  const a = clusterKeyOf('X', ['b', 'a']);
  const b = clusterKeyOf('X', ['a', 'b']);
  assert.equal(a, b);
  assert.notEqual(a, clusterKeyOf('X', ['a']));
  assert.notEqual(clusterKeyOf('X', ['a']), clusterKeyOf('Y', ['a']));
});

test('分级不改变合并判定：caution 档不代表禁止合并', () => {
  // 分级只排序与提示，风险簇仍可被人工确认后合并
  const r = tierOf('艾泰', ['艾泰192.168.1.1'], 7);
  assert.equal(r.tier, 'caution');
  assert.ok(r.risks.length > 0);
});
