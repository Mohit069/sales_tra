/**
 * Entry point.
 *   npm run dev   → Express + Vite dev middleware (hot reload) on one port.
 *   npm start     → Express serving the production build from dist/client.
 */
import path from 'node:path';
import { createApp } from './app';
import { describeIntegrations, loadConfig } from './config';

const dev = process.argv.includes('--dev');
const config = loadConfig(process.env, { dev });

async function main() {
  let ctx;
  if (dev) {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa', root: config.rootDir });
    ctx = createApp(config, { beforeFallback: (app) => app.use(vite.middlewares) });
  } else {
    ctx = createApp(config, { clientDir: path.join(config.rootDir, 'dist', 'client') });
  }

  const server = ctx.app.listen(config.port, config.host, () => {
    console.log(`\nArtizia Countertop Studio running at http://localhost:${config.port} (${dev ? 'development' : 'production'})`);
    for (const line of describeIntegrations(config)) console.log(`  • ${line}`);
    console.log('');
  });

  const shutdown = () => {
    server.close(() => {
      ctx.store.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
