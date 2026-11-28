// Builds the PHP (shared hosting) edition:  npm run build:hostinger
//   dist/hostinger/public_html/              ← what goes into the hosting's public_html
//   dist/hostinger/artizia-hostinger-first-install.zip   (app + your current data and photos)
//   dist/hostinger/artizia-hostinger-update.zip          (app only — never touches data, photos or config.php)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist', 'hostinger');
const pub = path.join(out, 'public_html');
const priv = path.join(pub, 'artizia-private');

const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
const dataDir = path.resolve(root, process.env.DATA_DIR || 'data');

const copy = (from, to, filter = () => true) => fs.cpSync(from, to, { recursive: true, filter: (src) => filter(src) });

if (!fs.existsSync(path.join(root, 'dist', 'web', 'index.html'))) throw new Error('Run "vite build" first (npm run build:hostinger does both)');
execFileSync(process.execPath, [path.join(root, 'scripts', 'gen-php-migrations.mjs')], { stdio: 'inherit' });

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(pub, { recursive: true });

// 1. web app, fonts, brand
copy(path.join(root, 'dist', 'web'), pub);
copy(path.join(root, 'assets', 'fonts'), path.join(pub, 'fonts'), (src) => !/\.(txt|md)$/i.test(src) || /OFL/i.test(src));
copy(path.join(root, 'assets', 'brand'), path.join(pub, 'brand'), (src) => !src.endsWith('logo-artizia-source.png'));

// 2. PHP
copy(path.join(root, 'php', 'api'), path.join(pub, 'api'));
copy(path.join(root, 'php', 'artizia-private'), priv, (src) => !/[\\/](config\.php|data)$/.test(src));
fs.mkdirSync(path.join(priv, 'data', 'backups'), { recursive: true });
fs.mkdirSync(path.join(pub, 'uploads'), { recursive: true });

// 3. web server rules
const ht = (name) => fs.readFileSync(path.join(root, 'php', 'htaccess', name));
fs.writeFileSync(path.join(pub, '.htaccess'), ht('root.htaccess'));
fs.writeFileSync(path.join(priv, '.htaccess'), ht('deny.htaccess'));
fs.writeFileSync(path.join(priv, 'data', '.htaccess'), ht('deny.htaccess'));
fs.writeFileSync(path.join(pub, 'uploads', '.htaccess'), ht('uploads.htaccess'));
fs.writeFileSync(path.join(pub, 'assets', '.htaccess'), ht('assets.htaccess'));
for (const d of [priv, path.join(priv, 'data'), path.join(priv, 'data', 'backups'), path.join(pub, 'uploads')]) {
  fs.writeFileSync(path.join(d, 'index.html'), '');
}

// 4. your current data: database snapshot (no sign-in sessions) + photos
let dataNote = 'no local database found — the site starts empty and creates the administrator from config.php';
const dbFile = path.join(dataDir, 'artizia.db');
if (fs.existsSync(dbFile)) {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const dest = path.join(priv, 'data', 'artizia.db');
  const src = new DatabaseSync(dbFile);
  src.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
  src.close();
  const db = new DatabaseSync(dest);
  db.exec(`PRAGMA journal_mode = DELETE; DELETE FROM sessions;`);
  const migrations = Number(db.prepare('PRAGMA user_version').get().user_version);
  const counts = Object.fromEntries(['products', 'clients', 'documents', 'users', 'enquiries'].map((t) => [t, db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n]));
  db.exec('VACUUM');
  db.close();
  dataNote = `database v${migrations}: ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ')}`;
  if (fs.existsSync(path.join(dataDir, 'uploads'))) copy(path.join(dataDir, 'uploads'), path.join(pub, 'uploads'));
}

// 5. config.php for the first install
const q = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
fs.writeFileSync(path.join(priv, 'config.php'), `<?php
// Your settings — see config.sample.php for every option.
return [
    'timezone' => 'Asia/Kolkata',
    'public_url' => ${q(process.env.PUBLIC_URL && /^https?:\/\//.test(process.env.PUBLIC_URL) && !/localhost/.test(process.env.PUBLIC_URL) ? process.env.PUBLIC_URL.replace(/\/+$/, '') : '')},
    'admin_email' => ${q(process.env.ADMIN_EMAIL || 'admin@artizia.co.in')},
    'backup_keep_days' => ${Number(process.env.BACKUP_KEEP_DAYS || 14)},
    'debug' => false,
];
`);

// 6. zips (paths relative to public_html, so they extract straight into it)
function walk(dir, base = dir, list = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, list);
    else list.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return list;
}
const all = walk(pub);
const isData = (rel) => rel.startsWith('artizia-private/data/') && !/\/(\.htaccess|index\.html)$/.test(rel);
const isUpload = (rel) => rel.startsWith('uploads/') && !/^uploads\/(\.htaccess|index\.html)$/.test(rel);
const zip = (name, files) => {
  const entries = {};
  for (const rel of files) {
    const data = new Uint8Array(fs.readFileSync(path.join(pub, rel)));
    entries[rel] = [data, { level: /\.(jpe?g|png|webp|woff2?|zip)$/i.test(rel) ? 0 : 6 }];
  }
  fs.writeFileSync(path.join(out, name), zipSync(entries));
  return `${name} (${(fs.statSync(path.join(out, name)).size / 1048576).toFixed(1)} MB, ${files.length} files)`;
};
const first = zip('artizia-hostinger-first-install.zip', all);
const update = zip('artizia-hostinger-update.zip', all.filter((r) => !isData(r) && !isUpload(r) && r !== 'artizia-private/config.php'));

console.log(`\n[hostinger] ${path.relative(root, pub)}  —  ${dataNote}`);
console.log(`[hostinger] ${first}`);
console.log(`[hostinger] ${update}\n`);
