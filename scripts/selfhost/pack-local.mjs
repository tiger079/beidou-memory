#!/usr/bin/env node
/**
 * 打包本地版：把源码中「本地版需要」的部分 + 已净化的依赖清单
 * 组装成一个可直接构建运行的自部署项目目录（或 tar.gz）。
 *
 * 与 `make-local-package.mjs` 的分工：
 * - make-local-package.mjs：生成 `tmp/selfhost/manifest/{package.json,package-lock.json,tailwind,eslint}`
 * - 本脚本：把上述清单 + 源码按白名单复制到输出目录，产出可直接 `npm ci && npm run build` 的包
 *
 * 用法：
 *   node scripts/selfhost/pack-local.mjs            # 输出到 tmp/selfhost/package
 *   node scripts/selfhost/pack-local.mjs --tar      # 额外产出 tar.gz
 *
 * 输出目录位于 `tmp/`（已被 .gitignore 忽略），不会污染版本控制。
 * 退出码：0 成功；1 清单缺失或校验失败。
 */
import { execSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import {
  EXCLUDE_PATTERNS,
  INCLUDE_DIRS,
  INCLUDE_FILES,
  LOCAL_SCRIPTS_ALLOW,
  MANIFEST_FILES,
  PLATFORM_SCRIPT_EXCLUDES,
} from './package-contents.mjs';

const ROOT = process.cwd();
const MANIFEST_DIR = path.join(ROOT, 'tmp/selfhost/manifest');
const OUT_DIR = path.join(ROOT, 'tmp/selfhost/package');
const wantTar = process.argv.includes('--tar');

/**
 * 内容清单（目录 / 根文件 / 剔除项 / scripts 白名单）的单一事实源是
 * `package-contents.mjs`：`check-portability.mjs` 用同一份清单断言
 * `deploy/docker/Dockerfile.local` 的 COPY 源路径不会漏带（v1.56.0 修）。
 */

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

if (!existsSync(path.join(MANIFEST_DIR, 'package.json'))) {
  fail('缺少 tmp/selfhost/manifest/package.json，请先运行 node scripts/selfhost/make-local-package.mjs');
}

console.log('▶ 清理输出目录');
rmSync(OUT_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });

console.log('▶ 复制依赖清单与本地版配置');
for (const file of MANIFEST_FILES) {
  const from = path.join(MANIFEST_DIR, file);
  if (!existsSync(from)) fail(`缺少 ${path.relative(ROOT, from)}`);
  cpSync(from, path.join(OUT_DIR, file));
}

console.log('▶ 复制源码（按白名单）');
const excludeArgs = EXCLUDE_PATTERNS.map((p) => `--exclude=${p}`);
for (const dir of INCLUDE_DIRS) {
  const from = path.join(ROOT, dir);
  if (!existsSync(from)) continue;
  // scripts/ 单独带排除清单（作用域限定在该目录，不影响其它目录同名文件）
  const dirExcludes =
    dir === 'scripts'
      ? [...excludeArgs, ...PLATFORM_SCRIPT_EXCLUDES.map((p) => `--exclude=${p}`)]
      : excludeArgs;
  execSync(
    `tar -cf - ${dirExcludes.join(' ')} -C ${JSON.stringify(ROOT)} ${JSON.stringify(dir)} | tar -xf - -C ${JSON.stringify(OUT_DIR)}`,
    { stdio: 'inherit', shell: '/bin/bash' },
  );
}
for (const file of INCLUDE_FILES) {
  const from = path.join(ROOT, file);
  if (!existsSync(from)) fail(`缺少 ${file}`);
  cpSync(from, path.join(OUT_DIR, file));
}

console.log('▶ 生成本地版 README');
writeFileSync(
  path.join(OUT_DIR, 'README.md'),
  buildReadme(),
);

console.log('▶ 校验产物');
const checks = [];
const scriptsOutDir = path.join(OUT_DIR, 'scripts');
if (existsSync(scriptsOutDir)) {
  const strayScripts = readdirSync(scriptsOutDir).filter((name) => !LOCAL_SCRIPTS_ALLOW.has(name));
  if (strayScripts.length > 0) {
    checks.push(`产物 scripts/ 含白名单外的脚本：${strayScripts.join(', ')}`);
  }
  for (const required of LOCAL_SCRIPTS_ALLOW) {
    if (!existsSync(path.join(scriptsOutDir, required))) {
      checks.push(`产物 scripts/ 缺少本地版必需项：${required}`);
    }
  }
}
for (const required of ['server/main.local.ts', 'client/src/index.tsx']) {
  if (!existsSync(path.join(OUT_DIR, required))) {
    checks.push(`产物缺少必需文件：${required}`);
  }
}

if (checks.length > 0) {
  console.error('\n✗ 校验失败：');
  for (const check of checks) console.error(`  - ${check}`);
  process.exit(1);
}

// 版本取产品版本（v1.67.1 起单点在 shared/version.ts，latest.ts 只做转发），
const LOCAL_VERSION = (() => {
  const sources = [
    path.join(OUT_DIR, 'shared/version.ts'),
    path.join(OUT_DIR, 'client/src/version-notes/latest.ts'),
  ];
  for (const file of sources) {
    if (!existsSync(file)) continue;
    const m = /APP_VERSION\s*=\s*['"]([^'"]+)['"]/.exec(readFileSync(file, 'utf8'));
    if (m) return m[1].replace(/^v/u, '');
  }
  return JSON.parse(readFileSync(path.join(OUT_DIR, 'package.json'), 'utf8')).version;
})();
const TARBALL = `tmp/selfhost/beidou-${LOCAL_VERSION}.tar.gz`;

if (wantTar) {
  console.log(`▶ 打包 tar.gz → ${TARBALL}`);
  execSync(`tar -czf ${TARBALL} -C ${JSON.stringify(path.dirname(OUT_DIR))} ${JSON.stringify(path.basename(OUT_DIR))}`, {
    stdio: 'inherit',
    shell: '/bin/bash',
  });
}

console.log(`\n✓ 本地版已生成：${path.relative(ROOT, OUT_DIR)}/`);
  console.log('  下一步（在客户机）：');
  console.log('    cd tmp/selfhost/package');
console.log('    npm ci --ignore-scripts');
console.log('    npm run build');
console.log('    npm start');
if (wantTar) console.log(`  已附：${TARBALL}`);
process.exit(0);

function buildReadme() {
  return `# 北斗 · 自部署版

由源码导出（\`node scripts/selfhost/pack-local.mjs\`），**依赖全部来自公共 npm 源**。

## 快速开始

\`\`\`bash
npm ci --ignore-scripts      # 依赖全部来自 registry.npmmirror.com
npm run build                # 内部先跑可移植性校验，再编译 server + client
npm start                    # 启动（默认 0.0.0.0:3000）
\`\`\`

数据库与模型：

\`\`\`bash
docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env up -d
\`\`\`

详见 \`deploy/docker/README.md\`。

## 自检

\`\`\`bash
npm run check:portability    # 可移植性静态校验
npm run type:check           # 双端类型检查
npm test                     # 纯单测（不需要数据库）
\`\`\`
`;
}
