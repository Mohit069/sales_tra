// One-command GitHub sync for this project (repo: https://github.com/Mohit069/sales_tra)
//   npm run pull                      → get the latest code from GitHub
//   npm run push                      → save all changes and send them to GitHub
//   npm run push -- "what changed"    → same, with your own message
// Never sends the database, photos, backups, .env or ZIPs (see .gitignore).
// When the live website is set up in .env (HOSTINGER_SSH, HOSTINGER_SITE), `push` also
// updates it straight away (scripts/deploy-hostinger.mjs; keeps the website's own data).
import { execFileSync } from 'node:child_process';

try { process.loadEnvFile('.env'); } catch { /* no .env */ }

const [mode, ...words] = process.argv.slice(2);
const git = (...args) => execFileSync('git', args, { stdio: 'inherit' });
const out = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const branch = out('rev-parse', '--abbrev-ref', 'HEAD');

function pull() {
  console.log(`\n⇣ Getting the latest from GitHub (${branch})…`);
  git('pull', '--rebase', '--autostash', 'origin', branch);
}

try {
  if (mode === 'pull') {
    pull();
    console.log('\n✔ Up to date. If package.json changed, run: npm install');
  } else if (mode === 'push') {
    git('add', '-A');
    if (out('status', '--porcelain')) {
      const stamp = new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
      git('commit', '-m', words.join(' ').trim() || `Update ${stamp}`);
    } else {
      console.log('No new changes to save.');
    }
    pull(); // include anything pushed from another computer first
    console.log('\n⇡ Sending to GitHub…');
    git('push', '-u', 'origin', branch);
    console.log('\n✔ Pushed to GitHub.');
    if (process.env.HOSTINGER_SSH && process.env.HOSTINGER_SITE) {
      console.log('\n⇡ Updating the live website…');
      try {
        execFileSync(process.execPath, ['scripts/deploy-hostinger.mjs'], { stdio: 'inherit' });
      } catch {
        console.error('\n✘ GitHub has the new code, but the live website was not updated (see above). Fix it, then run: npm run deploy');
        process.exit(1);
      }
    }
  } else {
    console.log('Use: npm run pull   or   npm run push -- "message"');
    process.exit(1);
  }
} catch {
  console.error('\n✘ Git stopped. Read the message above (e.g. sign in to GitHub, or fix a merge conflict and run it again).');
  process.exit(1);
}
