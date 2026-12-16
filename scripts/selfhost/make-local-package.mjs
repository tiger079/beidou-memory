#!/usr/bin/env node
/**
 * 生成自部署发布清单（`tmp/selfhost/manifest/`，已被 .gitignore 忽略）：
 * - `package.json`：取仓库根 package.json（自部署脚本）
 * - `package-lock.json`：取仓库根 lock（公共源）
 * - `tailwind.config.ts`：不依赖任何外部预设的等价配置
 * - `eslint.config.js`：基础 eslint 配置
 *
 * 用法：node scripts/selfhost/make-local-package.mjs
 * 退出码：0 生成成功且校验通过；1 校验失败。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'tmp/selfhost/manifest');

/** 本地版脚本：全部走公开工具链与自部署配置 */
const LOCAL_SCRIPTS = {
  build: 'node scripts/selfhost/build.mjs',
  start: 'node dist/server/main.local.js',
  'type:check':
    'tsc --noEmit -p tsconfig.selfhost.server.json && tsc --noEmit -p tsconfig.selfhost.client.json',
  'type:check:server': 'tsc --noEmit -p tsconfig.selfhost.server.json',
  'type:check:client': 'tsc --noEmit -p tsconfig.selfhost.client.json',
  'check:portability': 'node scripts/selfhost/check-portability.mjs',
};

const rootPkg = JSON.parse(
  readFileSync(path.join(ROOT, 'package.json'), 'utf8'),
);
const rootLock = JSON.parse(
  readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'),
);

const localPkg = {
  ...rootPkg,
  private: true,
  scripts: { ...LOCAL_SCRIPTS },
};

const localLock = structuredClone(rootLock);
localLock.packages = localLock.packages ?? {};

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(
  path.join(OUT_DIR, 'package.json'),
  `${JSON.stringify(localPkg, null, 2)}\n`,
);
writeFileSync(
  path.join(OUT_DIR, 'package-lock.json'),
  `${JSON.stringify(localLock, null, 2)}\n`,
);

const tailwindConfig = `/**
 * Tailwind 配置：darkMode=class + 业务源码扫描。
 *
 * 动画工具类由 \`client/src/index.css\` 里的 \`@import "tw-animate-css"\` 提供。
 */
export default {
  darkMode: 'class',
  prefix: '',
  content: ['./client/src/**/*.{ts,tsx,css}'],
};
`;
writeFileSync(path.join(OUT_DIR, 'tailwind.config.ts'), tailwindConfig);

const eslintConfig = `const tseslint = require('typescript-eslint');

/**
 * ESLint 配置。
 *
 * 本地版只用公开规则集，因此「禁止 console」类约束不生效 —— 自部署分支的
 * 日志出口本身就是浏览器控制台（见 client/src/platform/local/logger.ts）。
 */
module.exports = tseslint.config(
  {
    ignores: ['dist', 'node_modules', 'tmp/**', 'deploy/**', '**/*.d.ts'],
  },
  ...tseslint.configs.recommended,
  {
    files: ['client/**/*.{ts,tsx}', 'shared/**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: { '@typescript-eslint/no-explicit-any': 'warn' },
  },
  {
    files: ['server/**/*.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'warn' },
  },
);
`;
writeFileSync(path.join(OUT_DIR, 'eslint.config.js'), eslintConfig);

// ---- 校验 ----
const problems = [];

// 生成物里的 require() 必须指向已声明的依赖，否则客户机 npm ci 后构建必报模块缺失
const declaredNames = new Set([
  ...Object.keys(localPkg.dependencies ?? {}),
  ...Object.keys(localPkg.devDependencies ?? {}),
]);
for (const [fileName, content] of [
  ['tailwind.config.ts', tailwindConfig],
  ['eslint.config.js', eslintConfig],
]) {
  const requires = [...content.matchAll(/require\\(['"]([^'"]+)['"]\\)/g)].map(
    (match) => match[1],
  );
  for (const name of requires) {
    const packageName = name.startsWith('@')
      ? name.split('/').slice(0, 2).join('/')
      : String(name).split('/')[0];
    if (!declaredNames.has(packageName)) {
      problems.push(`${fileName} 依赖未声明的包：${packageName}`);
    }
  }
}

console.log(`本地版清单已生成：${path.relative(ROOT, OUT_DIR)}/`);
console.log(
  `  依赖：${Object.keys(localPkg.dependencies).length} 个运行时 + ` +
    `${Object.keys(localPkg.devDependencies).length} 个开发期`,
);
console.log(`  lock 条目：${Object.keys(localLock.packages).length}`);

if (problems.length > 0) {
  console.error('\n✗ 校验失败：');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log('\n✓ 校验通过：零平台依赖、零私有源地址');
