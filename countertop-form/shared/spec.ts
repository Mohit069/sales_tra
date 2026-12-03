/**
 * Turns raw form data into:
 *  1. a structured SubmissionRecord (stored, sent to webhooks / CRM), and
 *  2. human-readable SpecSections (review screen, email, PDF, admin view).
 * Single source of truth so every channel shows exactly the same information.
 */
import { finishName, findProduct } from './catalogue';
import { countryName, formatPhone, toE164 } from './countries';
import { cutoutWarnings } from './geometry';
import { collectFileRefs, FILE_CATEGORY_LABELS, formatBytes, type FileCategory } from './files';
import {
  APPLICATION_OPTIONS, CONTACT_METHOD_OPTIONS, CUTOUT_REFERENCE_OPTIONS, CUTOUT_SHAPE_OPTIONS,
  CUTOUT_TYPE_SHORT, INSTALLATION_TYPE_OPTIONS, labelFor, PIECE_SHAPE_OPTIONS, PROJECT_TYPE_OPTIONS,
  QUANTITY_UNIT_OPTIONS, ROLE_OPTIONS, SLAB_SELECTION_OPTIONS, STAGE_OPTIONS, YES_NO_UNSURE_OPTIONS,
  type StepId,
} from './options';
import type { Catalogue, EdgeProfile, FormData, Measurement, Unit } from './types';
import {
  areaSqm, formatArea, formatEntered, formatForTeam, isMeasurementEmpty, mmOrNull, round, UNIT_LABELS,
} from './units';

export interface MeasurementRecord {
  entered: string;
  mm: number | null;
  display: string;
}

export interface PieceRecord {
  index: number;
  id: string;
  name: string;
  shape: string;
  shapeLabel: string;
  length: MeasurementRecord | null;
  width: MeasurementRecord | null;
  quantity: number;
  areaSqm: number | null;
  notes: string;
  files: string[];
}

export interface CutoutRecord {
  index: number;
  id: string;
  type: string;
  typeLabel: string;
  pieceIndex: number | null;
  pieceName: string;
  quantity: number;
  shape: string;
  shapeLabel: string;
  length: MeasurementRecord | null;
  width: MeasurementRecord | null;
  diameter: MeasurementRecord | null;
  reference: string;
  referenceLabel: string;
  x: MeasurementRecord | null;
  y: MeasurementRecord | null;
  notes: string;
  warnings: string[];
  files: string[];
}

export interface FileRecord {
  id: string;
  category: FileCategory;
  categoryLabel: string;
  relatedTo: string | null;
  name: string;
  size: number;
  mime: string;
}

export interface SubmissionRecord {
  schemaVersion: 1;
  reference: string | null;
  submittedAt: string | null;
  client: {
    fullName: string;
    company: string;
    role: string;
    mobile: { display: string; e164: string | null };
    whatsapp: { display: string; e164: string | null } | null;
    email: string;
    address: string;
    city: string;
    state: string;
    country: { code: string; name: string };
    preferredContact: string;
  };
  project: {
    projectName: string;
    projectType: string;
    applications: string[];
    stage: string;
    expectedInstallDate: string;
    pieceCount: number | null;
    installationType: string;
    existingMaterial: string;
  };
  product: {
    catalogueId: string | null;
    name: string;
    code: string;
    finish: string;
    slabSelection: string;
    slabReference: string;
    quantity: string;
    preferences: string;
  };
  dimensions: {
    unit: string;
    unitLabel: string;
    pieces: PieceRecord[];
    totalAreaSqm: number | null;
  };
  cutouts: {
    required: boolean;
    items: CutoutRecord[];
  };
  thickness: {
    choice: 'standard' | 'custom' | 'unsure' | '';
    mm: number | null;
    display: string;
    notes: string;
  };
  edgeProfile: {
    id: string;
    name: string;
    path: string | null;
    customRequirement: string;
  };
  fabrication: {
    edgeFinishNotes: string;
    backsplash: string;
    backsplashHeight: MeasurementRecord | null;
    waterfallEdge: string;
    waterfallNotes: string;
    finishedEdges: string;
    drilling: string;
    notches: string;
    instructions: string;
  };
  files: FileRecord[];
}

export interface SpecContext {
  catalogue: Catalogue;
  edgeProfiles: EdgeProfile[];
  reference?: string | null;
  submittedAt?: string | null;
}

