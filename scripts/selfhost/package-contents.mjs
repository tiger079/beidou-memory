/**
 * 本地版导出包的**内容清单单一事实源**。
 *
 * 两处消费，禁止各写一份：
 * - `pack-local.mjs`：按清单复制源码 / 列表文件，并做产物校验
 * - `check-portability.mjs`：断言 `deploy/docker/Dockerfile.local` 的每条 COPY
 *   源路径都在清单覆盖范围内（否则「导出包缺文件、镜像构建才发现」会复发）
 */
import { LOCAL_SCRIPTS_ALLOW as LOCAL_SCRIPTS_ALLOW_LIST } from '../platform-aliases.mjs';

/** 来自 `make-local-package.mjs` 清单产物（净化后的依赖与配置） */
export const MANIFEST_FILES = [
  'package.json',
  'package-lock.json',
  'tailwind.config.ts',
  'eslint.config.js',
];

/** 自部署发布包需要的源码目录 */
export const INCLUDE_DIRS = [
  'client',
  'server',
  'shared',
  'scripts',
  'deploy',
  // 发布快照里版本说明已内联进 client/src/version-notes/index.ts；docs/ 整体随包（Dockerfile COPY docs）
  'docs',
];

/** 本地版需要的根文件 */
export const INCLUDE_FILES = [
  'nest-cli.selfhost.json',
  'vite.config.selfhost.ts',
  // 标题注入插件：被两套 vite 配置 import，必须随包走。
  // 必须是 .mjs：包内无 "type": "module"，.ts 会被按 CJS 解析而报 ESM 语法错。
  'vite-plugin-app-title.mjs',
  'postcss.config.js',
  'tsconfig.selfhost.server.json',
  'tsconfig.selfhost.client.json',
  // 许可：本项目 MIT 全文与第三方声明，分发物（含镜像）必须随附。
  'LICENSE',
  'THIRD-PARTY-NOTICES.md',
];

/**
 * 从源码目录中剔除的路径：构建产物、依赖、测试与临时目录。
 */
export const EXCLUDE_PATTERNS = [
  'node_modules',
  'dist',
  'dist-local',
  'tmp/selfhost',
  'tmp',
  'reference',
  'source_package',
  '.git',
  'server/tests',
];

/**
 * 不随包分发的编排/开发脚本。
 * 只作用于 `scripts/`，不并入全局 EXCLUDE_PATTERNS（其它目录可能有同名文件）。
 */
export const PLATFORM_SCRIPT_EXCLUDES = [
  'scripts/build.sh',
  'scripts/dev.sh',
  'scripts/dev-local.js',
  'scripts/run.sh',
  'scripts/prune-smart.js',
  'scripts/dev.js',
  'scripts/check-invariants.mjs',
  'scripts/export-db-assets.mjs',
  // 仓库维护者工具：只用于把快照导出到公开仓库，不属于自部署运行时
  'scripts/run-v123-tests.mjs',
  'scripts/eval-*.mjs',
  'scripts/hooks',
  'scripts/lib',
  'scripts/eval',
];

/** 本地版 scripts/ 允许保留的条目（清单同样来自单一事实源） */
export const LOCAL_SCRIPTS_ALLOW = new Set(LOCAL_SCRIPTS_ALLOW_LIST);

/** 归一化 Dockerfile COPY / 清单里的相对路径 */
export function normalizeRelPath(value) {
  return value
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/+$/, '');
}

/**
 * COPY 源与清单目录的覆盖关系：相等、源是清单项的子路径、源是清单项的父目录
 * 都算覆盖。
 *
 * 例：清单只带 `docs`，而 Dockerfile 写 `COPY docs ./docs` ——
 * 从包根拷 `docs` 只会拷到已打包的子目录，属于有效覆盖；反向的
 * `COPY deploy/db`（清单项是 `deploy`）同理。
 */
export function copyCoversPath(source, target) {
  const a = normalizeRelPath(source);
  const b = normalizeRelPath(target);
  if (a.length === 0 || b.length === 0) return false;
  return a === b || b.startsWith(`${a}/`) || a.startsWith(`${b}/`);
}

/**
 * 该路径是否会出现在导出包里。
 *
 * 注意：这里只做「白名单覆盖」判断，不检查文件是否存在——存在性由调用方各自验
 * （pack 在复制时验，校验脚本对仓库与已有产物分别验）。
 */
export function isPathIncludedInPackage(relPath) {
  const rel = normalizeRelPath(relPath);
  if (rel.length === 0) return false;
  if (MANIFEST_FILES.includes(rel) || INCLUDE_FILES.includes(rel)) return true;
  if (EXCLUDE_PATTERNS.includes(rel)) return false;
  if (PLATFORM_SCRIPT_EXCLUDES.includes(rel)) return false;
  return INCLUDE_DIRS.some((dir) => copyCoversPath(rel, dir));
}

/**
 * 解析 Dockerfile 里的 COPY 源路径。
 *
 * 只关心**构建上下文内**的源：`COPY --from=build ...` 取自前一阶段镜像，
 * 不在清单覆盖范围内，跳过。`--chown=` 之类的普通标志不影响源路径位置。
 */
export function readDockerfileCopySources(content) {
  const sources = [];
  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (!/^COPY\s/i.test(line)) continue;
    const withoutKeyword = line.replace(/^COPY\s+/i, '').trim();
    const isFromStage = /^--from=/.test(withoutKeyword);
    if (isFromStage) continue;
    const parts = withoutKeyword
      .split(/\s+/)
      .filter((item) => !item.startsWith('--'));
    // COPY 至少 src + dest；多源时末项是目标目录
    const srcs = parts.slice(0, -1);
    for (const src of srcs) {
      sources.push(normalizeRelPath(src));
    }
  }
  return sources;
}
