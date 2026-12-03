import { FileText, ImageIcon, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { describeAccepted, formatBytes } from '../../shared/files';
import type { FileRef } from '../../shared/types';
import { fileStore } from '../state/fileStore';
import { getIn } from '../state/path';
import { fieldId, useForm } from '../state/FormContext';
import { describedBy, FieldError } from './fields';

interface FileUploadProps {
  path: string;
  label: ReactNode;
  hint?: ReactNode;
  optional?: boolean;
  required?: boolean;
  /** Restrict accepted types further (e.g. images only for reference photos). */
  imagesOnly?: boolean;
  multiple?: boolean;
}

function Thumb({ file }: { file: FileRef }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const blob = fileStore.get(file.id);
    if (!blob || !file.type.startsWith('image/')) return;
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file.id, file.type]);
  if (url) return <img src={url} alt="" />;
  return file.type === 'application/pdf' ? <FileText size={18} /> : <ImageIcon size={18} />;
}

export function FileUpload({ path, label, hint, optional, required, imagesOnly, multiple = true }: FileUploadProps) {
  const { form, config, errors, addFiles, removeFile } = useForm();
  const files = (getIn(form, path) as FileRef[]) ?? [];
  const [localErrors, setLocalErrors] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const error = errors[path];
  const limits = imagesOnly
    ? { ...config.uploads, extensions: config.uploads.extensions.filter((e) => e !== '.pdf'), mimeTypes: config.uploads.mimeTypes.filter((m) => m !== 'application/pdf') }
    : config.uploads;
  const accept = [...limits.extensions, ...limits.mimeTypes].join(',');

  const handle = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setBusy(true);
    const picked = Array.from(list);
    const imageErrors = imagesOnly ? picked.filter((f) => f.type === 'application/pdf').map((f) => `"${f.name}" is a PDF — please upload an image (${describeAccepted(limits)}).`) : [];
    const ok = imagesOnly ? picked.filter((f) => f.type !== 'application/pdf') : picked;
    const errs = await addFiles(path, files, ok);
    setLocalErrors([...imageErrors, ...errs]);
    setBusy(false);
    if (inputRef.current) inputRef.current.value = '';
  };

  const hintId = hint ? `${fieldId(path)}-hint` : undefined;
  return (
    <div className="field">
      <span className="field__label" id={`${fieldId(path)}-label`}>
        {label}
        {required && <span className="req" aria-hidden="true">*</span>}
        {optional && <span className="opt">Optional</span>}
      </span>
      {hint && <p className="field__hint" id={hintId}>{hint}</p>}
      <div
        className={`dropzone ${over ? 'is-over' : ''}`}
        aria-invalid={error ? true : undefined}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void handle(e.dataTransfer.files); }}
        onClick={(e) => { if (e.target === e.currentTarget) inputRef.current?.click(); }}
      >
        <label htmlFor={fieldId(path)} style={{ cursor: 'pointer', display: 'block' }}>
          <Upload className="dropzone__icon" size={22} aria-hidden="true" />
          <span className="dropzone__title">{busy ? 'Adding…' : <>Drag files here or <u>browse</u></>}</span>
          <span className="dropzone__meta" style={{ display: 'block' }}>
            {describeAccepted(limits)} · up to {limits.maxFileMb} MB each
          </span>
          <input
            ref={inputRef}
            id={fieldId(path)}
            type="file"
            className="sr-only"
            accept={accept}
            multiple={multiple}
            aria-labelledby={`${fieldId(path)}-label`}
            aria-describedby={describedBy(path, hint, error)}
            onChange={(e) => void handle(e.target.files)}
          />
        </label>
      </div>
      {files.length > 0 && (
        <ul className="file-list" aria-label="Attached files">
          {files.map((f) => (
            <li key={f.id} className="file-item">
              <span className="file-item__thumb" aria-hidden="true"><Thumb file={f} /></span>
              <span className="file-item__body">
                <span className="file-item__name" style={{ display: 'block' }}>{f.name}</span>
                <span className="file-item__meta">{formatBytes(f.size)}</span>
              </span>
              <button type="button" className="btn btn--danger-ghost" onClick={() => removeFile(path, files, f.id)} aria-label={`Remove ${f.name}`}>
                <X size={16} aria-hidden="true" /> Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <div aria-live="polite">
        {localErrors.map((m) => <p key={m} className="field__error">{m}</p>)}
      </div>
      <FieldError path={path} message={error} />
    </div>
  );
}
