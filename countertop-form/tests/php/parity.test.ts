/**
 * Parity test: the PHP edition (php/private/lib) must give exactly the same answers as the
 * TypeScript code it mirrors. Hundreds of generated submissions (valid, invalid and malformed)
 * are run through both, and the shape check, validation issues, structured record, readable
 * sections, unit conversions and date formatting are compared field by field.
 * Skipped when PHP is not installed.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { submissionPayloadSchema } from '../../shared/schema';
import { buildSubmissionRecord, formatDateOnly, formatDateTime, specSections } from '../../shared/spec';
import type { Catalogue, FormData } from '../../shared/types';
import { formatArea, formatFeetInches, formatForTeam, formatMm, measurementToMm, parseInches } from '../../shared/units';
import { validateForm } from '../../shared/validation';
import { DEFAULT_UPLOAD_LIMITS } from '../../shared/files';
import { renderEmailHtml, renderEmailText } from '../../server/services/specHtml';
import { EDGE_PROFILES, EMPTY_CATALOGUE, SAMPLE_CATALOGUE } from '../helpers';
import { validForm } from '../fixtures/forms';
import realCatalogue from '../../config/catalogue.json';

const ROOT = path.resolve(__dirname, '../..');
const PHP = process.env.PHP_BIN || 'php';
const hasPhp = spawnSync(PHP, ['-v']).status === 0;

const CATALOGUES: Record<string, Catalogue> = { empty: EMPTY_CATALOGUE, real: realCatalogue as Catalogue, sample: SAMPLE_CATALOGUE };
const NOW = Date.parse('2026-11-02T10:00:00Z');

// ------------------------------------------------------------------ deterministic random values
function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(20261203);
const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

const NUMBERS = ['', '0', '1', '12', '600', '3000', '2997.4', '1,5', '.5', ',5', '20000', '20001', '19999.99', '-5', 'abc', ' 900 ', '1e3', '0x10', '00012', '7.', '1 000', '３００', ' 450 ', '99999999999999999999', '0.0001'];
const INCHES = ['', '0', '10', '10.5', '1/2', '10 1/2', '10-1/2', '3/0', '7"', '7″', '11 15/16', '1 /2', '0/4', 'x', '12  3/8', '3/4"'];
const UNITS = ['mm', 'm', 'ftin', ''] as const;
const PHONES = ['98765 43210', '+91 98765 43210', '0098765', '12345', '1234567890123456', '(022) 555-0101', '', '   ', '987.654.3210', '0'];
const COUNTRIES = ['IN', 'in', 'GB', 'US', 'AE', 'XX', '', 'ZW', 'AX'];
const EMAILS = ['priya@example.com', 'a@b.co', 'a@b.c', 'bad', ' spaced@example.com ', 'two@@example.com', 'name@domain.toolong', 'x y@example.com', 'é@exämple.com'];
const DATES = ['', '2026-12-15', '2026-11-01', '2026-10-31', '2026-02-30', '2026-04-31', '2026-13-01', '2026-00-10', '2026-01-00', '2026-01-32', '15/12/2026', '2027-02-29', '2028-02-29', '0001-01-01', '9999-12-31'];
const TEXT = ['', ' ', 'Notes', '  leading and trailing  ', 'Line one\nLine two', 'Ünïcödé — “quotes” ‘x’ & <b>tags</b>', ' nbsp ', '﻿bom', 'Emoji 🙂 here', '中文测试', 'हिन्दी नाम'];
const PROFILE_IDS = ['ogee', 'eased', 'help', '', 'profile-18', 'nope', 'waterfall', 'full-bullnose'];
const THICKNESS = [['', ''], ['custom', '20'], ['custom', '18,5'], ['custom', ''], ['custom', '301'], ['custom', 'x'], ['unsure', ''], ['20', ''], ['30', ''], ['15', ''], ['12', ''], [' 20', ''], ['20.0', ''], ['0x14', '']] as const;
const TZ = ['UTC', 'Asia/Kolkata', 'Europe/London', 'America/New_York', 'Asia/Dubai', 'Australia/Sydney', 'Asia/Kathmandu', 'Europe/Paris', 'Etc/GMT+3', ''];

function meas(unit: string) {
  return unit === 'ftin' ? { main: pick(NUMBERS), inches: pick(INCHES) } : { main: pick(NUMBERS), inches: rand() < 0.1 ? pick(INCHES) : '' };
}

/** A random mutation of the valid form. */
function mutate(form: FormData, catalogueName: string): void {
  const n = 1 + Math.floor(rand() * 6);
  for (let k = 0; k < n; k++) {
    const r = Math.floor(rand() * 34);
    const piece = form.dimensions.pieces[0];
    const cut = form.cutouts.items[0];
    switch (r) {
      case 0: form.dimensions.unit = pick(UNITS); break;
      case 1: if (piece) piece.length = meas(form.dimensions.unit); break;
      case 2: if (piece) piece.width = meas(form.dimensions.unit); break;
      case 3: if (piece) piece.shape = pick(['rectangular', 'l-shape', 'u-shape', 'irregular'] as const); break;
      case 4: if (piece) piece.quantity = pick(['1', '0', '2', '100', '101', 'x', ' 3 ', '']); break;
      case 5: form.contact.mobile = { country: pick(COUNTRIES), number: pick(PHONES) }; break;
      case 6: form.contact.whatsappSameAsMobile = rand() < 0.5; form.contact.whatsapp = { country: pick(COUNTRIES), number: pick(PHONES) }; break;
      case 7: form.contact.email = pick(EMAILS); break;
      case 8: form.project.installDate = pick(DATES); break;
      case 9: form.project.pieceCount = pick(['1', '2', '0', '100', '101', '', ' 5 ', '2.5', 'x']); break;
      case 10: [form.thickness.choice, form.thickness.customValue] = pick(THICKNESS) as unknown as [string, string]; break;
      case 11: form.edge.profileId = pick(PROFILE_IDS); break;
      case 12: if (cut) cut.shape = pick(['rectangular', 'circular', 'oval', 'custom'] as const); break;
      case 13: if (cut) { cut.diameter = meas(form.dimensions.unit); cut.length = meas(form.dimensions.unit); } break;
      case 14: if (cut) { cut.x = meas(form.dimensions.unit); cut.y = meas(form.dimensions.unit); } break;
      case 15: if (cut) cut.reference = pick(['centre', 'front-left', 'drawing'] as const); break;
      case 16: if (cut) cut.pieceId = pick(['pc_main', 'pc_island', '', 'missing']); break;
      case 17: form.cutouts.noneRequired = pick([null, true, false]); break;
      case 18: if (cut) { cut.type = pick(['sink', 'hob', 'tap', 'other'] as const); cut.typeOther = pick(TEXT); } break;
      case 19: form.contact.fullName = pick(['Priya Sharma', 'A', ' A ', '', 'Ab', '🙂', 'Zoë']); break;
      case 20: form.contact.role = pick(['architect', 'other', '', 'unknown']); form.contact.roleOther = pick(TEXT); break;
      case 21: form.project.projectType = pick(['residential', 'other', '']); form.project.projectTypeOther = pick(TEXT); break;
      case 22: form.project.applications = pick([[], ['other'], ['kitchen-countertop', 'other'], ['made-up']]); form.project.applicationOther = pick(TEXT); break;
      case 23: form.surface.quantityValue = pick(NUMBERS); form.surface.quantityUnit = pick(['slabs', 'sqft', 'sqm', 'unsure', '']); break;
      case 24: form.surface.slabSelection = pick(['no-preference', 'specific', 'view-first', '']); form.surface.slabReference = pick(TEXT); break;
      case 25:
        if (catalogueName === 'sample') {
          form.surface.productId = pick(['sample-001', 'sample-002', 'sample-003', '', 'zzz']);
          form.surface.finish = pick(['finish-a', 'finish-b', 'unsure', '', 'Custom finish']);
        } else form.surface.finish = pick(['Polished', '', 'unsure']);
        break;
      case 26: form.fabrication.backsplash = pick(['yes', 'no', 'unsure', '']); form.fabrication.backsplashHeight = meas(form.dimensions.unit); break;
      case 27: form.fabrication.finishedEdges = pick(['', '3', '999', '1000', 'x', ' 4 ']); break;
      case 28: form.fabrication.waterfall = pick(['yes', 'no', 'unsure', '']); form.fabrication.waterfallNotes = pick(TEXT); break;
      case 29: {
        const name = pick(['plan.pdf', 'photo.JPG', 'photo.jpeg', 'x.webp', 'virus.exe', 'noext', 'a.png']);
        const type = pick(['application/pdf', 'image/jpeg', 'image/png', '', 'text/plain']);
        const file = { id: `f${Math.floor(rand() * 1e6)}`, name, size: pick([0, 1, 5000, 10 * 1024 * 1024, 10 * 1024 * 1024 + 1]), type };
        pick([form.fabrication.drawingFiles, form.fabrication.templateFiles, form.surface.referenceFiles, form.edge.referenceFiles]).push(file);
        if (piece && rand() < 0.3) piece.drawingFiles.push({ ...file, id: `${file.id}p` });
        if (cut && rand() < 0.3) cut.drawingFiles.push({ ...file, id: `${file.id}c` });
        break;
      }
      case 30: if (piece) { piece.name = pick(TEXT); piece.notes = pick(TEXT); } break;
      case 31: if (cut) cut.notes = pick(TEXT); break;
      case 32: form.dimensions.pieces = rand() < 0.3 ? [] : form.dimensions.pieces.slice(0, 1 + Math.floor(rand() * 2)); break;
      case 33: form.confirmAccuracy = rand() < 0.85; break;
    }
  }
}