const t = (v: string) => v.trim();

function mrec(m: Measurement, unit: Unit | ''): MeasurementRecord | null {
  if (isMeasurementEmpty(m)) return null;
  const mm = mmOrNull(m, unit);
  return { entered: formatEntered(m, unit), mm: mm === null ? null : round(mm, 1), display: formatForTeam(m, unit) };
}

function withOther(options: { value: string; label: string }[], value: string, other: string): string {
  if (!value) return '';
  if (value === 'other') return other.trim() ? `Other — ${other.trim()}` : 'Other';
  return labelFor(options, value);
}

export function pieceLabel(name: string, index: number): string {
  return name.trim() || `Piece ${index + 1}`;
}

export function buildSubmissionRecord(form: FormData, ctx: SpecContext): SubmissionRecord {
  const unit = form.dimensions.unit;
  const c = form.contact;
  const p = form.project;
  const s = form.surface;
  const product = findProduct(ctx.catalogue, s.productId);
  const files = collectFileRefs(form);
  const fileNames = (ids: { name: string }[]) => ids.map((f) => f.name);

  const pieces: PieceRecord[] = form.dimensions.pieces.map((piece, i) => {
    const qty = Number(piece.quantity) || 1;
    const rect = piece.shape === 'rectangular';
    const a = rect ? areaSqm(mmOrNull(piece.length, unit), mmOrNull(piece.width, unit), qty) : null;
    return {
      index: i + 1,
      id: piece.id,
      name: pieceLabel(piece.name, i),
      shape: piece.shape,
      shapeLabel: labelFor(PIECE_SHAPE_OPTIONS, piece.shape),
      length: mrec(piece.length, unit),
      width: mrec(piece.width, unit),
      quantity: qty,
      areaSqm: a === null ? null : round(a, 3),
      notes: t(piece.notes),
      files: rect ? [] : fileNames(piece.drawingFiles),
    };
  });
  const areas = pieces.map((pc) => pc.areaSqm).filter((a): a is number => a !== null);
  const totalArea = areas.length ? round(areas.reduce((x, y) => x + y, 0), 3) : null;

  const cutoutsRequired = form.cutouts.noneRequired === false;
  const cutouts: CutoutRecord[] = cutoutsRequired
    ? form.cutouts.items.map((item, i) => {
        const pieceIdx = form.dimensions.pieces.findIndex((pc) => pc.id === item.pieceId);
        const resolvedIdx = pieceIdx >= 0 ? pieceIdx : form.dimensions.pieces.length === 1 ? 0 : -1;
        const piece = resolvedIdx >= 0 ? form.dimensions.pieces[resolvedIdx] : undefined;
        const circle = item.shape === 'circular';
        const sized = item.shape !== 'custom';
        return {
          index: i + 1,
          id: item.id,
          type: item.type,
          typeLabel: item.type === 'other' && item.typeOther.trim() ? `Other — ${item.typeOther.trim()}` : CUTOUT_TYPE_SHORT[item.type],
          pieceIndex: resolvedIdx >= 0 ? resolvedIdx + 1 : null,
          pieceName: piece ? pieceLabel(piece.name, resolvedIdx) : '',
          quantity: Number(item.quantity) || 1,
          shape: item.shape,
          shapeLabel: labelFor(CUTOUT_SHAPE_OPTIONS, item.shape),
          length: sized && !circle ? mrec(item.length, unit) : null,
          width: sized && !circle ? mrec(item.width, unit) : null,
          diameter: circle ? mrec(item.diameter, unit) : null,
          reference: item.reference,
          referenceLabel: labelFor(CUTOUT_REFERENCE_OPTIONS, item.reference),
          x: mrec(item.x, unit),
          y: mrec(item.y, unit),
          notes: t(item.notes),
          warnings: cutoutWarnings(item, piece, unit),
          files: fileNames(item.drawingFiles),
        };
      })
    : [];

  const th = form.thickness;
  const thicknessChoice: SubmissionRecord['thickness']['choice'] =
    th.choice === 'custom' ? 'custom' : th.choice === 'unsure' ? 'unsure' : th.choice ? 'standard' : '';
  const thicknessMm = thicknessChoice === 'standard' ? Number(th.choice)
    : thicknessChoice === 'custom' ? Number(th.customValue.replace(',', '.')) || null : null;
  const thicknessDisplay = thicknessChoice === 'standard' ? `${th.choice} mm`
    : thicknessChoice === 'custom' ? `Custom requirement — ${th.customValue.trim()} mm`
    : thicknessChoice === 'unsure' ? 'Not sure — please advise' : '';

  const edge = ctx.edgeProfiles.find((e) => e.id === form.edge.profileId);
  const f = form.fabrication;

  let quantity = '';
  if (s.quantityUnit === 'unsure') quantity = 'Not sure — please calculate from dimensions';
  else if (s.quantityValue.trim()) quantity = `${s.quantityValue.trim()} ${labelFor(QUANTITY_UNIT_OPTIONS, s.quantityUnit)}`;

  const whatsapp = c.whatsappSameAsMobile
    ? { display: `${formatPhone(c.mobile.country, c.mobile.number)} (same as mobile)`, e164: toE164(c.mobile.country, c.mobile.number) }
    : c.whatsapp.number.trim()
      ? { display: formatPhone(c.whatsapp.country, c.whatsapp.number), e164: toE164(c.whatsapp.country, c.whatsapp.number) }
      : null;

  return {
    schemaVersion: 1,
    reference: ctx.reference ?? null,
    submittedAt: ctx.submittedAt ?? null,
    client: {
      fullName: t(c.fullName),
      company: t(c.company),
      role: withOther(ROLE_OPTIONS, c.role, c.roleOther),
      mobile: { display: formatPhone(c.mobile.country, c.mobile.number), e164: toE164(c.mobile.country, c.mobile.number) },
      whatsapp,
      email: t(c.email),
      address: t(c.address),
      city: t(c.city),
      state: t(c.state),
      country: { code: c.country, name: countryName(c.country) },
      preferredContact: labelFor(CONTACT_METHOD_OPTIONS, c.preferredContact),
    },
    project: {
      projectName: t(p.projectName),
      projectType: withOther(PROJECT_TYPE_OPTIONS, p.projectType, p.projectTypeOther),
      applications: p.applications.map((a) => withOther(APPLICATION_OPTIONS, a, p.applicationOther)),
      stage: labelFor(STAGE_OPTIONS, p.stage),
      expectedInstallDate: p.installDate,
      pieceCount: Number(p.pieceCount) || null,
      installationType: withOther(INSTALLATION_TYPE_OPTIONS, p.installationType, p.installationTypeOther),
      existingMaterial: p.installationType === 'replacement' ? t(p.existingMaterial) : '',
    },
    product: {
      catalogueId: product ? product.id : null,
      name: t(s.productName),
      code: t(s.productCode),
      finish: finishName(ctx.catalogue, s.finish),
      slabSelection: labelFor(SLAB_SELECTION_OPTIONS, s.slabSelection),
      slabReference: s.slabSelection === 'specific' ? t(s.slabReference) : '',
      quantity,
      preferences: t(s.preferences),
    },
    dimensions: {
      unit,
      unitLabel: unit ? UNIT_LABELS[unit] : '',
      pieces,
      totalAreaSqm: totalArea,
    },
    cutouts: { required: cutoutsRequired, items: cutouts },
    thickness: { choice: thicknessChoice, mm: thicknessMm, display: thicknessDisplay, notes: t(th.notes) },
    edgeProfile: {
      id: form.edge.profileId,
      name: form.edge.profileId === 'help' ? 'Not sure — help me choose' : edge?.name ?? form.edge.profileId,
      path: edge?.path ?? null,
      customRequirement: t(form.edge.customRequirement),
    },
    fabrication: {
      edgeFinishNotes: t(f.edgeFinishNotes),
      backsplash: labelFor(YES_NO_UNSURE_OPTIONS, f.backsplash),
      backsplashHeight: f.backsplash === 'yes' ? mrec(f.backsplashHeight, unit) : null,
      waterfallEdge: labelFor(YES_NO_UNSURE_OPTIONS, f.waterfall),
      waterfallNotes: f.waterfall === 'yes' || f.waterfall === 'unsure' ? t(f.waterfallNotes) : '',
      finishedEdges: t(f.finishedEdges),
      drilling: t(f.drilling),
      notches: t(f.notches),
      instructions: t(f.instructions),
    },
    files: files.map((cf) => ({
      id: cf.ref.id,
      category: cf.category,
      categoryLabel: FILE_CATEGORY_LABELS[cf.category],
      relatedTo: relatedName(form, cf.relatedId),
      name: cf.ref.name,
      size: cf.ref.size,
      mime: cf.ref.type,
    })),
  };
}

