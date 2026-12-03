/**
 * Core data model for the Artizia countertop specification form.
 * Shared by the React client and the Express server.
 *
 * All user-typed values are kept as strings exactly as entered, so the
 * client's original entry is never silently changed. Numeric/canonical
 * values (e.g. millimetres) are derived from them when needed.
 */

export type Unit = 'mm' | 'ftin' | 'm';

/** A length as typed by the client. For `ftin`, `main` = feet and `inches` = inches. */
export interface Measurement {
  main: string;
  inches: string;
}

/** Reference to an attached file. The binary lives in the browser (IndexedDB) until submission. */
export interface FileRef {
  id: string;
  name: string;
  size: number;
  type: string;
}

export interface PhoneValue {
  country: string; // ISO 3166-1 alpha-2
  number: string;
}

export interface ContactSection {
  fullName: string;
  company: string;
  role: string;
  roleOther: string;
  mobile: PhoneValue;
  whatsappSameAsMobile: boolean;
  whatsapp: PhoneValue;
  email: string;
  address: string;
  city: string;
  state: string;
  country: string; // ISO code
  preferredContact: string; // 'phone' | 'whatsapp' | 'email' | ''
}

export interface ProjectSection {
  projectName: string;
  projectType: string;
  projectTypeOther: string;
  applications: string[];
  applicationOther: string;
  stage: string;
  installDate: string; // yyyy-mm-dd
  pieceCount: string;
  installationType: string;
  installationTypeOther: string;
  existingMaterial: string;
}

export interface SurfaceSection {
  productId: string; // catalogue id, '' when typed freely
  productName: string;
  productCode: string;
  finish: string; // finish id from catalogue, 'unsure', or free text when no catalogue finishes exist
  slabSelection: string;
  slabReference: string;
  quantityValue: string;
  quantityUnit: string; // 'slabs' | 'sqft' | 'sqm' | 'unsure'
  referenceFiles: FileRef[];
  preferences: string;
}

export type PieceShape = 'rectangular' | 'l-shape' | 'u-shape' | 'irregular';

export interface Piece {
  id: string;
  name: string;
  shape: PieceShape;
  length: Measurement;
  width: Measurement;
  quantity: string;
  notes: string;
  drawingFiles: FileRef[];
}

export interface DimensionsSection {
  unit: Unit | '';
  pieces: Piece[];
}

export type CutoutType = 'sink' | 'hob' | 'tap' | 'other';
export type CutoutShape = 'rectangular' | 'circular' | 'oval' | 'custom';
export type CutoutReference = 'centre' | 'front-left' | 'drawing';

export interface Cutout {
  id: string;
  type: CutoutType;
  typeOther: string;
  pieceId: string;
  quantity: string;
  shape: CutoutShape;
  length: Measurement;
  width: Measurement;
  diameter: Measurement;
  reference: CutoutReference;
  x: Measurement;
  y: Measurement;
  notes: string;
  drawingFiles: FileRef[];
}

export interface CutoutsSection {
  /** null = not answered yet, true = "No cutouts required", false = cutouts required. */
  noneRequired: boolean | null;
  selectedTypes: CutoutType[];
  items: Cutout[];
}

export interface ThicknessSection {
  choice: string; // a thickness in mm (as string), 'custom', 'unsure', or ''
  customValue: string;
  notes: string;
}

export interface EdgeSection {
  profileId: string; // profile id, 'help', or ''
  customRequirement: string;
  referenceFiles: FileRef[];
}

export interface FabricationSection {
  edgeFinishNotes: string;
  backsplash: string; // 'yes' | 'no' | 'unsure' | ''
  backsplashHeight: Measurement;
  waterfall: string; // 'yes' | 'no' | 'unsure' | ''
  waterfallNotes: string;
  finishedEdges: string;
  drilling: string;
  notches: string;
  instructions: string;
  drawingFiles: FileRef[];
  templateFiles: FileRef[];
}

export interface FormData {
  contact: ContactSection;
  project: ProjectSection;
  surface: SurfaceSection;
  dimensions: DimensionsSection;
  cutouts: CutoutsSection;
  thickness: ThicknessSection;
  edge: EdgeSection;
  fabrication: FabricationSection;
  confirmAccuracy: boolean;
}

/** Anti-spam metadata sent alongside the form. */
export interface SubmissionMeta {
  /** Honeypot: must stay empty. */
  website: string;
  /** Milliseconds the client spent filling in the form (measured in the browser). */
  elapsedMs: number;
}

// ---------------------------------------------------------------------------
// Catalogue & edge profile configuration (served by /api/config)
// ---------------------------------------------------------------------------

export interface CatalogueFinish {
  id: string;
  name: string;
}

export interface CatalogueProduct {
  id: string;
  name: string;
  code?: string;
  /** Finish ids offered for this product. Omit to fall back to the global finish list. */
  finishes?: string[];
  /** Thicknesses in mm offered for this product. Omit to fall back to the global list. */
  thicknessesMm?: number[];
  active?: boolean;
}

export interface Catalogue {
  finishes: CatalogueFinish[];
  thicknessesMm: number[];
  products: CatalogueProduct[];
}

export interface EdgeProfile {
  id: string;
  name: string;
  /** SVG path data in a 0–102 × 0–56 cross-section viewBox (left side open). */
  path?: string;
  /** Alternatively, an image URL (e.g. /edge-profiles/my-profile.png) served from /public. */
  image?: string;
  enabled: boolean;
  note?: string;
}

export interface UploadLimits {
  maxFileMb: number;
  maxFiles: number;
  /** Accepted extensions, e.g. ['.pdf', '.jpg'] */
  extensions: string[];
  mimeTypes: string[];
}

export interface PublicConfig {
  catalogue: Catalogue;
  edgeProfiles: EdgeProfile[];
  uploads: UploadLimits;
}
