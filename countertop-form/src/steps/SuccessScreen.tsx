import { Check, Download, RotateCcw } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { formatDateTime } from '../../shared/spec';
import type { SubmitSuccess } from '../api';

export function SuccessScreen({ result, onRestart }: { result: SubmitSuccess; onRestart: () => void }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus();
    window.scrollTo({ top: 0 });
  }, []);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <main id="main" className="layout" style={{ display: 'block' }}>
      <div className="card success">
        <div className="success__icon" aria-hidden="true"><Check size={30} strokeWidth={2.4} /></div>
        <h1 className="success__title" tabIndex={-1} ref={ref}>Thank you for choosing Artizia.</h1>
        <p className="success__text">
          Your countertop requirements have been submitted successfully. Our team will review the information and contact you regarding the next steps.
        </p>
        <div className="ref-box" role="status">
          <div className="ref-box__label">Your reference number</div>
          <div className="ref-box__value">{result.reference}</div>
          <div className="field__hint" style={{ margin: '4px 0 0' }}>Submitted {formatDateTime(result.submittedAt, tz)}</div>
        </div>
        <p className="field__hint" style={{ marginTop: 0 }}>Please quote this reference when you speak with us.</p>
        <div className="success__actions">
          <a className="btn btn--primary" href={result.downloadUrl} download>
            <Download size={17} aria-hidden="true" /> Download my specification (PDF)
          </a>
          <button type="button" className="btn btn--secondary" onClick={onRestart}>
            <RotateCcw size={16} aria-hidden="true" /> Start a new specification
          </button>
        </div>
      </div>
    </main>
  );
}
