import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { zip, type Zippable } from 'fflate';
import { requireAdmin } from '../auth';
import { config } from '../config';
import { all, db } from '../db';
import { notFound } from '../http';
import { sendCsv } from './insights';
import { todayISO } from '../../shared/format';

export const backupRouter = Router();

/** Consistent snapshot of the live database (safe while the app is running). */
async function snapshot(dest: string) {
  await fsp.rm(dest, { force: true });
  db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
}

backupRouter.get('/backup/database', requireAdmin, async (_req, res) => {
  const tmp = path.join(config.backupsDir, `download-${Date.now()}.db`);
  await snapshot(tmp);
  res.download(tmp, `artizia-database-${todayISO()}.db`, () => fs.rm(tmp, { force: true }, () => {}));
});

async function walk(dir: string, base = dir, out: string[] = []): Promise<string[]> {
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await walk(p, base, out);
    else out.push(path.relative(base, p));
  }
  return out;
}

/** Full backup: database + every uploaded image, as one .zip. */
backupRouter.get('/backup/full', requireAdmin, async (_req, res) => {
  const tmp = path.join(config.backupsDir, `full-${Date.now()}.db`);
  await snapshot(tmp);
  const files: Zippable = { 'artizia.db': [new Uint8Array(await fsp.readFile(tmp)), { level: 6 }] };
  for (const rel of await walk(config.uploadsDir)) {
    files[`uploads/${rel.split(path.sep).join('/')}`] = [new Uint8Array(await fsp.readFile(path.join(config.uploadsDir, rel))), { level: 0 }];
  }
  files['README.txt'] = new TextEncoder().encode(
    'Artizia Sales backup\n\nTo restore: stop the app, put artizia.db and the uploads folder into the DATA_DIR\n(replacing the existing ones), then start the app again.\n');
  await fsp.rm(tmp, { force: true });
  zip(files, (err, data) => {
    if (err) { res.status(500).json({ error: 'Could not create the backup' }); return; }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="artizia-full-backup-${todayISO()}.zip"`);
    res.send(Buffer.from(data));
  });
});

backupRouter.get('/backup/list', requireAdmin, async (_req, res) => {
  const names = (await fsp.readdir(config.backupsDir)).filter((n) => /^auto-\d{4}-\d{2}-\d{2}\.db$/.test(n)).sort().reverse();
  const list = await Promise.all(names.map(async (n) => ({ name: n, size: (await fsp.stat(path.join(config.backupsDir, n))).size })));
  res.json(list);
});

backupRouter.get('/backup/auto/:name', requireAdmin, (req, res) => {
  const name = String(req.params.name);
  if (!/^auto-\d{4}-\d{2}-\d{2}\.db$/.test(name)) throw notFound('Backup not found');
  const p = path.join(config.backupsDir, name);
  if (!fs.existsSync(p)) throw notFound('Backup not found');
  res.download(p, `artizia-${name}`);
});

const EXPORTS: Record<string, string> = {
  clients: `SELECT id, name, contact_person, phone, email, billing_address, shipping_address, gstin, state, state_code, country, client_type, notes, created_at FROM clients ORDER BY name`,
  products: `SELECT p.id, p.name, p.code, c.name AS collection, p.colour_family, p.finishes, p.thicknesses, p.slab_size, p.hsn_code, p.default_price,
    p.default_unit, p.availability, p.active, p.archived, p.source FROM products p LEFT JOIN collections c ON c.id = p.collection_id ORDER BY p.sort_order`,
  documents: `SELECT d.id, d.type, d.number, d.status, d.issue_date, d.valid_until, d.due_date, json_extract(d.client,'$.name') AS client,
    json_extract(d.client,'$.gstin') AS client_gstin, d.reference, d.place_of_supply, d.treatment, d.currency, d.subtotal, d.taxable_total,
    d.tax_total, d.grand_total, d.amount_paid, ROUND(d.grand_total - d.amount_paid, 2) AS balance, src.number AS source_proforma,
    u.name AS salesperson, d.created_at FROM documents d LEFT JOIN documents src ON src.id = d.source_document_id
    LEFT JOIN users u ON u.id = d.salesperson_id ORDER BY d.id`,
  items: `SELECT d.number AS document, d.type, d.issue_date, i.position + 1 AS line, i.name AS product, i.code, i.collection, i.size, i.thickness,
    i.finish, i.hsn_code, i.quantity, i.unit, i.rate, i.discount_type, i.discount_value, i.tax_rate, i.net AS amount, i.tax, i.total, i.note
    FROM document_items i JOIN documents d ON d.id = i.document_id ORDER BY d.id, i.position`,
  payments: `SELECT d.number AS invoice, json_extract(d.client,'$.name') AS client, p.date, p.amount, p.method, p.reference, p.note, p.created_at
    FROM payments p JOIN documents d ON d.id = p.document_id ORDER BY p.date`,
};

backupRouter.get('/export/:entity', requireAdmin, (req, res) => {
  const entity = String(req.params.entity).replace(/\.csv$/, '');
  const sql = EXPORTS[entity];
  if (!sql) throw notFound('Unknown export');
  sendCsv(res, `artizia-${entity}-${todayISO()}.csv`, all(sql));
});

/** Daily automatic snapshot into DATA_DIR/backups, keeping BACKUP_KEEP_DAYS days. */
export function scheduleBackups() {
  const tick = async () => {
    try {
      const name = `auto-${todayISO()}.db`;
      const dest = path.join(config.backupsDir, name);
      if (!fs.existsSync(dest)) {
        await snapshot(dest);
        console.log(`[backup] saved ${name}`);
      }
      const keep = Math.max(1, config.backupKeepDays);
      const autos = (await fsp.readdir(config.backupsDir)).filter((n) => /^auto-\d{4}-\d{2}-\d{2}\.db$/.test(n)).sort().reverse();
      for (const old of autos.slice(keep)) await fsp.rm(path.join(config.backupsDir, old), { force: true });
      for (const stray of (await fsp.readdir(config.backupsDir)).filter((n) => /^(download|full)-\d+\.db$/.test(n))) {
        const st = await fsp.stat(path.join(config.backupsDir, stray));
        if (Date.now() - st.mtimeMs > 3600_000) await fsp.rm(path.join(config.backupsDir, stray), { force: true });
      }
    } catch (e) {
      console.error('[backup] failed', e);
    }
  };
  setTimeout(tick, 15_000).unref();
  setInterval(tick, 3600_000).unref();
}
