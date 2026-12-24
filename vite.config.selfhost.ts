import path from 'path';
import { defineConfig, type PluginOption } from 'vite';
import react from '@vitejs/plugin-react';
import { buildViteAliases } from './scripts/platform-aliases.mjs';
import { appTitlePlugin } from './vite-plugin-app-title.mjs';

/**
 * 自部署前端构建配置：标准 vite + react。
 *
 * 路径前缀别名（@client / @shared / @）的单一事实源见 `scripts/platform-aliases.mjs`；
 * `client/index.html` 保留 `{{{__platform__}}}` 占位符，由 Nest 视图控制器渲染。
 */

const resolve = (segment: string): string => path.resolve(__dirname, segment);

export default defineConfig({
  plugins: [
    react() as unknown as PluginOption,
    // 页面标题构建期注入（APP_TITLE，缺省「北斗」）
    appTitlePlugin() as PluginOption,
  ],
  publicDir: resolve('client/public'),
  define: {
    // 形态标记（见 client/src/runtime-flags.ts）：自部署构建为 true
    __SELFHOST__: 'true',
    'process.env.CLIENT_BASE_PATH': JSON.stringify(
      process.env.CLIENT_BASE_PATH ?? '/',
    ),
    'process.env.NODE_ENV': JSON.stringify(
      process.env.NODE_ENV ?? 'production',
    ),
  },
  resolve: { alias: buildViteAliases(resolve) },
  build: {
    outDir: resolve('dist/client'),
    emptyOutDir: true,
    rollupOptions: { input: resolve('client/index.html') },
  },
});
