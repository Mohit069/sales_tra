// Bundles the Express server (and the shared code it imports) into dist/server/index.js.
// node_modules stay external, so `npm ci --omit=dev` must be run on the production host.
import { build } from 'esbuild';

await build({
  entryPoints: ['server/index.ts'],
  outfile: 'dist/server/index.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
  sourcemap: true,
  logLevel: 'info',
});
