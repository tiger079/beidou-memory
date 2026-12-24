/**
 * v1.23.0 单测运行器：零新依赖。
 * 1) 用项目已有 @swc/core 把 server/ + shared/ 编译为 CJS 到 tmp/v123-tests
 * 2) 把产物里的 @server/* 与 @shared/* require 重写为产物内相对路径
 * 3) node --test 跑四条接线单测（真实库 + [API_TEST] 测试库，跑完级联清理）
 * 运行：node scripts/run-v123-tests.mjs
 * 归属：开发验证用，自部署无需（依赖 tmp 产物与 [API_TEST] 测试库）。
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
const OUT = join(ROOT, 'tmp', 'v123-tests');

rmSync(OUT, { recursive: true, force: true });

const walk = (dir) => {
  const files = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      // 只跳过平台版 MCP（依赖平台装饰器，本运行器不装平台包）；
      // 自部署 MCP 在 server/platform/adapters/local/mcp/，必须编译。
      if (name === 'mcp' && dir === join(ROOT, 'server')) continue;
      files.push(...walk(full));
    } else if (name.endsWith('.ts') && !name.endsWith('.d.ts')) {
      files.push(full);
    }
  }
  return files;
};

const sources = [
  ...walk(join(ROOT, 'server')),
  ...walk(join(ROOT, 'shared')),
];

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

const extraTests = process.argv.slice(2);
const testFiles = [
  join(OUT, 'server', 'tests', 'v123-wiring.test.js'),
  join(OUT, 'server', 'tests', 'paired-compare.test.js'),
  // v1.94.1：导出/导入/快照恢复的唯一覆盖，必须进默认门禁——
  // 此前只靠手动指定文件名，导致导出漏新列的回归无人拦。
  join(OUT, 'server', 'tests', 'import-export-roundtrip.test.js'),
  // v1.94.2：自部署 Key 鉴权（库内 bdk_ 凭证 + env 两份来源）的唯一覆盖
  join(OUT, 'server', 'tests', 'local-key-auth.test.js'),
  // v1.94.3：L5 巡检近重复冲突对预筛（周三/周四、3/5 个工作日）
  join(OUT, 'server', 'tests', 'contradiction-prescreen.test.js'),
  join(OUT, 'server', 'tests', 'mcp-http.test.js'),
  // v1.94.7：接入提示词构造器（不得含凭证、端点不得双斜杠）
  join(OUT, 'server', 'tests', 'agent-connect-prompt.test.js'),
  ...extraTests.map((name) => join(OUT, 'server', 'tests', name)),
];
const run = spawnSync(
  process.execPath,
  ['--test', ...testFiles],
  { stdio: 'inherit', cwd: ROOT },
);
process.exit(run.status ?? 1);