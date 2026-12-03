import { describe, expect, it } from 'vitest';
import { assertCatalogue, assertEdgeProfiles, availableFinishes, availableThicknesses } from '../../shared/catalogue';
import { countryFromLocale, toE164 } from '../../shared/countries';
import { collectFileRefs } from '../../shared/files';
import { cutoutWarnings } from '../../shared/geometry';
import { buildSubmissionRecord, specSections } from '../../shared/spec';
import {
  areaSqm, conversionHint, convertMeasurement, formatFeetInches, formatForTeam, measurementToMm, parseInches,
} from '../../shared/units';
import { issuesForStep, validateForm } from '../../shared/validation';
import { toWinAnsi } from '../../server/services/pdf';
import { generateReference, REFERENCE_RE } from '../../server/services/reference';
import { detectFileType, safeFileName } from '../../server/services/uploads';
import { ctx, EDGE_PROFILES, SAMPLE_CATALOGUE, TINY_JPG, TINY_PDF, TINY_PNG, validForm } from '../helpers';

describe('unit conversion', () => {
  it('converts every supported unit to millimetres', () => {
    expect(measurementToMm({ main: '3000', inches: '' }, 'mm')).toEqual({ ok: true, mm: 3000 });
    expect(measurementToMm({ main: '3.05', inches: '' }, 'm')).toEqual({ ok: true, mm: 3050 });
    expect(measurementToMm({ main: '3,05', inches: '' }, 'm')).toEqual({ ok: true, mm: 3050 });
    const ftin = measurementToMm({ main: '9', inches: '10 1/2' }, 'ftin');
    expect(ftin.ok && Math.abs(ftin.mm - (9 * 304.8 + 10.5 * 25.4))).toBeLessThan(1e-9);
    expect(measurementToMm({ main: '', inches: '35' }, 'ftin')).toEqual({ ok: true, mm: 35 * 25.4 });
  });

  it('parses decimal, fractional and mixed inches', () => {
    expect(parseInches('10.5')).toBe(10.5);
    expect(parseInches('1/2')).toBe(0.5);
    expect(parseInches('10 3/4')).toBe(10.75);
    expect(parseInches('10-3/4')).toBe(10.75);
    expect(parseInches('7"')).toBe(7);
    expect(parseInches('abc')).toBeNull();
    expect(parseInches('1/0')).toBeNull();
  });

  it('rejects malformed numbers instead of guessing', () => {
    expect(measurementToMm({ main: '30o0', inches: '' }, 'mm')).toEqual({ ok: false, reason: 'invalid' });
    expect(measurementToMm({ main: '1.2.3', inches: '' }, 'm')).toEqual({ ok: false, reason: 'invalid' });
    expect(measurementToMm({ main: '', inches: '' }, 'mm')).toEqual({ ok: false, reason: 'empty' });
  });

  it('formats conversions for the client and the team without altering the entry', () => {
    expect(formatFeetInches(3000)).toBe('9 ft 10 1/8 in');
    expect(conversionHint({ main: '3000', inches: '' }, 'mm')).toBe('≈ 9 ft 10 1/8 in');
    expect(conversionHint({ main: '9', inches: '10' }, 'ftin')).toBe('= 2,997.2 mm');
    expect(formatForTeam({ main: '9', inches: '10' }, 'ftin')).toBe('9 ft 10 in (2,997.2 mm)');
    expect(formatForTeam({ main: '3000', inches: '' }, 'mm')).toBe('3,000 mm');
  });

  it('converts explicitly between units on request', () => {
    expect(convertMeasurement({ main: '3000', inches: '' }, 'mm', 'm')).toEqual({ main: '3', inches: '' });
    expect(convertMeasurement({ main: '3000', inches: '' }, 'mm', 'ftin')).toEqual({ main: '9', inches: '10 1/8' });
    expect(convertMeasurement({ main: '2', inches: '6' }, 'ftin', 'mm')).toEqual({ main: '762', inches: '' });
  });

  it('computes approximate area', () => {
    expect(areaSqm(3000, 600, 1)).toBeCloseTo(1.8);
    expect(areaSqm(3000, 600, 2)).toBeCloseTo(3.6);
    expect(areaSqm(null, 600)).toBeNull();
  });
});

describe('phone numbers & locale', () => {
  it('builds E.164 numbers and rejects junk', () => {
    expect(toE164('IN', '98765 43210')).toBe('+919876543210');
    expect(toE164('GB', '07700 900123')).toBe('+447700900123');
    expect(toE164('IN', 'call me')).toBeNull();
    expect(toE164('', '9876543210')).toBeNull();
  });
  it('guesses the country from the browser locale', () => {
    expect(countryFromLocale('en-IN')).toBe('IN');
    expect(countryFromLocale('en')).toBe('');
  });
});

