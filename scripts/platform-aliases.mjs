/**
 * 构建别名与共享层约束的**单一事实源**。
 *
 * 两处消费本文件，禁止各写一份别名表：
 * - `vite.config.selfhost.ts`（前端构建的 vite alias）
 * - `scripts/selfhost/check-portability.mjs`（静态断言 tsconfig paths / 共享层边界）
 */

/**
 * 路径前缀别名（vite 构建 + 两份 tsconfig + 校验脚本共用）。
 * key 带尾部 `/`，vite 用去掉 `/` 的形式（vite 前缀匹配），tsconfig 用 `key*`。
 */
export const PATH_PREFIX_ALIASES = {
  '@client/': 'client/',
  '@shared/': 'shared/',
  '@server/': 'server/',
  '@/': 'client/src/',
};

/** 自部署脚本白名单：`scripts/` 下只有这些条目会随包分发 */
export const LOCAL_SCRIPTS_ALLOW = [
  'selfhost',
  'platform-aliases.mjs',
  // v1.94.7：纯单测门禁（无需数据库），随包带走在客户机/CI 可自检
  'run-tests.mjs',
  'check-v3-motion-coverage.mjs',
  'check-v3-nav-smoke.mjs',
  'client-first-screen-gzip.mjs',
];

/**
 * 共享层（`server/modules`、`shared`、`client/src/api`）的三个根。
 * 由 `check-portability` 做**反向**断言：共享层不得 import 自部署专属模块。
 */
export const SHARED_LAYER_ROOTS = [
  'server/modules',
  'shared',
  'client/src/api',
];

/** 自部署专属导入路径（命中即视为污染共享层） */
export const LOCAL_ONLY_IMPORT_PATTERNS = [
  {
    pattern: /(^|\/)platform\/adapters\/local\//,
    label: 'platform/adapters/local/*',
  },
  {
    // ann-shadow.config 是唯一白名单（纯配置读取），其余 ann-shadow.* 一律禁
    pattern: /(^|\/)ann-shadow\.(?!config\.ts$)/,
    label: 'ann-shadow.*（仅 ann-shadow.config 白名单）',
  },
  { pattern: /(^|\/)setup\//, label: 'setup/*' },
];

/** 白名单：允许被共享层 import 的自部署配置模块（必须纯读环境变量） */
export const SHARED_LAYER_ALLOWED_LOCAL_MODULES = [
  'server/modules/ai-providers/ann-shadow.config.ts',
];

/** 白名单模块被共享层 import 时，导入方文件头必须写明这句话 */
export const SHARED_HOOK_MARKER = '托管分支永不激活';

/** 本身就是自部署专属的模块：不参与共享层反向断言 */
export const LOCAL_ONLY_SELF_PATHS = ['server/modules/setup'];

/**
 * 生成 vite `resolve.alias` 数组。
 * 精确匹配项必须排在前缀项之前，否则 `@client/...` 会先被前缀吃掉。
 */
export function buildViteAliases(resolvePath) {
  const entries = [];
  for (const [prefix, target] of Object.entries(PATH_PREFIX_ALIASES)) {
    entries.push({
      find: prefix.slice(0, -1),
      replacement: resolvePath(target.slice(0, -1)),
    });
  }
  return entries;
}