/** Malformed payloads for the structural check. */
function malformed(base: FormData): string[] {
  const p = (form: unknown, meta: unknown = { website: '', elapsedMs: 60000 }) => JSON.stringify({ form, meta });
  const f = () => clone(base) as any;
  const out: string[] = ['', 'not json', '[]', '{}', 'null', '{"form":{},"meta":{}}'];
  out.push(p(f(), { website: '', elapsedMs: -1 }));
  out.push(p(f(), { website: 'x'.repeat(501), elapsedMs: 1 }));
  out.push(p(f(), { website: '', elapsedMs: '60000' }));
  out.push(JSON.stringify({ form: f(), meta: { website: '', elapsedMs: 1e400 } }).replace('null', '1e400'));
  let x = f(); delete x.contact.email; out.push(p(x));
  x = f(); x.contact.email = 5; out.push(p(x));
  x = f(); x.contact.fullName = 'x'.repeat(201); out.push(p(x));
  x = f(); x.contact.fullName = '🙂'.repeat(100); out.push(p(x));
  x = f(); x.contact.fullName = '🙂'.repeat(101); out.push(p(x));
  x = f(); x.contact.fullName = '🙂'.repeat(200); out.push(p(x));
  x = f(); x.contact.fullName = '🙂'.repeat(201); out.push(p(x));
  x = f(); x.contact.fullName = 'é'.repeat(101); out.push(p(x));
  x = f(); x.contact.extra = 'dropped'; x.unknownTop = 1; out.push(p(x));
  x = f(); x.dimensions.unit = 'cm'; out.push(p(x));
  x = f(); x.dimensions.pieces = {}; out.push(p(x));
  x = f(); x.dimensions.pieces[0].id = 'bad id!'; out.push(p(x));
  x = f(); x.dimensions.pieces[0].id = 'ok_id\n'; out.push(p(x));
  x = f(); x.cutouts.noneRequired = 'false'; out.push(p(x));
  x = f(); x.cutouts.noneRequired = null; out.push(p(x));
  x = f(); x.cutouts.items[0].reference = 'middle'; out.push(p(x));
  x = f(); x.surface.referenceFiles = [{ id: 'f1', name: 'a.pdf', size: 1.5, type: 'application/pdf' }]; out.push(p(x));
  x = f(); x.surface.referenceFiles = [{ id: 'f1', name: 'a.pdf', size: 2.0, type: 'application/pdf' }]; out.push(p(x));
  x = f(); x.surface.referenceFiles = [{ id: 'f1', name: 'a.pdf', size: 9007199254740993, type: 'application/pdf' }]; out.push(p(x));
  x = f(); x.project.applications = Array(21).fill('other'); out.push(p(x));
  x = f(); x.confirmAccuracy = 1; out.push(p(x));
  x = f(); x.contact.mobile = ['IN', '123']; out.push(p(x));
  x = f(); x.dimensions.pieces = Array(31).fill(x.dimensions.pieces[0]); out.push(p(x));
  out.push(p(f(), { website: '', elapsedMs: 5, extra: true }));
  out.push(`{"form":${JSON.stringify(f())},"meta":{"website":"","elapsedMs":1},"form":${JSON.stringify(f())}}`);
  return out;
}

