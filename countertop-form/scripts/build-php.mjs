/**
 * Builds the PHP edition: the web form plus a PHP back end, as one folder to drop into an
 * existing website on shared hosting (no Node.js needed on the server).
 *
 *   node scripts/build-php.mjs [--base /countertop/]
 *
 * Output (dist/php/):
 *   countertop/                            the folder to upload (its name must match --base)
 *   artizia-countertop-php-install.zip     first installation: the whole folder
 *   artizia-countertop-php-update.zip      later updates: everything except private/config/
 *                                          (the catalogue and edge profiles you may have edited)
 * Neither zip contains private/data/ (orders, uploads, settings, admin account) or private/config.php,
 * so unzipping an update over an existing installation never touches them.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argBase = process.argv.indexOf('--base');
const base = `/${(argBase > 0 ? process.argv[argBase + 1] : process.env.COUNTERTOP_BASE || '/countertop/').replace(/^\/+|\/+$/g, '')}/`;
if (!/^\/[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*\/$/.test(base)) throw new Error(`Invalid --base "${base}"`);
const folderName = base.split('/').filter(Boolean).pop();
const DIST = path.join(ROOT, 'dist', 'php');
const OUT = path.join(DIST, folderName);

const run = (args, env = {}) => {
  const r = spawnSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } });
  if (r.status !== 0) throw new Error(`Failed: node ${args.join(' ')}`);
};

const copy = (from, to, filter = () => true) => {
  const src = path.join(ROOT, from);
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(src)) {
      const rel = path.join(from, entry);
      if (filter(rel.replace(/\\/g, '/'))) copy(rel, path.join(to, entry), filter);
    }
    return;
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(src, to);
};

console.log(`Building the PHP edition for ${base} …`);
fs.rmSync(DIST, { recursive: true, force: true });

// 1. The fixed lists the PHP code reads, straight from the TypeScript sources.
run(['--import', 'tsx', 'scripts/export-shared-data.ts']);

// 2. The web form, built for the sub-folder.
run([path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn'], {
  VITE_BASE: base,
  VITE_OUT_DIR: path.relative(ROOT, OUT),
  VITE_SOURCEMAP: 'false',
});

// 3. PHP entry points and .htaccess.
copy('php/public', OUT);

// 4. Private code, configuration and PDF assets.
const PRIV = path.join(OUT, 'private');
copy('php/private', PRIV, (rel) => !/^php\/private\/(data|config\.php$)/.test(rel));
for (const f of ['catalogue.json', 'edge-profiles.json']) copy(`config/${f}`, path.join(PRIV, 'config', f));
copy('assets/fonts', path.join(PRIV, 'assets', 'fonts'));
copy('assets/artizia-logo.png', path.join(PRIV, 'assets', 'artizia-logo.png'));

// 5. Zips.
const collect = (dir, prefix, skip) => {
  const files = {};
  const walk = (abs, rel) => {
    for (const entry of fs.readdirSync(abs)) {
      const a = path.join(abs, entry);
      const r = `${rel}/${entry}`;
      if (skip(r)) continue;
      if (fs.statSync(a).isDirectory()) walk(a, r);
      else files[r] = [fs.readFileSync(a), { level: 9, mtime: new Date() }];
    }
  };
  walk(dir, prefix);
  return files;
};
const install = collect(OUT, folderName, () => false);
const update = collect(OUT, folderName, (r) => r === `${folderName}/private/config`);
fs.writeFileSync(path.join(DIST, 'artizia-countertop-php-install.zip'), zipSync(install));
fs.writeFileSync(path.join(DIST, 'artizia-countertop-php-update.zip'), zipSync(update));

const size = (f) => `${(fs.statSync(path.join(DIST, f)).size / 1024).toFixed(0)} KB`;
console.log(`
PHP edition built in ${path.relative(ROOT, DIST)}/
  ${folderName}/  (${Object.keys(install).length} files)
  artizia-countertop-php-install.zip  ${size('artizia-countertop-php-install.zip')}
  artizia-countertop-php-update.zip   ${size('artizia-countertop-php-update.zip')}
Upload/unzip so that the folder sits at <your site>${base}`);
