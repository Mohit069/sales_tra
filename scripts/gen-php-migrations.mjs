// Writes php/artizia-private/lib/migrations.php from server/migrations.ts so both servers share one schema.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'server', 'migrations.ts'), 'utf8');
const blocks = [...src.matchAll(/`([\s\S]*?)`/g)].map((m) => m[1]);
if (!blocks.length) throw new Error('no migrations found');
for (const b of blocks) if (b.includes('SQL;')) throw new Error('migration text clashes with the heredoc marker');

const php = `<?php
/* GENERATED from server/migrations.ts by scripts/gen-php-migrations.mjs — do not edit by hand. */
return [
${blocks.map((b, i) => `    /* v${i + 1} */ <<<'SQL'\n${b.trim()}\nSQL,`).join('\n')}
];
`;
const out = path.join(root, 'php', 'artizia-private', 'lib', 'migrations.php');
fs.writeFileSync(out, php);
console.log(`[php] ${blocks.length} migrations → ${path.relative(root, out)}`);
