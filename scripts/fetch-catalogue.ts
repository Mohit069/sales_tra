/**
 * Downloads the current Artizia catalogue (products + original photos) from
 * artizia.co.in into seed/catalogue/, which the app imports on first start.
 *   npm run fetch-catalogue
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fetchBuffer, fetchRemoteCatalogue } from '../server/services/catalogue-remote';

const out = path.join(process.cwd(), 'seed', 'catalogue');
const imgDir = path.join(out, 'images');
await fs.mkdir(imgDir, { recursive: true });

const cat = await fetchRemoteCatalogue();
console.log(`${cat.products.length} products in ${cat.collections.length} collections`);

let n = 0;
for (const p of cat.products) {
  for (const img of p.images) {
    const ext = path.extname(new URL(img.url).pathname) || '.jpg';
    const file = `${p.slug}-${img.role}${ext}`;
    const dest = path.join(imgDir, file);
    try {
      await fs.access(dest);
    } catch {
      await fs.writeFile(dest, await fetchBuffer(img.url));
      n++;
    }
    img.file = file;
  }
  console.log(`  ${p.collection?.padEnd(11)} ${String(p.code ?? '—').padEnd(5)} ${p.name.padEnd(20)} ${p.slabSize ?? '(no slab size)'}  ${p.images.map((i) => i.role).join(', ')}`);
}
await fs.writeFile(path.join(out, 'catalogue.json'), JSON.stringify(cat, null, 2));
console.log(`\nSaved catalogue.json and ${n} new photos to ${out}`);