function relatedName(form: FormData, id: string | null): string | null {
  if (!id) return null;
  const pi = form.dimensions.pieces.findIndex((p) => p.id === id);
  if (pi >= 0) return pieceLabel(form.dimensions.pieces[pi].name, pi);
  const ci = form.cutouts.items.findIndex((c) => c.id === id);
  if (ci >= 0) return `Cutout ${ci + 1} (${CUTOUT_TYPE_SHORT[form.cutouts.items[ci].type]})`;
  return null;
}

// ---------------------------------------------------------------------------
// Human-readable sections
// ---------------------------------------------------------------------------

export type SpecRow = [label: string, value: string];

export interface SpecTable {
  title: string;
  columns: string[];
  rows: string[][];
  /** Per-row extra lines shown under the row (warnings, notes). */
  footnotes?: string[][];
}

export interface SpecSection {
  id: string;
  step: StepId;
  title: string;
  rows: SpecRow[];
  tables: SpecTable[];
  note?: string;
}

const dash = (v: string | null | undefined) => (v && v.trim() ? v : '—');

function rows(pairs: [string, string | null | undefined][], keepEmpty = false): SpecRow[] {
  return pairs
    .filter(([, v]) => keepEmpty || (v !== null && v !== undefined && v.trim() !== ''))
    .map(([l, v]) => [l, dash(v)]);
}

