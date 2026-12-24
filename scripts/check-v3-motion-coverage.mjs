#!/usr/bin/env node
/**
 * v3 动效覆盖率：逐路由抓取渲染后的 DOM，统计 `.bd-char` 与 `.bd-reveal` 是否出现。
 *
 * 为什么用无头 Chrome 抓 DOM 而不是静态扫源码：页面标题由 PageShell 渲染，
 * 只有真渲染过才知道这一页到底有没有逐字标题与 reveal 说明。
 *
 * 用法：
 *   node scripts/check-v3-motion-coverage.mjs
 *   BASE_URL=http://127.0.0.1:8080 BANK_ID=<id> node scripts/check-v3-motion-coverage.mjs
 *
 * 退出码：0 全覆盖 / 1 有路由缺动效 / 2 环境不可用（无 Chrome 或首页打不开）
 */
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

const BASE =
  process.env.BASE_URL ?? 'http://127.0.0.1:8080';
const CHROME = process.env.CHROME_BIN ?? 'google-chrome';

const GLOBAL_ROUTES = [
  '/',
  '/agents',
  '/entities',
  '/operations',
  '/audit',
  '/governance',
  '/access',
  '/deploy',
  '/ops',
  '/settings',
  '/version-notes',
];

const BANK_VIEWS = [
  'home',
  'memories',
  'mental-models',
  'entities',
  'skills',
  'recall',
  'reflect',
  'consolidation',
  'contradictions',
  'entity-merge',
  'operations',
  'documents',
  'audit',
  'config',
  'profile',
  'danger',
];

async function firstBankId() {
  if (process.env.BANK_ID) return process.env.BANK_ID;
  const res = await fetch(`${BASE}/api/memory/banks`);
  if (!res.ok) throw new Error(`banks ${res.status}`);
  const list = await res.json();
  if (!Array.isArray(list) || list.length === 0) return null;
  return String(list[0].id);
}

const countOf = (html, cls) =>
  (html.match(new RegExp(`class="[^"]*\\b${cls}\\b`, 'g')) ?? []).length;

async function snap(url) {
  const profile = await mkdtemp(path.join(tmpdir(), 'v3-motion-'));
  try {
    const { stdout } = await run(
      CHROME,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--hide-scrollbars',
        `--user-data-dir=${profile}`,
        '--virtual-time-budget=3500',
        '--dump-dom',
        url,
      ],
      { maxBuffer: 64 * 1024 * 1024, timeout: 60_000 },
    );
    return stdout;
  } finally {
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

const main = async () => {
  let bankId = null;
  try {
    bankId = await firstBankId();
  } catch {
    bankId = null;
  }

  const routes = [...GLOBAL_ROUTES];
  if (bankId) {
    for (const view of BANK_VIEWS) {
      routes.push(`/banks/${bankId}?view=${view}`);
    }
  }

  const rows = [];
  for (const route of routes) {
    const html = await snap(`${BASE}${route}`);
    rows.push({
      route,
      chars: countOf(html, 'bd-char'),
      reveals: countOf(html, 'bd-reveal'),
      title: /data-page-title=/.test(html) || /<h1/.test(html),
    });
  }

  const covered = rows.filter((r) => r.chars > 0 && r.reveals > 0).length;
  const pct = ((covered / rows.length) * 100).toFixed(1);
  console.log(`路由数 ${rows.length}，覆盖 ${covered}，覆盖率 ${pct}%`);
  console.log('route\tbd-char\tbd-reveal');
  for (const r of rows) {
    const mark = r.chars > 0 && r.reveals > 0 ? 'OK ' : 'MISS';
    console.log(`${mark}\t${r.route}\t${r.chars}\t${r.reveals}`);
  }
  const missing = rows.filter((r) => r.chars === 0 || r.reveals === 0);
  if (!bankId) {
    console.log('未取到记忆库 id：只统计了全局路由（BANK_ID=… 可补库内 16 视图）');
  }
  if (missing.length > 0) {
    console.log(`缺动效：${missing.map((r) => r.route).join(', ')}`);
    process.exit(1);
  }
};

main().catch((error) => {
  console.error('覆盖率脚本不可用：', error?.message ?? error);
  process.exit(2);
});
