import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: process.env.SITE_BASE || '/beidou-memory/',
  plugins: [react()],
  resolve: {
    alias: [{ find: /^@\//, replacement: path.resolve(__dirname, 'src') + '/' }],
  },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 1600,
  },
});