interface PayloadCase { raw: string; catalogue: string; now: number; reference: string; submittedAt: string; timeZone: string }

function buildCases() {
  const payloads: PayloadCase[] = [];
  const add = (form: unknown, catalogue: string, raw?: string) => payloads.push({
    raw: raw ?? JSON.stringify({ form, meta: { website: '', elapsedMs: 60000 } }),
    catalogue,
    now: NOW,
    reference: `ART-261102-${String(payloads.length).padStart(5, '0').replace(/[ILOU]/g, 'X')}`,
    submittedAt: new Date(NOW + payloads.length * 3_600_000 * 7.3).toISOString(),
    timeZone: pick(TZ),
  });
  const base = validForm();
  add(base, 'empty');
  add(base, 'real');
  for (let i = 0; i < 700; i++) {
    const catalogueName = pick(['empty', 'sample', 'real']);
    const form = clone(base);
    mutate(form, catalogueName);
    add(form, catalogueName);
  }
  // Unit-heavy valid forms, so records with conversions are compared too.
  for (const unit of ['mm', 'm', 'ftin'] as const) {
    for (let i = 0; i < 40; i++) {
      const form = clone(base);
      form.dimensions.unit = unit;
      const v = (mm: number) => unit === 'mm' ? { main: String(mm), inches: '' } : unit === 'm' ? { main: String(mm / 1000).replace('.', pick(['.', ','])), inches: '' }
        : { main: String(Math.floor(mm / 304.8)), inches: pick(['0', '1/2', '10 3/8', '5.25', '11 15/16']) };
      form.dimensions.pieces[0].length = v(1000 + Math.floor(rand() * 4000));
      form.dimensions.pieces[0].width = v(400 + Math.floor(rand() * 600));
      form.dimensions.pieces[1].length = v(800 + Math.floor(rand() * 2000));
      form.dimensions.pieces[1].width = v(400 + Math.floor(rand() * 900));
      form.cutouts.items[0].length = v(300 + Math.floor(rand() * 600));
      form.cutouts.items[0].width = v(300 + Math.floor(rand() * 300));
      form.cutouts.items[0].x = v(Math.floor(rand() * 3000));
      form.cutouts.items[0].y = v(Math.floor(rand() * 700));
      form.cutouts.items[1].x = v(Math.floor(rand() * 3000));
      form.cutouts.items[1].y = v(Math.floor(rand() * 700));
      form.fabrication.backsplashHeight = v(50 + Math.floor(rand() * 200));
      if (rand() < 0.3) { form.cutouts.items[1].shape = 'circular'; form.cutouts.items[1].diameter = v(35); }
      if (rand() < 0.3) form.cutouts.items[0].reference = 'drawing';
      add(form, 'empty');
    }
  }
  for (const raw of malformed(base)) add(null, 'empty', raw);

  const units = [];
  for (const unit of UNITS) for (const main of NUMBERS) for (const inches of unit === 'ftin' ? INCHES : ['']) units.push({ unit, main, inches });

  const dates = [];
  const isos = ['2026-01-05T08:07:00.000Z', '2026-07-15T23:45:00.000Z', '2026-09-09T12:00:00.000Z', '2026-03-29T00:59:59.999Z', '2026-03-29T01:00:00.000Z', '2026-10-25T00:30:00.000Z', '2026-12-31T23:59:59.000Z'];
  for (const tz of TZ) for (const iso of isos) dates.push({ iso, tz, ymd: pick(DATES.filter(Boolean)) });
  return { payloads, units, dates };
}