describe('validation', () => {
  it('accepts a complete form', () => {
    expect(validateForm(validForm(), ctx())).toEqual([]);
  });

  it('reports each missing required field on the right step', () => {
    const f = validForm();
    f.contact.fullName = '';
    f.contact.email = 'not-an-email';
    f.contact.mobile.number = '';
    f.project.pieceCount = '';
    f.surface.productName = '';
    f.dimensions.unit = '';
    f.thickness.choice = '';
    f.edge.profileId = '';
    f.confirmAccuracy = false;
    const issues = validateForm(f, ctx());
    const paths = issues.map((i) => i.path);
    expect(paths).toEqual(expect.arrayContaining([
      'contact.fullName', 'contact.email', 'contact.mobile', 'project.pieceCount', 'surface.productName',
      'dimensions.unit', 'thickness.choice', 'edge.profileId', 'confirmAccuracy',
    ]));
    expect(issuesForStep(issues, 'contact').map((i) => i.path).sort()).toEqual(['contact.email', 'contact.fullName', 'contact.mobile']);
  });

  it('requires the cutout question to be answered', () => {
    const f = validForm();
    f.cutouts = { noneRequired: null, selectedTypes: [], items: [] };
    expect(validateForm(f, ctx()).map((i) => i.path)).toContain('cutouts.noneRequired');
    f.cutouts.noneRequired = true;
    expect(validateForm(f, ctx())).toEqual([]);
  });

  it('captures cutout size and position separately, with diameter for circles', () => {
    const f = validForm();
    f.cutouts.items[0].x = { main: '', inches: '' };
    f.cutouts.items[1].shape = 'circular';
    const paths = validateForm(f, ctx()).map((i) => i.path);
    expect(paths).toContain('cutouts.items.0.x');
    expect(paths).toContain('cutouts.items.1.diameter');
    expect(paths).not.toContain('cutouts.items.1.length');
  });

  it('needs a drawing or notes when the position is "as shown in drawing"', () => {
    const f = validForm();
    f.cutouts.items[0].reference = 'drawing';
    f.cutouts.items[0].x = { main: '', inches: '' };
    f.cutouts.items[0].notes = '';
    expect(validateForm(f, ctx()).map((i) => i.path)).toEqual(['cutouts.items.0.drawingFiles']);
  });

  it('requires a piece for each cutout when there are several pieces', () => {
    const f = validForm();
    f.cutouts.items[0].pieceId = '';
    expect(validateForm(f, ctx()).map((i) => i.path)).toEqual(['cutouts.items.0.pieceId']);
  });

  it('only accepts thicknesses offered for the selected product', () => {
    const f = validForm();
    f.surface.productId = 'sample-001';
    f.surface.productName = 'Sample Surface One';
    f.surface.finish = 'finish-a';
    f.thickness.choice = '15';
    expect(validateForm(f, ctx(SAMPLE_CATALOGUE)).map((i) => i.path)).toEqual(['thickness.choice']);
    f.thickness.choice = '20';
    expect(validateForm(f, ctx(SAMPLE_CATALOGUE))).toEqual([]);
  });

  it('rejects disabled or unknown edge profiles', () => {
    const f = validForm();
    f.edge.profileId = 'profile-18';
    expect(validateForm(f, ctx()).map((i) => i.path)).toEqual(['edge.profileId']);
    f.edge.profileId = 'help';
    expect(validateForm(f, ctx())).toEqual([]);
  });

  it('requires a drawing or notes for non-rectangular pieces', () => {
    const f = validForm();
    f.dimensions.pieces[1].shape = 'l-shape';
    f.dimensions.pieces[1].length = { main: '', inches: '' };
    expect(validateForm(f, ctx()).map((i) => i.path)).toEqual(['dimensions.pieces.1.drawingFiles']);
    f.dimensions.pieces[1].notes = 'A=2400, B=600, C=1800, D=600';
    expect(validateForm(f, ctx())).toEqual([]);
  });

  it('checks attached file metadata', () => {
    const f = validForm();
    f.fabrication.drawingFiles = [{ id: 'f_1', name: 'plan.docx', size: 1000, type: 'application/msword' }];
    expect(validateForm(f, ctx()).map((i) => i.path)).toEqual(['fabrication.drawingFiles']);
  });
});

describe('cutout position checks', () => {
  it('warns when a cutout would extend past the countertop', () => {
    const f = validForm();
    const sink = { ...f.cutouts.items[0], x: { main: '200', inches: '' } }; // centre 200, length 800 → left edge −200
    expect(cutoutWarnings(sink, f.dimensions.pieces[0], 'mm')).toEqual(['With these numbers the cutout would extend past the left edge.']);
    expect(cutoutWarnings(f.cutouts.items[0], f.dimensions.pieces[0], 'mm')).toEqual([]);
  });
});

