import { Pencil, Send } from 'lucide-react';
import { useMemo } from 'react';
import { buildSubmissionRecord, specSections } from '../../shared/spec';
import type { Issue } from '../../shared/validation';
import { ErrorSummary } from '../components/ErrorSummary';
import { Checkbox, FieldError, Notice } from '../components/fields';
import { StepHeader } from '../components/StepHeader';
import { EdgeProfileArt } from '../diagrams/diagrams';
import { fieldId, useForm } from '../state/FormContext';

export interface SubmitState {
  status: 'idle' | 'submitting' | 'error';
  progress: number;
  error: string | null;
  issues: Issue[];
}

export function ReviewStep({ index, submit, onSubmit, honeypot, setHoneypot, blockingIssues, summaryKey }: {
  index: number;
  submit: SubmitState;
  onSubmit: () => void;
  honeypot: string;
  setHoneypot: (v: string) => void;
  blockingIssues: Issue[];
  summaryKey: number;
}) {
  const { form, config, set, errors, goToStep } = useForm();
  const record = useMemo(
    () => buildSubmissionRecord(form, { catalogue: config.catalogue, edgeProfiles: config.edgeProfiles }),
    [form, config],
  );
  const sections = useMemo(() => specSections(record), [record]);
  const submitting = submit.status === 'submitting';
  const otherIssues = blockingIssues.filter((i) => i.step !== 'review');

  return (
    <>
      <StepHeader
        index={index}
        intro="Please check your details below. You can edit any section before submitting."
      />

      <ErrorSummary
        issues={otherIssues}
        focusKey={summaryKey}
        onGoToStep={goToStep}
        title="A few details need attention before you can submit"
      />

      {sections.map((s) => (
        <section key={s.id} className="review-section" aria-labelledby={`review-${s.id}`}>
          <div className="review-section__head">
            <h3 id={`review-${s.id}`}>{s.title}</h3>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => goToStep(s.step)} aria-label={`Edit ${s.title}`}>
              <Pencil size={14} aria-hidden="true" /> Edit
            </button>
          </div>
          <div className="review-section__body">
            {s.id === 'edge' && record.edgeProfile.path && (
              <div className="review-edge">
                <EdgeProfileArt profile={{ path: record.edgeProfile.path, name: record.edgeProfile.name }} />
              </div>
            )}
            {s.rows.length > 0 && (
              <dl className="review-rows">
                {s.rows.map(([label, value]) => (
                  <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
                ))}
              </dl>
            )}
            {s.rows.length === 0 && s.tables.length === 0 && !s.note && <p className="field__hint">Nothing entered.</p>}
            {s.tables.map((t) => (
              <div key={t.title} className="review-table-wrap">
                <table className="review-table">
                  <caption className="sr-only">{t.title}</caption>
                  <thead><tr>{t.columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
                  <tbody>
                    {t.rows.map((row, ri) => (
                      <FragmentRows key={ri} row={row} notes={t.footnotes?.[ri] ?? []} />
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
            {s.note && <p className="review-note">{s.note}</p>}
          </div>
        </section>
      ))}

      <div className="confirm-box" aria-invalid={errors.confirmAccuracy ? true : undefined}>
        <Checkbox id={fieldId('confirmAccuracy')} checked={form.confirmAccuracy} onChange={(v) => set('confirmAccuracy', v)}>
          I confirm that the information provided is accurate to the best of my knowledge. I understand that final dimensions,
          fabrication feasibility, and product availability may need to be verified by the Artizia team before production.
          <span className="sr-only"> (required)</span>
        </Checkbox>
        <FieldError path="confirmAccuracy" message={errors.confirmAccuracy} />
      </div>

      {/* Spam trap: real visitors never see or fill this field. */}
      <div className="hp" aria-hidden="true">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} />
        </label>
      </div>

      {submit.status === 'error' && submit.error && (
        <div style={{ marginTop: 18 }}>
          <Notice tone="error" role="alert">
            <p><strong>Your requirements were not submitted.</strong></p>
            <p>{submit.error}</p>
          </Notice>
        </div>
      )}

      <div className="submit-row">
        <p className="field__hint" style={{ margin: 0 }}>
          {submitting
            ? <span className="upload-progress" role="status">Submitting{submit.progress > 0 && submit.progress < 1 ? ` — uploading ${Math.round(submit.progress * 100)}%` : '…'}</span>
            : 'Our team will review your requirements and contact you about next steps.'}
        </p>
        <button type="button" className="btn btn--primary btn--lg" onClick={onSubmit} disabled={submitting} aria-busy={submitting}>
          {submitting ? <span className="spinner" style={{ width: 18, height: 18, borderWidth: 2, borderColor: 'rgba(255,255,255,.35)', borderTopColor: '#fff' }} aria-hidden="true" /> : <Send size={17} aria-hidden="true" />}
          Submit My Countertop Requirements
        </button>
      </div>
    </>
  );
}

function FragmentRows({ row, notes }: { row: string[]; notes: string[] }) {
  return (
    <>
      <tr>{row.map((cell, i) => <td key={i}>{cell}</td>)}</tr>
      {notes.length > 0 && (
        <tr className="foot">
          <td colSpan={row.length}>
            {notes.map((n) => <div key={n} className={n.startsWith('Check:') ? 'warn' : undefined}>{n}</div>)}
          </td>
        </tr>
      )}
    </>
  );
}