function tsPayload(c: PayloadCase) {
  let json: unknown;
  try { json = JSON.parse(c.raw); } catch { return { status: 'unreadable' }; }
  const parsed = submissionPayloadSchema.safeParse(json);
  if (!parsed.success) return { status: 'shape' };
  const { form, meta } = parsed.data;
  const ctx = { catalogue: CATALOGUES[c.catalogue], edgeProfiles: EDGE_PROFILES, uploads: DEFAULT_UPLOAD_LIMITS, now: new Date(c.now) };
  const issues = validateForm(form as FormData, ctx);
  const out: Record<string, unknown> = { status: 'ok', form, meta, issues };
  if (!issues.length) {
    const record = buildSubmissionRecord(form as FormData, { catalogue: ctx.catalogue, edgeProfiles: EDGE_PROFILES, reference: c.reference, submittedAt: c.submittedAt });
    out.record = record;
    out.sections = specSections(record, { timeZone: c.timeZone || undefined });
    out.recordJson = JSON.stringify(record);
    const sections = out.sections as ReturnType<typeof specSections>;
    const links = c.reference ? { admin: `https://example.com/admin/submissions/${c.reference}` } : {};
    out.emailHtml = renderEmailHtml(record, sections, links);
    out.emailText = renderEmailText(record, sections, links);
  }
  return out;
}

