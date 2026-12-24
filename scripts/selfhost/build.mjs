#!/usr/bin/env node
/**
 * 自部署构建：服务端（nest + swc，自部署 tsconfig）+ 前端（vite 自部署配置）。
 * 不修改 package.json，脚本可直接 `node scripts/selfhost/build.mjs` 调用。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import path from 'node:path';

const steps = [
  {
    name: '品牌冻结断言',
    command: 'node',
    args: ['scripts/selfhost/check-brand-freeze.mjs'],
  },
  {
    name: '迁移与空库基线一致性',
    command: 'node',
    args: ['scripts/selfhost/check-migrations-baseline.mjs'],
  },
  {
    name: '可移植性静态校验',
    command: 'node',
    args: ['scripts/selfhost/check-portability.mjs'],
  },
  {
    name: '服务端编译',
    command: 'npx',
    args: ['nest', 'build', '-c', 'nest-cli.selfhost.json'],
  },
  {
    name: '前端编译',
    command: 'npx',
    args: ['vite', 'build', '--config', 'vite.config.selfhost.ts'],
  },
];

// Windows 上 spawnSync('npx', ...) 解析不到 npx.cmd（ENOENT，status 为 null），
// 需要经 shell 转交；Linux/macOS 保持原样直接 spawn。
const IS_WIN = process.platform === 'win32';

for (const step of steps) {
  console.log(`\n▶ ${step.name}`);
  const command = IS_WIN && step.command === 'npx' ? 'npx.cmd' : step.command;
  const env = { ...process.env, NODE_ENV: 'production' };
  // Windows 经 cmd 解析 .cmd（shell 下传 args 数组会触发 DEP0190，故拼成一条命令）
  const result = IS_WIN
    ? spawnSync([command, ...step.args].join(' '), { stdio: 'inherit', shell: true, env })
    : spawnSync(command, step.args, { stdio: 'inherit', env });
  const okCodes = step.okExitCodes ?? [0];
  if (!okCodes.includes(result.status)) {
    console.error(`\n✗ ${step.name} 失败（退出码 ${result.status}）`);
    process.exit(result.status ?? 1);
  }
  if (result.status === 2) {
    console.log(`  ↷ ${step.name}：环境不适用，已 SKIP（退出码 2，不算通过也不算失败）`);
  }
}
console.log('\n▶ HTML 归位（dist/client/client/index.html → dist/client/index.html）');
const nestedHtml = path.resolve('dist/client/client');
const rootHtml = path.resolve('dist/client/index.html');
if (existsSync(path.join(nestedHtml, 'index.html'))) {
  mkdirSync(path.dirname(rootHtml), { recursive: true });
  renameSync(path.join(nestedHtml, 'index.html'), rootHtml);
  console.log('  ✓ 已归位');
} else if (!existsSync(rootHtml)) {
  console.error('  ✗ 未找到构建产物 index.html，请检查 vite.config.selfhost.ts 的 input');
  process.exit(1);
}

console.log('\n✓ 自部署构建完成：dist/server/main.local.js + dist/client');
