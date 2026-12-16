#!/usr/bin/env node
/**
 * 可移植性静态校验：从自部署入口出发遍历 import 图，断言：
 * - 所有模块都能解析（别名表与 tsconfig 一致）；
 * - 共享层（server/modules、shared、client/src/api）不 import 自部署专属模块；
 * - 设计/评审产物不被产品代码引用；
 * - Dockerfile COPY 源路径与导出包清单双向一致。
 *
 * 入口：
 * - server/main.local.ts（服务端启动层）
 * - client/src/index.tsx（前端入口）
 *
 * 用法：node scripts/selfhost/check-portability.mjs
 * 退出码：0 通过；1 发现不一致。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  PATH_PREFIX_ALIASES,
  SHARED_LAYER_ROOTS,
  LOCAL_ONLY_IMPORT_PATTERNS,
  SHARED_LAYER_ALLOWED_LOCAL_MODULES,
  SHARED_HOOK_MARKER,
  LOCAL_ONLY_SELF_PATHS,
} from '../platform-aliases.mjs';
import {
  copyCoversPath,
  INCLUDE_DIRS,
  isPathIncludedInPackage,
  readDockerfileCopySources,
} from './package-contents.mjs';

const ROOT = process.cwd();

/** 包内模式：导出包不含 server/tests */
const PACKAGE_MODE = !existsSync(path.join(ROOT, 'server/tests'));

const PREFIX_ALIASES = Object.entries(PATH_PREFIX_ALIASES);

const EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.json', '.css'];

/**
 * tsconfig 是 JSONC，直接 JSON.parse 会报错。
 * 只处理字符串之外的注释与尾逗号，不动字符串内容。
 */
