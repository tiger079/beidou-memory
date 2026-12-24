import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: process.env.SITE_BASE || '/beidou-memory/story/',
  // 静态资源沿用 client/public（与平台工程结构一致），否则 favicon / og-image 不会进 dist
  publicDir: 'client/public',
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^@client\//, replacement: path.resolve(__dirname, 'client') + '/' },
      { find: /^@\//, replacement: path.resolve(__dirname, 'client/src') + '/' },
    ],
  },
  build: { outDir: 'dist', chunkSizeWarningLimit: 2000 },
});
