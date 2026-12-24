import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: process.env.SITE_BASE || '/beidou-memory/story/',
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^@client\//, replacement: path.resolve(__dirname, 'client') + '/' },
      { find: /^@\//, replacement: path.resolve(__dirname, 'client/src') + '/' },
    ],
  },
  build: { outDir: 'dist', chunkSizeWarningLimit: 2000 },
});
