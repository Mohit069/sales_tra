// Bundles the API server (TypeScript + JSX for PDF templates) into dist/server.mjs.
import { build } from 'esbuild';

await build({
  entryPoints: ['server/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: 'dist/server.mjs',
  packages: 'external',
  jsx: 'automatic',
  sourcemap: true,
  logLevel: 'info',
});
