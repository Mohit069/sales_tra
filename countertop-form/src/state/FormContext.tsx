import { createContext, useContext } from 'react';
import type { FileRef, FormData, PublicConfig } from '../../shared/types';

export interface FormContextValue {
  form: FormData;
  config: PublicConfig;
  /** Visible field errors keyed by dot-path. */
  errors: Record<string, string>;
  set: (path: string, value: unknown) => void;
  update: (fn: (form: FormData) => FormData) => void;
  /** Validates and stores files, appends refs at `path`. Returns user-facing error messages. */
  addFiles: (path: string, current: FileRef[], files: File[]) => Promise<string[]>;
  removeFile: (path: string, current: FileRef[], id: string) => void;
  goToStep: (stepId: string) => void;
}

export const FormContext = createContext<FormContextValue | null>(null);

export function useForm(): FormContextValue {
  const ctx = useContext(FormContext);
  if (!ctx) throw new Error('useForm must be used inside <FormContext.Provider>');
  return ctx;
}

/** DOM id for the (first focusable element of the) field at a dot-path. */
export const fieldId = (path: string) => `f-${path}`;
