/**
 * 外挂原文（content_refs）· 脱敏与生命周期单测（纯函数，无 DB）：
 *
 * 1. prepareContentRefText 是外挂落库的唯一入口，必须与受理阶段同一套规则；
 *    这里锁住四类形态（键值口令、Bearer、长 base64、无明显前缀的口令不算命中——已知限制）；
 * 2. contentRefsGcCutoff 决定「多久算过期」，边界写错会让原文被提前回收或永不回收。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTENT_REFS_TTL_DAYS_DEFAULT,
  contentRefsGcCutoff,
  prepareContentRefText,
} from '../modules/memory/content-ref.shared';

test('密码键值对被脱敏并计数', () => {
  const out = prepareContentRefText('连接串 password=Pa55w0rd! 已失效');
  assert.equal(out.text.includes('Pa55w0rd!'), false);
  assert.ok(out.text.includes('[REDACTED]'));
  assert.equal(out.redactedHits, 1);
});

test('api_key / token / secret 三类键名都命中', () => {
  const out = prepareContentRefText('api_key=abc123 token:def456 secret=ghi789');
  assert.equal(out.redactedHits, 3);
  assert.equal(/abc123|def456|ghi789/.test(out.text), false);
});

test('Bearer 头被脱敏', () => {
  const out = prepareContentRefText('Authorization: Bearer eyJhbGciOiJIUzI1NiJ9');
  assert.equal(out.redactedHits, 1);
  assert.equal(out.text.includes('eyJhbGciOiJIUzI1NiJ9'), false);
});

test('32 位以上长串（base64/哈希形态）被脱敏', () => {
  const token = 'A'.repeat(32);
  const out = prepareContentRefText(`工单里贴了 ${token} 这段`);
  assert.equal(out.text.includes(token), false);
  assert.equal(out.redactedHits, 1);
});

test('普通中文正文零命中，不误伤', () => {
  const text = '防火墙拦截了 10.1.1.5 的 445 端口探测，已封禁源地址并通知值班。';
  const out = prepareContentRefText(text);
  assert.equal(out.text, text);
  assert.equal(out.redactedHits, 0);
});

test('幂等：对已脱敏文本再扫一次仍稳定', () => {
  const once = prepareContentRefText('password=abc').text;
  const twice = prepareContentRefText(once);
  assert.equal(twice.text, once);
  assert.equal(twice.redactedHits, 0);
});

test('TTL 截止时刻按天回推', () => {
  const now = new Date('2026-12-11T00:00:00.000Z');
  const cutoff = contentRefsGcCutoff(180, now);
  assert.equal(cutoff.toISOString(), '2026-06-14T00:00:00.000Z');
  assert.equal(contentRefsGcCutoff(CONTENT_REFS_TTL_DAYS_DEFAULT, now).getTime(), cutoff.getTime());
});