describe('submission record & spec sections', () => {
  it('produces separate records for every piece and cutout with mm values', () => {
    const r = buildSubmissionRecord(validForm(), { catalogue: SAMPLE_CATALOGUE, edgeProfiles: EDGE_PROFILES, reference: 'ART-261102-ABCDE', submittedAt: '2026-11-02T10:00:00.000Z' });
    expect(r.dimensions.pieces).toHaveLength(2);
    expect(r.dimensions.pieces[0]).toMatchObject({ name: 'Main Kitchen Counter', length: { mm: 3000 }, width: { mm: 600 }, areaSqm: 1.8 });
    expect(r.dimensions.totalAreaSqm).toBeCloseTo(3.42);
    expect(r.cutouts.items).toHaveLength(2);
    expect(r.cutouts.items[0]).toMatchObject({ typeLabel: 'Sink', pieceName: 'Main Kitchen Counter', reference: 'centre', x: { mm: 900 }, y: { mm: 300 }, length: { mm: 800 }, width: { mm: 450 } });
    expect(r.cutouts.items[1]).toMatchObject({ reference: 'front-left', referenceLabel: 'Front-left corner of cutout' });
    expect(r.edgeProfile).toMatchObject({ id: 'ogee', name: 'Ogee' });
    expect(r.thickness).toMatchObject({ choice: 'custom', mm: 20 });
    expect(r.client.mobile.e164).toBe('+919876543210');
    expect(r.client.whatsapp?.display).toContain('same as mobile');
  });

  it('builds readable sections for the review screen, email and PDF', () => {
    const r = buildSubmissionRecord(validForm(), { catalogue: SAMPLE_CATALOGUE, edgeProfiles: EDGE_PROFILES, reference: 'ART-261102-ABCDE', submittedAt: '2026-11-02T10:00:00.000Z' });
    const sections = specSections(r, { timeZone: 'Asia/Kolkata' });
    expect(sections.map((s) => s.id)).toEqual(['submission', 'client', 'project', 'product', 'dimensions', 'cutouts', 'thickness', 'edge', 'fabrication', 'files']);
    const submitted = sections[0].rows.find(([l]) => l === 'Submitted')![1];
    expect(submitted).toMatch(/2 Nov 2026, 15:30/);
    const cut = sections.find((s) => s.id === 'cutouts')!.tables[0];
    expect(cut.rows[0]).toEqual(['1', 'Sink', 'Main Kitchen Counter', '1', 'Rectangular', '800 mm × 450 mm', 'Centre of cutout', '900 mm', '300 mm']);
  });

  it('excludes files from hidden sections', () => {
    const f = validForm();
    f.dimensions.pieces[0].drawingFiles = [{ id: 'f_hidden', name: 'old.pdf', size: 10, type: 'application/pdf' }];
    f.fabrication.drawingFiles = [{ id: 'f_plan', name: 'plan.pdf', size: 10, type: 'application/pdf' }];
    expect(collectFileRefs(f).map((c) => c.ref.id)).toEqual(['f_plan']);
  });
});

describe('configuration files', () => {
  it('validates the shipped edge profiles and catalogue', () => {
    const profiles = assertEdgeProfiles(EDGE_PROFILES);
    expect(profiles.filter((p) => p.enabled)).toHaveLength(17);
    expect(profiles.find((p) => p.id === 'profile-18')?.enabled).toBe(false);
    expect(assertCatalogue(SAMPLE_CATALOGUE).products).toHaveLength(3);
    expect(() => assertCatalogue({ finishes: [], products: [{ id: 'x', name: 'X', finishes: ['missing'] }] })).toThrow(/finish id/);
  });
  it('falls back to global finishes and thicknesses', () => {
    expect(availableThicknesses(SAMPLE_CATALOGUE, 'sample-001')).toEqual([20, 30]);
    expect(availableThicknesses(SAMPLE_CATALOGUE, 'sample-002')).toEqual([15, 20, 30]);
    expect(availableFinishes(SAMPLE_CATALOGUE, 'sample-002').map((f) => f.id)).toEqual(['finish-a']);
    expect(availableThicknesses(SAMPLE_CATALOGUE, 'sample-003')).toEqual([15, 20, 30]); // inactive → ignored
  });
});

describe('server helpers', () => {
  it('generates readable unique reference numbers', () => {
    const ref = generateReference(new Date('2026-11-02T10:00:00Z'));
    expect(ref).toMatch(REFERENCE_RE);
    expect(ref.startsWith('ART-261102-')).toBe(true);
    const many = new Set(Array.from({ length: 500 }, () => generateReference()));
    expect(many.size).toBeGreaterThan(495);
  });
  it('detects real file types from their content', () => {
    expect(detectFileType(TINY_PNG)).toBe('image/png');
    expect(detectFileType(TINY_PDF)).toBe('application/pdf');
    expect(detectFileType(TINY_JPG)).toBe('image/jpeg');
    expect(detectFileType(Buffer.from('<html>'))).toBeNull();
  });
  it('sanitises file names and PDF text', () => {
    expect(safeFileName('../../etc/pass wd?.pdf')).toBe('pass_wd_.pdf');
    expect(safeFileName('Küche Plan.PNG')).toBe('Kuche_Plan.png');
    expect(toWinAnsi('9′ 10″ ≈ 3 m — café')).toBe("9' 10\" ~ 3 m — café");
    expect(toWinAnsi('प्रिया')).toBe('??????');
  });
});