describe.skipIf(!hasPhp)('PHP edition gives the same answers as the TypeScript code', () => {
  const cases = buildCases();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'artizia-parity-'));
  const inFile = path.join(tmp, 'cases.json');
  const outFile = path.join(tmp, 'out.json');
  fs.writeFileSync(inFile, JSON.stringify(cases));
  execFileSync(PHP, [path.join(ROOT, 'tests/php/parity-runner.php'), inFile, outFile], { stdio: 'inherit', maxBuffer: 1 << 26 });
  const php = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  fs.rmSync(tmp, { recursive: true, force: true });

  it('covers a broad mix of valid, invalid and malformed submissions', () => {
    const ts = cases.payloads.map(tsPayload);
    const tally = (s: string) => ts.filter((r) => r.status === s).length;
    const valid = ts.filter((r) => r.status === 'ok' && !(r.issues as unknown[]).length).length;
    console.log(`[parity] ${cases.payloads.length} payloads: ${valid} valid, ${tally('ok') - valid} with issues, ${tally('shape')} wrong shape, ${tally('unreadable')} unreadable`);
    expect(valid).toBeGreaterThan(100);
    expect(tally('ok') - valid).toBeGreaterThan(300);
  });

  it('submissions: shape check, issues, record and sections match', () => {
    const mismatches: string[] = [];
    cases.payloads.forEach((c, i) => {
      const expected = tsPayload(c);
      const actual = php.payloads[i];
      try {
        expect(actual).toEqual(JSON.parse(JSON.stringify(expected)));
      } catch (err) {
        mismatches.push(`case ${i} (${c.catalogue}, tz ${c.timeZone || 'default'}): ${(err as Error).message.slice(0, 4000)}
RAW: ${c.raw.slice(0, 300)}`);
      }
    });
    if (mismatches.length) console.log(mismatches.slice(0, 6).join('\n\n'));
    expect(mismatches.length).toBe(0);
  });

  it('unit conversions and formatting match', () => {
    const bad: string[] = [];
    cases.units.forEach((u, i) => {
      const m = { main: u.main, inches: u.inches };
      const r = measurementToMm(m, u.unit);
      // Values this large are rejected by validation (max 20,000 mm) and never reach a record;
      // JavaScript switches to exponent notation for them, which is not worth imitating.
      if (r.ok && r.mm >= 1e15) return;
      const expected = {
        mm: r.ok ? r.mm : null,
        team: formatForTeam(m, u.unit),
        inches: parseInches(u.inches),
        fmtMm: r.ok ? formatMm(r.mm) : null,
        fmtFtIn: r.ok ? formatFeetInches(r.mm) : null,
        fmtArea: r.ok ? formatArea(r.mm / 1000) : null,
      };
      if (JSON.stringify(expected) !== JSON.stringify(php.units[i])) bad.push(`${JSON.stringify(u)}\n  ts:  ${JSON.stringify(expected)}\n  php: ${JSON.stringify(php.units[i])}`);
    });
    if (bad.length) console.log(bad.slice(0, 10).join('\n'));
    expect(bad.length).toBe(0);
  });

  it('dates are written the same way', () => {
    const bad: string[] = [];
    cases.dates.forEach((d, i) => {
      const t = new Date(`${d.ymd}T23:59:59Z`).getTime();
      const expected = {
        dateTime: formatDateTime(d.iso, d.tz || undefined),
        dateOnly: Number.isNaN(t) ? d.ymd : formatDateOnly(d.ymd),
        installMs: /^\d{4}-\d{2}-\d{2}$/.test(d.ymd) && !Number.isNaN(t) ? t : null,
      };
      if (JSON.stringify(expected) !== JSON.stringify(php.dates[i])) bad.push(`${JSON.stringify(d)}\n  ts:  ${JSON.stringify(expected)}\n  php: ${JSON.stringify(php.dates[i])}`);
    });
    if (bad.length) console.log(bad.slice(0, 10).join('\n'));
    expect(bad.length).toBe(0);
  });
});
