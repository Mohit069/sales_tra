import type { FormData } from '../../shared/types';

const KEY = 'artizia-countertop-draft-v1';

export interface Draft {
  version: 1;
  form: FormData;
  stepIndex: number;
  maxVisited: number;
  startedAt: number;
  savedAt: number;
}

export function loadDraft(): Draft | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Draft;
    if (d?.version !== 1 || !d.form?.contact || !d.form?.dimensions) return null;
    return d;
  } catch {
    return null;
  }
}

export function saveDraft(d: Draft): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
