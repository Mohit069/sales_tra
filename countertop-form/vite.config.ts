import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// VITE_BASE / VITE_OUT_DIR let scripts/build-php.mjs build the form for a sub-folder (e.g. /countertop/).
export default defineConfig({
  base: process.env.VITE_BASE || '/',
  plugins: [react()],
  build: {
    outDir: process.env.VITE_OUT_DIR || 'dist/client',
    emptyOutDir: true,
    sourcemap: process.env.VITE_SOURCEMAP !== 'false',
  },
});
