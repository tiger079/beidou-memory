#!/usr/bin/env node
/**
 * 单测门禁（默认不需要数据库）。
 *
 * 做的事：
 * 1) 用项目已有的 @swc/core 把 server/ + shared/ 编译为 CJS 到 tmp/tests-build；
 * 2) 把产物里的 @server/* 与 @shared/* require 重写为产物内相对路径；
 * 3) 选出 server/tests/*.test.ts 里**不连库**的文件，交给 `node --test` 跑。
 *
 * 需要数据库的测试（引用 ./harness 或 createTestContext）默认跳过：
 *   设置 DATABASE_URL 后加 `--all` 运行全部测试（需要可用的 PostgreSQL）。
 *
 * 用法：
 *   node scripts/run-tests.mjs            # 纯单测
 *   node scripts/run-tests.mjs --all      # 含 DB 测试（需 DATABASE_URL）
 *   node scripts/run-tests.mjs mcp-http   # 只跑名字包含 mcp-http 的测试
 */
import {
  readdirSync,
  readFileSync,
  writeFileSync,
  statSync,
  rmSync,
  mkdirSync,
} from 'node:fs';
import { join, relative, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { transformFileSync } from '@swc/core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'tmp', 'tests-build');

rmSync(OUT, { recursive: true, force: true });

const walk = (dir) => {
  const files = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      // 跳过平台专属 MCP（本仓库为自部署版，没有它）
      if (name === 'mcp' && dir === join(ROOT, 'server')) continue;
      files.push(...walk(full));
    } else if (name.endsWith('.ts') && !name.endsWith('.d.ts')) {
      files.push(full);
    }
  }
  return files;
};

const sources = [...walk(join(ROOT, 'server')), ...walk(join(ROOT, 'shared'))];
const compiled = [];
for (const file of sources) {
  const rel = relative(ROOT, file).replace(/\.ts$/, '.js');
  const target = join(OUT, rel);
  const { code } = transformFileSync(file, {
    jsc: {
      target: 'es2022',
      parser: { syntax: 'typescript', decorators: true },
      transform: { legacyDecorator: true },
      keepClassNames: true,
    },
    module: { type: 'commonjs' },
    swcrc: false,
  });
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, code);
  compiled.push(target);
}

const rewrite = (file) => {
  const code = readFileSync(file, 'utf8');
  const next = code.replace(
    /require\((["'])@(server|shared)\/([^"']+)\1\)/g,
    (_match, quote, domain, subpath) => {
      const targetBase = join(OUT, domain, subpath);
      let relPath = relative(dirname(file), targetBase).replace(/\\/g, '/');
      if (!relPath.startsWith('.')) relPath = `./${relPath}`;
      return `require(${quote}${relPath}${quote})`;
    },
  );
  if (next !== code) writeFileSync(file, next);
};
for (const file of compiled) rewrite(file);

const args = process.argv.slice(2);
const includeDb = args.includes('--all');
const filters = args.filter((a) => !a.startsWith('--'));

const testsDir = join(ROOT, 'server', 'tests');
const DB_MARKERS = /\bcreateTestContext\b|from\s+['"]\.\/harness['"]/u;

const allTestSources = readdirSync(testsDir)
  .filter((n) => n.endsWith('.test.ts'))
  .map((n) => ({ name: n, src: readFileSync(join(testsDir, n), 'utf8') }));

const chosen = allTestSources.filter(({ name, src }) => {
  if (filters.length > 0 && !filters.some((f) => name.includes(f))) return false;
  if (!includeDb && DB_MARKERS.test(src)) return false;
  return true;
});

const testFiles = chosen.map(({ name }) =>
  join(OUT, 'server', 'tests', name.replace(/\.ts$/, '.js')),
);

if (testFiles.length === 0) {
  console.error('没有匹配的测试文件');
  process.exit(1);
}

console.log(
  `运行 ${testFiles.length} 个测试文件` +
    (includeDb ? '（含数据库测试）' : '（纯单测，跳过需要数据库的测试）'),
);
const run = spawnSync(process.execPath, ['--test', ...testFiles], {
  stdio: 'inherit',
  cwd: ROOT,
});
process.exit(run.status ?? 1);
