#!/usr/bin/env node
/**
 * scripts/selfhost/check-brand-freeze.mjs — 品牌改名时的「不变量」断言
 *
 * 背景：产品名改成「北斗」，但技术标识必须冻结——表名、路由、MCP 工具名、
 * 环境变量名、导出 JSON 字段一旦被批量替换误伤，客户库/已接客户端立刻不可用，
 * 而且大部分不可逆。本脚本把 `docs/brand.md` 第 3 章的 12 条不变量做成可执行断言。
 *
 * 用法：node scripts/selfhost/check-brand-freeze.mjs
 * 退出码：0 通过；1 有不变量被改动
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const problems = [];

function read(rel) {
  const p = path.join(ROOT, rel);
  return existsSync(p) ? readFileSync(p, 'utf8') : '';
}

function walk(dir, out = []) {
  const abs = path.join(ROOT, dir);
  if (!existsSync(abs)) return out;
  for (const name of readdirSync(abs)) {
    if (name === 'node_modules' || name === '.git') continue;
    const rel = path.join(dir, name);
    const st = statSync(path.join(ROOT, rel));
    if (st.isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
}

// 1) 数据库 schema / 建库 SQL 不得出现 beidou 前缀的表名/列名
for (const rel of ['server/database/schema.ts', ...walk('deploy/db').filter((f) => f.endsWith('.sql'))]) {
  const text = read(rel);
  if (/\bbeidou_[a-z_]+/i.test(text)) {
    problems.push(`${rel}：出现 beidou_ 前缀的标识符（表名/列名被品牌替换误伤）`);
  }
}

// 2) API 路由前缀冻结
const controllers = walk('server').filter((f) => f.endsWith('.controller.ts'));
for (const rel of controllers) {
  const text = read(rel);
  for (const m of text.matchAll(/@Controller\(\s*['"`]([^'"`]+)['"`]/g)) {
    const route = m[1];
    if (route === 'mcp' || route === 'api/memory' || route === 'api/memory-console' || route.startsWith('openapi')) continue;
    if (/beidou/i.test(route)) problems.push(`${rel}：路由被改成品牌名（${route}）`);
  }
}

// 3) MCP 工具名字面值冻结
const toolsFile = 'server/platform/adapters/local/mcp/mcp-tools.ts';
const toolsText = read(toolsFile);
const REQUIRED_TOOLS = [
  'memory_whoami',
  'memory_banks',
  'memory_recall',
  'memory_retain',
  'memory_retain_status',
  'memory_skill_trial',
];
for (const tool of REQUIRED_TOOLS) {
  if (!toolsText.includes(`'${tool}'`) && !toolsText.includes(`"${tool}"`)) {
    problems.push(`${toolsFile}：工具名 ${tool} 缺失或被改名（已接 MCP 客户端会解析失败）`);
  }
}

// 4) 环境变量读取点不得出现 BEIDOU_ 前缀（别名机制未实现前）
for (const rel of walk('server').filter((f) => f.endsWith('.ts'))) {
  const text = read(rel);
  if (/process\.env\.BEIDOU_|['"]BEIDOU_[A-Z_]+['"]/.test(text)) {
    problems.push(`${rel}：出现 BEIDOU_ 前缀环境变量（客户 .env 会失效）`);
  }
}

// 5) 导出/导入契约字段不得带品牌词
const iface = read('shared/api.interface.ts');
if (/beidou/i.test(iface)) {
  problems.push('shared/api.interface.ts：契约字段被品牌替换误伤（导出/导入 JSON 会变）');
}

// 6) 禁止「按形态分支的品牌文案」——只报"同一个表达式里既有形态开关又有品牌词"，
//    形态开关用于非品牌用途（功能差异）是允许的，避免误伤。
const BRAND_WORD = /北斗|BEIDOU/;
for (const rel of [...walk('client/src').filter((f) => /\.(tsx?|jsx?)$/.test(f))]) {
  const lines = read(rel).split(/\r?\n/u);
  lines.forEach((line, i) => {
    if (!/SELF_HOST_BUILD|__SELFHOST__/.test(line)) return;
    const window = [line, lines[i + 1] ?? '', lines[i + 2] ?? ''].join(' ');
    if (BRAND_WORD.test(window)) {
      problems.push(`${rel}:${i + 1}：形态开关与品牌词出现在同一分支（brand.md 第 1 章禁止）`);
    }
  });
}

if (problems.length > 0) {
  console.error('✗ 品牌冻结断言失败：');
  for (const p of problems) console.error(`  - ${p}`);
  console.error('\n依据：docs/brand.md 第 3 章「不变量清单」。这些项改动即为破坏兼容。');
  process.exit(1);
}

console.log('✓ 品牌冻结断言通过（表名 / 路由 / MCP 工具名 / 环境变量 / 契约字段 / 形态分支）');
