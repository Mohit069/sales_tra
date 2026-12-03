import type { FormData, PublicConfig } from '../shared/types';
import type { Issue } from '../shared/validation';
import { collectFileRefs } from '../shared/files';
import { fileStore } from './state/fileStore';

/** Where the app is served from: "/" normally, "/countertop/" for the PHP edition inside another site. */
const BASE = import.meta.env.BASE_URL;

export async function fetchConfig(): Promise<PublicConfig> {
  const res = await fetch(`${BASE}api/config`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Could not load the form configuration (HTTP ${res.status}).`);
  return res.json() as Promise<PublicConfig>;
}

export interface SubmitSuccess {
  reference: string;
  submittedAt: string;
  downloadUrl: string;
}

export class SubmitError extends Error {
  constructor(message: string, readonly kind: string, readonly issues: Issue[] = []) {
    super(message);
  }
}

/** Sends the form and all attached files as one multipart request (XHR so we can show upload progress). */
export function submitForm(
  form: FormData,
  meta: { website: string; elapsedMs: number },
  onProgress?: (fraction: number) => void,
): Promise<SubmitSuccess> {
  const body = new window.FormData();
  body.append('payload', JSON.stringify({ form, meta }));
  for (const { ref } of collectFileRefs(form)) {
    const file = fileStore.get(ref.id);
    if (!file) {
      return Promise.reject(new SubmitError(`The file "${ref.name}" is no longer available. Please remove it and attach it again.`, 'file'));
    }
    body.append(`file:${ref.id}`, file, ref.name);
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${BASE}api/submissions`);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.timeout = 180000;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      let data: Record<string, unknown> = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        /* non-JSON response */
      }
      if (xhr.status === 201) return resolve(data as unknown as SubmitSuccess);
      const message = typeof data.message === 'string' ? data.message
        : xhr.status === 413 ? 'Your files are too large to upload. Please reduce their size and try again.'
        : 'Something went wrong on our side. Your answers are still saved on this device — please try again shortly.';
      reject(new SubmitError(message, String(data.error ?? `http_${xhr.status}`), (data.issues as Issue[]) ?? []));
    };
    xhr.onerror = () => reject(new SubmitError('We could not reach the server. Please check your internet connection and try again — your answers are saved on this device.', 'network'));
    xhr.ontimeout = () => reject(new SubmitError('The upload took too long. Please check your connection and try again.', 'timeout'));
    xhr.send(body);
  });
}
