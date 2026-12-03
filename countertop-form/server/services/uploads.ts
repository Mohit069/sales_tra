/**
 * Server-side file validation and storage.
 * The declared MIME type and extension are not trusted: the first bytes of
 * each file are inspected ("magic numbers") before anything is written to disk.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { extensionOf, type CollectedFile } from '../../shared/files';
import type { UploadLimits } from '../../shared/types';
import type { StoredFile } from '../db';

export interface IncomingFile {
  fieldname: string;
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

type Detected = 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';

export function detectFileType(buf: Buffer): Detected | null {
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

const EXT_FOR: Record<Detected, string[]> = {
  'application/pdf': ['.pdf'],
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
};

export class UploadError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/** Keeps names readable but safe for any filesystem. */
export function safeFileName(name: string): string {
  const file = path.basename(name.replace(/\\/g, '/'));
  const ext = extensionOf(file);
  const base = file
    .slice(0, file.length - ext.length)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w.-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+/, '');
  return `${(base || 'file').slice(0, 60)}${ext}`;
}

/**
 * Matches multipart files (field name `file:<id>`) with the file references
 * declared in the form, validates them, and returns them in declaration order.
 */
export function matchAndValidateFiles(
  incoming: IncomingFile[],
  declared: CollectedFile[],
  limits: UploadLimits,
): { collected: CollectedFile; file: IncomingFile; mime: Detected }[] {
  if (declared.length > limits.maxFiles) {
    throw new UploadError(`Too many files: a maximum of ${limits.maxFiles} files can be attached.`);
  }
  const byId = new Map<string, IncomingFile>();
  for (const f of incoming) {
    if (!f.fieldname.startsWith('file:')) throw new UploadError('Unexpected upload field.');
    const id = f.fieldname.slice(5);
    if (byId.has(id)) throw new UploadError('The same file was uploaded twice.');
    byId.set(id, f);
  }
  const declaredIds = new Set(declared.map((d) => d.ref.id));
  for (const id of byId.keys()) {
    if (!declaredIds.has(id)) throw new UploadError('An uploaded file is not referenced in the form.');
  }

  return declared.map((collected) => {
    const file = byId.get(collected.ref.id);
    if (!file) {
      throw new UploadError(`The file "${collected.ref.name}" did not arrive. Please attach it again and resubmit.`);
    }
    if (file.size > limits.maxFileMb * 1024 * 1024) {
      throw new UploadError(`"${collected.ref.name}" is larger than ${limits.maxFileMb} MB.`, 413);
    }
    if (file.size === 0) throw new UploadError(`"${collected.ref.name}" is empty.`);
    const mime = detectFileType(file.buffer);
    const ext = extensionOf(collected.ref.name);
    if (!mime || !limits.mimeTypes.includes(mime) || !EXT_FOR[mime].includes(ext)) {
      throw new UploadError(`"${collected.ref.name}" is not a valid PDF, JPG, PNG or WEBP file.`, 415);
    }
    return { collected, file, mime };
  });
}

export function storeFiles(
  dir: string,
  files: { collected: CollectedFile; file: IncomingFile; mime: string }[],
  relatedName: (id: string | null) => string | null,
): StoredFile[] {
  if (files.length === 0) return [];
  fs.mkdirSync(dir, { recursive: true });
  return files.map(({ collected, file, mime }, i) => {
    const storedName = `${String(i + 1).padStart(2, '0')}-${safeFileName(collected.ref.name)}`;
    fs.writeFileSync(path.join(dir, storedName), file.buffer, { flag: 'wx' });
    return {
      clientFileId: collected.ref.id,
      category: collected.category,
      relatedTo: relatedName(collected.relatedId),
      originalName: collected.ref.name,
      storedName,
      mime,
      size: file.size,
      sha256: crypto.createHash('sha256').update(file.buffer).digest('hex'),
    };
  });
}
