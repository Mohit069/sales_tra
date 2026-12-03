/**
 * Business validation rules — identical on client and server.
 * Each issue carries a dot-path (also used as the DOM id suffix of the field)
 * and the wizard step it belongs to.
 */
import { availableFinishes, availableThicknesses, enabledEdgeProfiles, findProduct } from './catalogue';
import { findCountry, toE164 } from './countries';
import { checkFileAgainstLimits, collectFileRefs } from './files';
import type { StepId } from './options';
import type { Catalogue, EdgeProfile, FormData, Measurement, Unit, UploadLimits } from './types';
import { isMeasurementEmpty, measurementToMm, parseDecimal } from './units';

export interface Issue {
  path: string;
  message: string;
  step: StepId;
}

export interface ValidationContext {
  catalogue: Catalogue;
  edgeProfiles: EdgeProfile[];
  uploads: UploadLimits;
  /** Override "today" in tests. */
  now?: Date;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const INT_RE = /^\d+$/;
const MAX_MM = 20000;

export function isPositiveInt(raw: string, max: number): boolean {
  const t = raw.trim();
  if (!INT_RE.test(t)) return false;
  const n = Number(t);
  return n >= 1 && n <= max;
}

export function validateForm(form: FormData, ctx: ValidationContext): Issue[] {
  const issues: Issue[] = [];
  const add = (step: StepId, path: string, message: string) => issues.push({ step, path, message });
  const unit = form.dimensions.unit;

  /** Validates a measurement; returns mm when valid. */
  const measure = (
    step: StepId,
    path: string,
    m: Measurement,
    label: string,
    opts: { required: boolean; allowZero?: boolean },
  ): number | null => {
    if (isMeasurementEmpty(m)) {
      if (opts.required) add(step, path, `Please enter the ${label}.`);
      return null;
    }
    if (!unit) {
      add(step, path, 'Please choose a measurement unit first.');
      return null;
    }
    const r = measurementToMm(m, unit as Unit);
    if (!r.ok) {
      add(step, path, unit === 'ftin'
        ? `Please enter the ${label} in feet and inches, e.g. 9 ft 10 1/2 in.`
        : `Please enter the ${label} as a number.`);
      return null;
    }
    if (r.mm < 0 || (!opts.allowZero && r.mm === 0)) {
      add(step, path, `The ${label} must be greater than zero.`);
      return null;
    }
    if (r.mm > MAX_MM) {
      add(step, path, `The ${label} looks too large — please check the value and unit.`);
      return null;
    }
    return r.mm;
  };

  // ---------------------------------------------------------------- Contact
  const c = form.contact;
  if (c.fullName.trim().length < 2) add('contact', 'contact.fullName', 'Please enter your full name.');
  if (c.role === 'other' && !c.roleOther.trim()) add('contact', 'contact.roleOther', 'Please tell us your role.');
  if (!c.mobile.number.trim()) {
    add('contact', 'contact.mobile', 'Please enter your mobile number.');
  } else if (!findCountry(c.mobile.country)) {
    add('contact', 'contact.mobile', 'Please choose the country code for your mobile number.');
  } else if (!toE164(c.mobile.country, c.mobile.number)) {
    add('contact', 'contact.mobile', 'Please enter a valid mobile number (digits only, without the country code).');
  }
  if (!c.whatsappSameAsMobile && c.whatsapp.number.trim()) {
    if (!findCountry(c.whatsapp.country) || !toE164(c.whatsapp.country, c.whatsapp.number)) {
      add('contact', 'contact.whatsapp', 'Please enter a valid WhatsApp number, or leave it blank.');
    }
  }
  if (!c.email.trim()) add('contact', 'contact.email', 'Please enter your email address.');
  else if (!EMAIL_RE.test(c.email.trim())) add('contact', 'contact.email', 'Please enter a valid email address, e.g. name@example.com.');
  if (!c.address.trim()) add('contact', 'contact.address', 'Please enter the project address.');
  if (!c.city.trim()) add('contact', 'contact.city', 'Please enter the city.');
  if (!findCountry(c.country)) add('contact', 'contact.country', 'Please select the country.');
  if (c.preferredContact === 'whatsapp' && !c.whatsappSameAsMobile && !c.whatsapp.number.trim()) {
    add('contact', 'contact.preferredContact', 'Please add a WhatsApp number above, or tick "Same as mobile number".');
  }

  // ---------------------------------------------------------------- Project
  const p = form.project;
  if (p.projectType === 'other' && !p.projectTypeOther.trim()) add('project', 'project.projectTypeOther', 'Please describe the project type.');
  if (p.applications.includes('other') && !p.applicationOther.trim()) add('project', 'project.applicationOther', 'Please describe the application.');
  if (p.installDate) {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(p.installDate) ? new Date(`${p.installDate}T23:59:59Z`) : null;
    const now = ctx.now ?? new Date();
    if (!d || Number.isNaN(d.getTime())) add('project', 'project.installDate', 'Please enter a valid date.');
    else if (d.getTime() < now.getTime() - 36 * 3600 * 1000) add('project', 'project.installDate', 'The installation date is in the past — please check it.');
  }
  if (!p.pieceCount.trim()) add('project', 'project.pieceCount', 'Please tell us how many countertop pieces you need.');
  else if (!isPositiveInt(p.pieceCount, 100)) add('project', 'project.pieceCount', 'Please enter a whole number between 1 and 100.');
  if (p.installationType === 'other' && !p.installationTypeOther.trim()) add('project', 'project.installationTypeOther', 'Please describe the installation.');

  // ---------------------------------------------------------------- Surface
  const s = form.surface;
  if (!s.productName.trim()) add('surface', 'surface.productName', 'Please enter or choose your Artizia product / colour.');
  if (s.productId && !findProduct(ctx.catalogue, s.productId)) add('surface', 'surface.productName', 'This product is no longer in our list — please choose again.');
  const finishes = availableFinishes(ctx.catalogue, s.productId);
  if (s.finish && finishes.length > 0 && s.finish !== 'unsure' && !finishes.some((f) => f.id === s.finish)) {
    add('surface', 'surface.finish', 'Please choose one of the finishes listed for this product.');
  }
  if (s.slabSelection === 'specific' && !s.slabReference.trim()) add('surface', 'surface.slabReference', 'Please enter the slab or batch reference.');
  if (s.quantityValue.trim()) {
    const q = parseDecimal(s.quantityValue);
    if (q === null || q <= 0) add('surface', 'surface.quantityValue', 'Please enter the quantity as a number.');
    else if (!s.quantityUnit || s.quantityUnit === 'unsure') add('surface', 'surface.quantityUnit', 'Please choose slabs, square feet or square metres.');
  }

  // ---------------------------------------------------------------- Dimensions
  const dims = form.dimensions;
  if (!unit) add('dimensions', 'dimensions.unit', 'Please choose how you would like to provide your measurements.');
  if (dims.pieces.length === 0) add('dimensions', 'dimensions.pieces', 'Please add at least one countertop piece.');
  dims.pieces.forEach((piece, i) => {
    const base = `dimensions.pieces.${i}`;
    const rect = piece.shape === 'rectangular';
    measure('dimensions', `${base}.length`, piece.length, 'length', { required: rect && Boolean(unit) });
    measure('dimensions', `${base}.width`, piece.width, 'width / depth', { required: rect && Boolean(unit) });
    if (!isPositiveInt(piece.quantity, 100)) add('dimensions', `${base}.quantity`, 'Please enter a quantity between 1 and 100.');
    if (!rect && piece.drawingFiles.length === 0 && !piece.notes.trim()) {
      add('dimensions', `${base}.drawingFiles`, 'For non-rectangular pieces, please upload a drawing or describe every side in the notes.');
    }
  });

  // ---------------------------------------------------------------- Cutouts
  const cut = form.cutouts;
  if (cut.noneRequired === null) {
    add('cutouts', 'cutouts.noneRequired', 'Please select the cutouts you need, or "No cutouts required".');
  } else if (cut.noneRequired === false) {
    if (cut.items.length === 0) add('cutouts', 'cutouts.noneRequired', 'Please add at least one cutout, or select "No cutouts required".');
    const pieceIds = new Set(dims.pieces.map((pc) => pc.id));
    cut.items.forEach((item, i) => {
      const base = `cutouts.items.${i}`;
      if (item.type === 'other' && !item.typeOther.trim()) add('cutouts', `${base}.typeOther`, 'Please describe this cutout.');
      if (dims.pieces.length > 1 && !pieceIds.has(item.pieceId)) add('cutouts', `${base}.pieceId`, 'Please choose which countertop piece this cutout is in.');
      if (!isPositiveInt(item.quantity, 50)) add('cutouts', `${base}.quantity`, 'Please enter a quantity between 1 and 50.');
      if (item.shape === 'circular') {
        measure('cutouts', `${base}.diameter`, item.diameter, 'diameter', { required: true });
      } else if (item.shape === 'rectangular' || item.shape === 'oval') {
        measure('cutouts', `${base}.length`, item.length, 'cutout length', { required: true });
        measure('cutouts', `${base}.width`, item.width, 'cutout width', { required: true });
      } else if (item.drawingFiles.length === 0 && !item.notes.trim()) {
        add('cutouts', `${base}.drawingFiles`, 'For a custom-shaped cutout, please upload a drawing or describe it in the notes.');
      }
      if (item.reference === 'drawing') {
        if (item.drawingFiles.length === 0 && !item.notes.trim()) {
          add('cutouts', `${base}.drawingFiles`, 'Please upload a drawing showing the cutout position, or describe it in the notes.');
        }
        measure('cutouts', `${base}.x`, item.x, 'distance from the left edge', { required: false, allowZero: true });
        measure('cutouts', `${base}.y`, item.y, 'distance from the front edge', { required: false, allowZero: true });
      } else {
        measure('cutouts', `${base}.x`, item.x, 'distance from the left edge (X)', { required: true, allowZero: true });
        measure('cutouts', `${base}.y`, item.y, 'distance from the front edge (Y)', { required: true, allowZero: true });
      }
    });
  }

  // ---------------------------------------------------------------- Thickness
  const t = form.thickness;
  const thicknesses = availableThicknesses(ctx.catalogue, s.productId);
  if (!t.choice) add('thickness', 'thickness.choice', 'Please choose a thickness, or select "Not sure — please advise".');
  else if (t.choice === 'custom') {
    const v = parseDecimal(t.customValue);
    if (!t.customValue.trim()) add('thickness', 'thickness.customValue', 'Please enter the thickness you need in millimetres.');
    else if (v === null || v <= 0 || v > 300) add('thickness', 'thickness.customValue', 'Please enter the thickness in millimetres, e.g. 20.');
  } else if (t.choice !== 'unsure' && !thicknesses.includes(Number(t.choice))) {
    add('thickness', 'thickness.choice', 'That thickness is not listed for the selected surface — please choose again.');
  }

  // ---------------------------------------------------------------- Edge
  const e = form.edge;
  const profiles = enabledEdgeProfiles(ctx.edgeProfiles);
  if (!e.profileId) add('edge', 'edge.profileId', 'Please choose an edge profile, or "Not sure — help me choose".');
  else if (e.profileId !== 'help' && !profiles.some((pr) => pr.id === e.profileId)) {
    add('edge', 'edge.profileId', 'Please choose one of the edge profiles shown.');
  }

  // ---------------------------------------------------------------- Fabrication
  const f = form.fabrication;
  if (f.backsplash === 'yes') {
    measure('fabrication', 'fabrication.backsplashHeight', f.backsplashHeight, 'backsplash height', { required: false });
  }
  if (f.finishedEdges.trim() && !/^\d{1,3}$/.test(f.finishedEdges.trim())) {
    add('fabrication', 'fabrication.finishedEdges', 'Please enter a whole number, or leave this blank.');
  }

  // ---------------------------------------------------------------- Files (metadata)
  const files = collectFileRefs(form);
  if (files.length > ctx.uploads.maxFiles) {
    add('fabrication', 'fabrication.drawingFiles', `You can attach up to ${ctx.uploads.maxFiles} files in total — please remove ${files.length - ctx.uploads.maxFiles}.`);
  }
  for (const file of files) {
    const err = checkFileAgainstLimits(file.ref, ctx.uploads);
    if (err) add(stepForCategory(file.category), pathForFile(form, file.category, file.relatedId), err);
  }

  // ---------------------------------------------------------------- Review
  if (!form.confirmAccuracy) add('review', 'confirmAccuracy', 'Please confirm the information is accurate to the best of your knowledge.');

  return issues;
}

function stepForCategory(category: string): StepId {
  switch (category) {
    case 'surface-reference': return 'surface';
    case 'piece-drawing': return 'dimensions';
    case 'cutout-drawing': return 'cutouts';
    case 'edge-reference': return 'edge';
    default: return 'fabrication';
  }
}

function pathForFile(form: FormData, category: string, relatedId: string | null): string {
  switch (category) {
    case 'surface-reference': return 'surface.referenceFiles';
    case 'piece-drawing': return `dimensions.pieces.${form.dimensions.pieces.findIndex((p) => p.id === relatedId)}.drawingFiles`;
    case 'cutout-drawing': return `cutouts.items.${form.cutouts.items.findIndex((c) => c.id === relatedId)}.drawingFiles`;
    case 'edge-reference': return 'edge.referenceFiles';
    case 'site-template': return 'fabrication.templateFiles';
    default: return 'fabrication.drawingFiles';
  }
}

export function issuesForStep(issues: Issue[], step: StepId): Issue[] {
  return issues.filter((i) => i.step === step);
}

/** First issue per path, keyed by path — convenient for rendering field errors. */
export function issueMap(issues: Issue[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const i of issues) if (!(i.path in map)) map[i.path] = i.message;
  return map;
}