export function formatDateTime(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  try {
    // Note: dateStyle/timeStyle cannot be combined with timeZoneName, so spell the parts out.
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      timeZone: timeZone || 'UTC', timeZoneName: 'short',
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

export function formatDateOnly(ymd: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const d = new Date(`${ymd}T12:00:00Z`);
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(d);
}

export function specSections(r: SubmissionRecord, opts: { timeZone?: string } = {}): SpecSection[] {
  const sections: SpecSection[] = [];

  if (r.reference) {
    sections.push({
      id: 'submission', step: 'review', title: 'Submission', tables: [],
      rows: rows([
        ['Reference number', r.reference],
        ['Submitted', r.submittedAt ? formatDateTime(r.submittedAt, opts.timeZone) : ''],
      ]),
    });
  }

  sections.push({
    id: 'client', step: 'contact', title: 'Client Information', tables: [],
    rows: rows([
      ['Full name', r.client.fullName],
      ['Company / studio', r.client.company],
      ['Role', r.client.role],
      ['Mobile', r.client.mobile.display],
      ['WhatsApp', r.client.whatsapp?.display],
      ['Email', r.client.email],
      ['Project address', r.client.address],
      ['City', r.client.city],
      ['State / region', r.client.state],
      ['Country', r.client.country.name],
      ['Preferred contact', r.client.preferredContact],
    ]),
  });

  sections.push({
    id: 'project', step: 'project', title: 'Project Details', tables: [],
    rows: rows([
      ['Project name', r.project.projectName],
      ['Project type', r.project.projectType],
      ['Application', r.project.applications.join(', ')],
      ['Project stage', r.project.stage],
      ['Expected installation', r.project.expectedInstallDate ? formatDateOnly(r.project.expectedInstallDate) : ''],
      ['Number of countertop pieces', r.project.pieceCount ? String(r.project.pieceCount) : ''],
      ['New or replacement', r.project.installationType],
      ['Existing countertop material', r.project.existingMaterial],
    ]),
  });

  sections.push({
    id: 'product', step: 'surface', title: 'Product Selection', tables: [],
    rows: rows([
      ['Product / colour', r.product.name],
      ['Product code', r.product.code],
      ['Surface finish', r.product.finish],
      ['Slab selection', r.product.slabSelection],
      ['Slab / batch reference', r.product.slabReference],
      ['Quantity required', r.product.quantity],
      ['Additional preferences', r.product.preferences],
    ]),
  });

  const pieceRows = r.dimensions.pieces.map((pc) => [
    String(pc.index),
    pc.name,
    pc.shapeLabel,
    pc.length?.display ?? '—',
    pc.width?.display ?? '—',
    String(pc.quantity),
    pc.areaSqm !== null ? formatArea(pc.areaSqm) : pc.shape === 'rectangular' ? '—' : 'See drawing',
  ]);
  sections.push({
    id: 'dimensions', step: 'dimensions', title: 'Countertop Pieces & Dimensions',
    rows: rows([
      ['Measurement unit', r.dimensions.unitLabel],
      ['Total approximate area', r.dimensions.totalAreaSqm !== null ? formatArea(r.dimensions.totalAreaSqm) : ''],
    ]),
    tables: [{
      title: 'Pieces',
      columns: ['#', 'Piece / location', 'Shape', 'Length', 'Width / depth', 'Qty', 'Approx. area'],
      rows: pieceRows,
      footnotes: r.dimensions.pieces.map((pc) => [
        ...(pc.notes ? [`Notes: ${pc.notes}`] : []),
        ...(pc.files.length ? [`Drawing: ${pc.files.join(', ')}`] : []),
      ]),
    }],
    note: 'Areas are approximate and do not replace a final site measurement.',
  });

  if (!r.cutouts.required) {
    sections.push({ id: 'cutouts', step: 'cutouts', title: 'Cutouts', tables: [], rows: [['Cutouts', 'No cutouts required']] });
  } else {
    sections.push({
      id: 'cutouts', step: 'cutouts', title: 'Cutout Dimensions & Positions', rows: [],
      tables: [{
        title: 'Cutouts',
        columns: ['#', 'Type', 'Piece', 'Qty', 'Shape', 'Size', 'Reference point', 'X — from left edge', 'Y — from front edge'],
        rows: r.cutouts.items.map((ct) => [
          String(ct.index),
          ct.typeLabel,
          ct.pieceName || '—',
          String(ct.quantity),
          ct.shapeLabel,
          ct.diameter ? `Ø ${ct.diameter.display}` : ct.length || ct.width ? `${ct.length?.display ?? '—'} × ${ct.width?.display ?? '—'}` : 'See drawing / notes',
          ct.referenceLabel,
          ct.x?.display ?? '—',
          ct.y?.display ?? '—',
        ]),
        footnotes: r.cutouts.items.map((ct) => [
          ...(ct.notes ? [`Notes: ${ct.notes}`] : []),
          ...(ct.files.length ? [`Drawing: ${ct.files.join(', ')}`] : []),
          ...ct.warnings.map((w) => `Check: ${w}`),
        ]),
      }],
      note: 'Size (length × width, or diameter) and position (X, Y to the reference point) are recorded separately.',
    });
  }

  sections.push({
    id: 'thickness', step: 'thickness', title: 'Thickness', tables: [],
    rows: rows([['Slab thickness', r.thickness.display], ['Notes', r.thickness.notes]]),
  });

  sections.push({
    id: 'edge', step: 'edge', title: 'Edge Profile', tables: [],
    rows: rows([['Selected edge profile', r.edgeProfile.name], ['Custom edge requirements', r.edgeProfile.customRequirement]]),
  });

  sections.push({
    id: 'fabrication', step: 'fabrication', title: 'Additional Fabrication Requirements', tables: [],
    rows: rows([
      ['Edge finish / special polishing', r.fabrication.edgeFinishNotes],
      ['Backsplash required', r.fabrication.backsplash],
      ['Backsplash height', r.fabrication.backsplashHeight?.display],
      ['Waterfall edge required', r.fabrication.waterfallEdge],
      ['Waterfall details', r.fabrication.waterfallNotes],
      ['Number of finished edges', r.fabrication.finishedEdges],
      ['Tap holes / additional drilling', r.fabrication.drilling],
      ['Special notches, corners or cutouts', r.fabrication.notches],
      ['Additional instructions', r.fabrication.instructions],
    ]),
  });

  sections.push({
    id: 'files', step: 'fabrication', title: 'Uploaded Files', rows: [],
    tables: r.files.length
      ? [{
          title: 'Files',
          columns: ['File', 'Type', 'Related to', 'Size'],
          rows: r.files.map((fl) => [fl.name, fl.categoryLabel, fl.relatedTo ?? '—', formatBytes(fl.size)]),
        }]
      : [],
    note: r.files.length ? undefined : 'No files uploaded.',
  });

  return sections;
}
