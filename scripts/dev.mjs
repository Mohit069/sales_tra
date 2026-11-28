// Runs the API server and the Vite dev server together.
import { spawn } from 'node:child_process';

const procs = [
  ['api', 'npm', ['run', 'dev:server']],
  ['web', 'npm', ['run', 'dev:web']],
].map(([name, cmd, args]) => {
  const p = spawn(cmd, args, { shell: true, stdio: ['inherit', 'pipe', 'pipe'], env: process.env });
  const tag = name === 'api' ? '\x1b[33m[api]\x1b[0m ' : '\x1b[36m[web]\x1b[0m ';
  const pipe = (s) => s.on('data', (d) => String(d).split(/\r?\n/).filter(Boolean).forEach((l) => console.log(tag + l)));
  pipe(p.stdout); pipe(p.stderr);
  p.on('exit', (code) => { console.log(`${tag}exited (${code})`); procs.forEach((q) => q.kill()); process.exit(code ?? 0); });
  return p;
});
process.on('SIGINT', () => { procs.forEach((p) => p.kill()); process.exit(0); });
