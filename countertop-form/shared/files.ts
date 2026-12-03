import type { FileRef, FormData, UploadLimits } from './types';

export type FileCategory =
  | 'surface-reference'
  | 'piece-drawing'
  | 'cutout-drawing'
  | 'edge-reference'
  | 'technical-drawing'
  | 'site-template';

export const FILE_CATEGORY_LABELS: Record<FileCategory, string> = {
  'surface-reference': 'Product / inspiration reference',
  'piece-drawing': 'Countertop piece drawing',
  'cutout-drawing': 'Cutout drawing',
  'edge-reference': 'Edge profile reference',
  'technical-drawing': 'Technical drawing',
  'site-template': 'Site measurement / template',
};

export interface CollectedFile {
  ref: FileRef;
  category: FileCategory;
  /** Id of the piece/cutout the file belongs to, when applicable. */
  relatedId: string | null;
}

/** Lists every file referenced anywhere in the form, with its category. */
export function collectFileRefs(form: FormData): CollectedFile[] {
  const out: CollectedFile[] = [];
  const push = (refs: FileRef[], category: FileCategory, relatedId: string | null = null) =>
    refs.forEach((ref) => out.push({ ref, category, relatedId }));

  push(form.surface.referenceFiles, 'surface-reference');
  form.dimensions.pieces.forEach((p) => {
    if (p.shape !== 'rectangular') push(p.drawingFiles, 'piece-drawing', p.id);
  });
  if (form.cutouts.noneRequired === false) {
    form.cutouts.items.forEach((c) => push(c.drawingFiles, 'cutout-drawing', c.id));
  }
  push(form.edge.referenceFiles, 'edge-reference');
  push(form.fabrication.drawingFiles, 'technical-drawing');
  push(form.fabrication.templateFiles, 'site-template');
  return out;
}

/** Default upload rules; the server can override size/count via environment variables. */
export const DEFAULT_UPLOAD_LIMITS: UploadLimits = {
  maxFileMb: 10,
  maxFiles: 12,
  extensions: ['.pdf', '.jpg', '.jpeg', '.png', '.webp'],
  mimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
};

export function extensionOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i).toLowerCase() : '';
}

/** Checks a single file's name/type/size against the limits. Returns an error message or null. */
export function checkFileAgainstLimits(
  file: { name: string; size: number; type: string },
  limits: UploadLimits,
): string | null {
  const ext = extensionOf(file.name);
  if (!limits.extensions.includes(ext)) {
    return `"${file.name}" is not a supported file type. Please upload ${describeAccepted(limits)}.`;
  }
  if (file.type && !limits.mimeTypes.includes(file.type)) {
    return `"${file.name}" is not a supported file type. Please upload ${describeAccepted(limits)}.`;
  }
  if (file.size <= 0) return `"${file.name}" appears to be empty.`;
  if (file.size > limits.maxFileMb * 1024 * 1024) {
    return `"${file.name}" is larger than ${limits.maxFileMb} MB. Please upload a smaller file.`;
  }
  return null;
}

export function describeAccepted(limits: UploadLimits): string {
  const names = new Set(
    limits.extensions.map((e) => (e === '.jpeg' ? 'JPG' : e.replace('.', '').toUpperCase())),
  );
  const list = [...names];
  return list.length > 1 ? `${list.slice(0, -1).join(', ')} or ${list[list.length - 1]}` : list[0];
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