function parseJsonc(text) {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (ch === '\\') {
        out += text[i + 1] ?? '';
        i += 1;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      out += '\n';
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 1;
      continue;
    }
    out += ch;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

/** 不参与 import 分析的文件后缀：文档里的代码块不是真实 import */
const SKIP_EXTENSIONS = ['.md', '.mdx', '.txt', '.sql', '.svg', '.map'];

const IMPORT_PATTERN =
  /(?:import\s+(?:[^'"]*?\s+from\s+)?|import\s*\(\s*|require\s*\(\s*)['"]([^'"]+)['"]/g;

function toProjectPath(specifier, fromFile) {
  const clean = specifier.split('?')[0];
  if (clean.startsWith('.')) {
    return path.resolve(path.dirname(fromFile), clean);
  }
  for (const [prefix, target] of PREFIX_ALIASES) {
    if (clean.startsWith(prefix)) {
      return path.join(ROOT, target + clean.slice(prefix.length));
    }
  }
  return null;
}

function resolveFile(candidate) {
  if (!candidate) return null;
  const normalized = candidate.endsWith('/') ? candidate.slice(0, -1) : candidate;
  if (existsSync(normalized) && statSync(normalized).isFile()) {
    return normalized;
  }
  for (const extension of EXTENSIONS) {
    const withExt = `${normalized}${extension}`;
    if (existsSync(withExt) && statSync(withExt).isFile()) return withExt;
  }
  for (const extension of EXTENSIONS) {
    const indexFile = path.join(normalized, `index${extension}`);
    if (existsSync(indexFile) && statSync(indexFile).isFile()) return indexFile;
  }
  return null;
}

function importsOf(file) {
  const content = readFileSync(file, 'utf8');
  const found = [];
  IMPORT_PATTERN.lastIndex = 0;
  let match;
  while ((match = IMPORT_PATTERN.exec(content)) !== null) {
    found.push(match[1]);
  }
  return found;
}

function walk(entries) {
  const visited = new Set();
  const unresolved = [];
  const queue = entries.map((entry) => path.join(ROOT, entry));

  while (queue.length > 0) {
    const file = queue.pop();
    if (visited.has(file)) continue;
    visited.add(file);
    if (file.endsWith('.css') || file.endsWith('.json')) continue;
    if (SKIP_EXTENSIONS.some((ext) => file.endsWith(ext))) continue;

    for (const specifier of importsOf(file)) {
      const candidate = toProjectPath(specifier, file);
      if (candidate === null) continue; // 纯 npm 包（antd/axios 等）不在检查范围
      const resolved = resolveFile(candidate);
      if (resolved === null) {
        unresolved.push(`${path.relative(ROOT, file)} → ${specifier}`);
        continue;
      }
      queue.push(resolved);
    }
  }
  return { visited, unresolved };
}

/** 前缀映射：以 PATH_PREFIX_ALIASES 为源，逐份 tsconfig 逐条断言 */
function checkPrefixPaths() {
  const targets = [
    ['tsconfig.selfhost.client.json', ['@client/', '@shared/', '@/'], false],
    ['tsconfig.selfhost.server.json', ['@server/', '@shared/'], false],
    ['tsconfig.app.json', ['@client/', '@shared/', '@/'], true],
    ['tsconfig.node.json', ['@server/', '@shared/'], true],
  ].filter(([, , optional]) => PACKAGE_MODE !== true || optional === false);
  const problems = [];
  for (const [file, prefixes] of targets) {
    const full = path.join(ROOT, file);
    if (!existsSync(full)) {
      problems.push(`缺少 ${file}`);
      continue;
    }
    const paths =
      parseJsonc(readFileSync(full, 'utf8')).compilerOptions?.paths ?? {};
    for (const prefix of prefixes) {
      const expected = PATH_PREFIX_ALIASES[prefix];
      const key = `${prefix}*`;
      const first = Array.isArray(paths[key]) ? paths[key][0] : undefined;
      // tsconfig 的映射值带 `*`（如 `client/*`），去掉后再与目录前缀比
      const normalized =
        typeof first === 'string'
          ? first.replace(/^\.\//, '').replace(/\*$/, '')
          : undefined;
      if (normalized !== expected) {
        problems.push(
          `${file} paths['${key}'] = ${first ?? '(缺失)'}，应为 ${expected}`,
        );
      }
    }
  }
  return problems;
}

/**
 * 共享层反向断言：`server/modules/**`、`shared/**`、`client/src/api/**`
 * 不得 import 自部署专属模块（`platform/adapters/local/*`、`ann-shadow.*`、`setup/*`）。
 *
 * 白名单：`ann-shadow.config`（纯配置读取）允许，但导入方文件头必须写明
 * 「托管分支永不激活」。
 */
function checkSharedLayerLocalImports() {
  const problems = [];
  const stripExt = (value) => value.replace(/\.(ts|tsx|js|jsx)$/, '');
  const allowed = new Set(SHARED_LAYER_ALLOWED_LOCAL_MODULES.map(stripExt));
  const stack = SHARED_LAYER_ROOTS.map((root) => path.join(ROOT, root));
  while (stack.length > 0) {
    const dir = stack.pop();
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
        continue;
      }
      if (!/\.(ts|tsx)$/.test(entry.name)) continue;
      const rel = path.relative(ROOT, full).split(path.sep).join('/');
      if (LOCAL_ONLY_SELF_PATHS.some((item) => rel.startsWith(`${item}/`))) {
        continue;
      }
      const content = readFileSync(full, 'utf8');
      for (const specifier of importsOf(full)) {
        const target = resolveFile(toProjectPath(specifier, full));
        if (!target) continue;
        const targetRel = path
          .relative(ROOT, target)
          .split(path.sep)
          .join('/');
        const bare = stripExt(targetRel);
        if (allowed.has(bare)) {
          const head = content.split('\n').slice(0, 24).join('\n');
          if (!head.includes(SHARED_HOOK_MARKER)) {
            problems.push(
              `${rel} import 了自部署配置 ${bare}，但文件头未标注「${SHARED_HOOK_MARKER}」`,
            );
          }
          continue;
        }
        const hit = LOCAL_ONLY_IMPORT_PATTERNS.find((item) =>
          item.pattern.test(targetRel),
        );
        if (hit) {
          problems.push(`${rel} 共享层 import 自部署模块 ${hit.label}：${specifier}`);
        }
      }
    }
  }
  return problems;
}

/**
 * 设计/评审产物不得进产品：产品代码只能 `?raw` 引 `client/src/version-notes/`。
 */
function checkDesignArtifactImports() {
  const problems = [];
  const allowedPrefix = 'client/src/version-notes/';
  const stack = [path.join(ROOT, 'client/src')];
  while (stack.length > 0) {
    const dir = stack.pop();
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
        continue;
      }
      if (!/\.(ts|tsx)$/.test(entry.name)) continue;
      const rel = path.relative(ROOT, full).split(path.sep).join('/');
      for (const specifier of importsOf(full)) {
        const clean = specifier.split('?')[0];
        if (!/(^|\/)docs\//.test(clean)) continue;
        if (clean.includes(allowedPrefix)) continue;
        problems.push(
          `${rel} import 了导出包外的文档/设计产物 ${specifier}` +
            `（只有 ${allowedPrefix} 允许被 ?raw 引用）`,
        );
      }
    }
  }
  return problems;
}

/**
 * Dockerfile 与导出包清单的一致性断言：
 * 1. Dockerfile 里每条 COPY 源在仓库里真实存在；
 * 2. `Dockerfile.local` 的每条 COPY 源都在 `package-contents.mjs` 清单内；
 * 3. 清单声明要进包的目录，Dockerfile 必须真的拷。
 */
function checkDockerfileCopySources() {
  const problems = [];
  const packageDir = PACKAGE_MODE ? ROOT : path.join(ROOT, 'tmp/selfhost/package');
  const targets = [
    { file: 'deploy/docker/Dockerfile', packageScoped: false },
    { file: 'deploy/docker/Dockerfile.local', packageScoped: true },
  ].filter((target) => target.packageScoped || PACKAGE_MODE !== true);
  for (const target of targets) {
    const full = path.join(ROOT, target.file);
    if (!existsSync(full)) {
      problems.push(`缺少 ${target.file}`);
      continue;
    }
    const sources = readDockerfileCopySources(readFileSync(full, 'utf8'));
    for (const src of sources) {
      const inRepo = existsSync(path.join(ROOT, src));
      if (!inRepo) {
        problems.push(`${target.file} COPY 的 ${src} 在仓库中不存在`);
      }
      if (!target.packageScoped) continue;
      if (!isPathIncludedInPackage(src)) {
        problems.push(
          `${target.file} COPY 的 ${src} 不在导出包清单内（pack-local 不会带上）`,
        );
      } else if (inRepo && existsSync(packageDir) && !existsSync(path.join(packageDir, src))) {
        problems.push(`导出包缺少 ${target.file} 需要的 ${src}`);
      }
    }
    if (!target.packageScoped) continue;
    for (const dir of INCLUDE_DIRS) {
      const covered = sources.some((src) => copyCoversPath(src, dir));
      if (!covered) {
        problems.push(
          `导出包清单声明的目录 ${dir} 没有被 ${target.file} COPY（构建会缺文件）`,
        );
      }
    }
  }
  return problems;
}

const ENTRY_POINTS = ['server/main.local.ts', 'client/src/index.tsx'];

const { visited, unresolved } = walk(ENTRY_POINTS);
const aliasProblems = checkPrefixPaths();
const sharedLayerProblems = checkSharedLayerLocalImports();
const dockerfileProblems = checkDockerfileCopySources();
const designArtifactProblems = checkDesignArtifactImports();

if (sharedLayerProblems.length > 0) {
  console.error('✗ 共享层被自部署模块污染：');
  for (const item of sharedLayerProblems) console.error(`  - ${item}`);
}

if (dockerfileProblems.length > 0) {
  console.error('✗ Dockerfile 与导出包清单不一致（镜像构建会失败）：');
  for (const item of dockerfileProblems) console.error(`  - ${item}`);
}

if (designArtifactProblems.length > 0) {
  console.error('✗ 设计/评审产物被产品代码引用（包内构建会失败）：');
  for (const item of designArtifactProblems) console.error(`  - ${item}`);
}

if (aliasProblems.length > 0) {
  console.error('✗ tsconfig 别名表与 platform-aliases.mjs 不一致：');
  for (const item of aliasProblems) console.error(`  - ${item}`);
}

if (unresolved.length > 0) {
  console.error('✗ 无法解析的模块（检查别名表是否与 vite/tsconfig 一致）：');
  for (const item of unresolved) console.error(`  - ${item}`);
}
const ok =
  unresolved.length === 0 &&
  aliasProblems.length === 0 &&
  sharedLayerProblems.length === 0 &&
  dockerfileProblems.length === 0 &&
  designArtifactProblems.length === 0;
if (ok) {
  console.log(
    `✓ 可移植性校验通过${PACKAGE_MODE ? '（包内模式）' : ''}：` +
      `${visited.size} 个模块，` +
      'tsconfig 前缀/剔除清单与单一事实源一致，' +
      '共享层无自部署模块污染，设计/评审产物未进产品，' +
      'Dockerfile COPY 源路径与导出包清单双向一致',
  );
}
process.exit(ok ? 0 : 1);
