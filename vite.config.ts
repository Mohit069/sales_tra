import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

const api = `http://localhost:${process.env.PORT || 3001}`;

export default defineConfig({
  root: 'web',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@shared': path.resolve(__dirname, 'shared') } },
  build: {
    outDir: '../dist/web',
    emptyOutDir: true,
    // the PDF engine (~1.3 MB) is its own chunk, loaded only when a PDF is made
    chunkSizeWarningLimit: 1400,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': api,
      '/uploads': api,
      '/fonts': api,
      '/brand': api,
    },
  },
});
