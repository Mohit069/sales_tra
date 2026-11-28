// Runs the built PHP edition locally with PHP's built-in server:  npm run preview:php  → http://localhost:8080
// Turns on the PHP extensions it needs (gd, zip, sqlite) for this run only, if your php.ini has them off.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const php = process.env.PHP_BIN || 'php';
const port = process.env.PORT_PHP || process.argv[2] || '8080';
const docroot = path.join(root, 'dist', 'hostinger', 'public_html');
if (!fs.existsSync(docroot)) { console.error('Build it first: npm run build:hostinger'); process.exit(1); }

const loaded = execFileSync(php, ['-m']).toString().toLowerCase().split(/\r?\n/).map((s) => s.trim());
const flags = [];
for (const ext of ['pdo_sqlite', 'gd', 'zip', 'curl', 'exif', 'mbstring', 'fileinfo']) if (!loaded.includes(ext)) flags.push('-d', `extension=${ext}`);
flags.push('-d', 'upload_max_filesize=25M', '-d', 'post_max_size=60M', '-d', 'memory_limit=512M');

console.log(`PHP edition on http://localhost:${port}  (Ctrl+C to stop)`);
spawn(php, [...flags, '-S', `localhost:${port}`, '-t', docroot, path.join(root, 'php', 'dev-router.php')], { stdio: 'inherit' })
  .on('exit', (code) => process.exit(code ?? 0));
