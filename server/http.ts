import type { NextFunction, Request, Response } from 'express';
import { ZodError, type ZodTypeAny, type z } from 'zod';

export class HttpError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

export const badRequest = (m: string, d?: unknown) => new HttpError(400, m, d);
export const notFound = (what = 'Not found') => new HttpError(404, what);
export const forbidden = (m = 'You do not have permission to do that') => new HttpError(403, m);
export const conflict = (m: string, d?: unknown) => new HttpError(409, m, d);

export function parse<S extends ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data);
  if (!r.success) {
    const first = r.error.issues[0];
    const field = first?.path?.join('.') || '';
    throw new HttpError(400, field ? `${field}: ${first.message}` : first?.message || 'Invalid input', r.error.issues);
  }
  return r.data;
}

export const idParam = (req: Request, name = 'id'): number => {
  const n = Number(req.params[name]);
  if (!Number.isInteger(n) || n <= 0) throw badRequest(`Invalid ${name}`);
  return n;
};

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, details: err.details });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({ error: err.issues[0]?.message || 'Invalid input', details: err.issues });
    return;
  }
  const e = err as { code?: string; message?: string; type?: string; status?: number };
  if (e?.type === 'entity.too.large') { res.status(413).json({ error: 'Upload too large' }); return; }
  if (e?.type === 'entity.parse.failed') { res.status(400).json({ error: 'Malformed JSON' }); return; }
  if (e?.code === 'LIMIT_FILE_SIZE') { res.status(413).json({ error: 'Image is too large (max 20 MB)' }); return; }
  if (String(e?.message || '').includes('UNIQUE constraint failed')) {
    res.status(409).json({ error: 'That value is already in use' });
    return;
  }
  console.error('[error]', err);
  res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
}

/** Strings from forms: trim, empty → null. */
export const str = (v: unknown): string | null => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s : null;
};
