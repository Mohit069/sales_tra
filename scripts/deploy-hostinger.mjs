// Puts the newest version on the live Hostinger website. Keeps the site's own data
// (database, photos, config.php): only the code package (artizia-hostinger-update.zip) is sent.
//   npm run deploy               → build, upload, check the live site
//   npm run deploy -- --no-build → upload the package that is already built
// `npm run push` runs this too once the settings below exist.
//
// Settings, in .env (never in git):
//   HOSTINGER_SSH=u123456789@145.223.10.20     (hPanel → Advanced → SSH Access: user@IP)
//   HOSTINGER_PORT=65002
//   HOSTINGER_SITE=your-site.hostingersite.com (the website address, without https://)
//   HOSTINGER_PATH=domains/your-site.hostingersite.com/public_html   (optional; this is the default)
//   HOSTINGER_URL=https://your-site.hostingersite.com                 (optional; used for the checks)
// Key: ~/.ssh/artizia_hostinger — its .pub is added in hPanel → SSH Access → SSH keys.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(path.join(root, '.env')); } catch { /* no .env */ }

const target = process.env.HOSTINGER_SSH || '';
const port = process.env.HOSTINGER_PORT || '65002';
const site = (process.env.HOSTINGER_SITE || '').replace(/^https?:\/\//, '').replace(/\/+$/, '');
const dir = process.env.HOSTINGER_PATH || `domains/${site}/public_html`;
const key = process.env.HOSTINGER_KEY || path.join(homedir(), '.ssh', 'artizia_hostinger');
const zip = path.join(root, 'dist', 'hostinger', 'artizia-hostinger-update.zip');

const stop = (msg) => { console.error(`\n✘ ${msg}`); process.exit(1); };
if (!target || !site) stop('Live website not set up: add HOSTINGER_SSH and HOSTINGER_SITE to .env (see the top of scripts/deploy-hostinger.mjs).');
if (!/^[\w.-]+@[\w.-]+$/.test(target)) stop(`HOSTINGER_SSH should look like u123456789@145.223.10.20 (got "${target}").`);
if (!/^\d+$/.test(port)) stop('HOSTINGER_PORT should be a number, e.g. 65002.');
if (!/^[\w.-]+$/.test(site)) stop(`HOSTINGER_SITE should be the address only, e.g. your-site.hostingersite.com (got "${site}").`);
if (!/^[\w./-]+$/.test(dir) || dir.split('/').includes('..')) stop(`HOSTINGER_PATH looks wrong: "${dir}".`);
if (!existsSync(key)) stop(`SSH key not found: ${key}`);

const sshOpts = ['-i', key, '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=20'];
const ssh = (script) => execFileSync('ssh', [...sshOpts, '-p', port, target, 'bash -s'], { input: script, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'] });

// 1. build
if (!process.argv.includes('--no-build')) {
  console.log('\n• Building the Hostinger version…');
  execFileSync('npm', ['run', '-s', 'build:hostinger'], { cwd: root, stdio: 'inherit', shell: true });
}
if (!existsSync(zip)) stop(`Package not found: ${zip} (run npm run build:hostinger).`);

// 2. the package must never carry data that would replace the live site's own
const names = Object.keys(unzipSync(readFileSync(zip)));
const unsafe = names.filter((n) => /(^|\/)config\.php$|\.db(-wal|-shm)?$|^artizia-private\/data\/(?!(index\.html|\.htaccess|backups\/index\.html)$)|^uploads\/(?!(index\.html|\.htaccess)$)/.test(n));
if (unsafe.length) stop(`The update package contains live-data files, not sending it: ${unsafe.slice(0, 5).join(', ')}`);
if (!names.includes('index.html') || !names.includes('api/index.php')) stop('The update package looks incomplete.');

// 3. the folder on the server must hold an installed Artizia site
console.log(`\n• Connecting to ${target} (port ${port})…`);
let check;
try {
  check = ssh(`cd ${dir} 2>/dev/null || { echo NO_DIR; exit 0; }
test -f artizia-private/config.php && echo HAS_CONFIG
test -f artizia-private/data/artizia.db && echo HAS_DB
command -v unzip >/dev/null && echo HAS_UNZIP
true`);
} catch {
  stop('Could not sign in over SSH. Check in hPanel → Advanced → SSH Access that SSH is enabled and that the key ~/.ssh/artizia_hostinger.pub is added.');
}
if (check.includes('NO_DIR')) stop(`Folder "${dir}" not found on the server. Set HOSTINGER_PATH in .env.`);
if (!check.includes('HAS_CONFIG') || !check.includes('HAS_DB')) {
  stop(`"${dir}" has no installed Artizia site (config.php / database missing). Install it once with the full ZIP (HOW TO INSTALL.txt); after that this command updates it.`);
}

// 4. upload, keep a copy of the database, unpack over the site
const remoteZip = `artizia-update-${Date.now()}.zip`;
console.log(`• Uploading ${(readFileSync(zip).length / 1048576).toFixed(1)} MB…`);
execFileSync('scp', [...sshOpts, '-q', '-P', port, zip, `${target}:${remoteZip}`], { stdio: 'inherit' });
console.log('• Saving a copy of the live database and unpacking…');
const out = ssh(`set -e
Z="$HOME/${remoteZip}"
cd ${dir}
D=artizia-private/data
if command -v sqlite3 >/dev/null; then sqlite3 "$D/artizia.db" ".backup '$D/pre-update.db'"; else cp -p "$D/artizia.db" "$D/pre-update.db"; fi
${check.includes('HAS_UNZIP')
    ? 'unzip -oq "$Z"'
    : `php -r '$z = new ZipArchive(); if ($z->open($argv[1]) !== true || !$z->extractTo(".")) exit(1); $z->close();' "$Z"`}
rm -f "$Z"
echo UNPACKED`);
if (!out.includes('UNPACKED')) stop('Unpacking on the server did not finish.');

// 5. check the live site
console.log('• Checking the live website…');
const base = (process.env.HOSTINGER_URL || `https://${site}`).replace(/\/+$/, '');
const health = await fetch(`${base}/api/health`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
if (!health?.ok) stop(`${base}/api/health did not answer "ok". Open it in the browser to see why. (The old database is saved as ${dir}/artizia-private/data/pre-update.db.)`);
const blocked = await fetch(`${base}/artizia-private/data/artizia.db`, { method: 'HEAD', redirect: 'manual' }).then((r) => r.status).catch(() => 0);
if (blocked === 200) stop(`WARNING: ${base}/artizia-private/data/artizia.db can be downloaded. Ask Hostinger support to enable .htaccess.`);
const localJs = readFileSync(path.join(root, 'dist', 'hostinger', 'public_html', 'index.html'), 'utf8').match(/assets\/index-[\w-]+\.js/)?.[0];
const liveHtml = await fetch(`${base}/?v=${Date.now()}`, { cache: 'no-store' }).then((r) => r.text()).catch(() => '');
const same = localJs && liveHtml.includes(localJs);

console.log(`\n✔ Live website updated: ${base}/`);
console.log(same ? '  The site now serves this version. Press Ctrl+F5 once in your browser.' : '  Uploaded, but the page still looks like the old version (server cache). Press Ctrl+F5, or clear the cache in hPanel.');
