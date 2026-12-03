import { AlertCircle } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { STEPS } from '../../shared/options';
import type { Issue } from '../../shared/validation';
import { fieldId } from '../state/FormContext';

/** Lists problems at the top of the step and moves focus to it, so keyboard and screen-reader users notice. */
export function ErrorSummary({ issues, focusKey, onGoToStep, title }: {
  issues: Issue[];
  focusKey: number;
  onGoToStep?: (step: string) => void;
  title?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusKey > 0 && ref.current) {
      ref.current.focus({ preventScroll: true });
      ref.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [focusKey]);
  if (issues.length === 0) return null;
  const unique = issues.filter((i, idx) => issues.findIndex((j) => j.path === i.path) === idx);

  const jump = (issue: Issue) => {
    const go = () => {
      const el = document.getElementById(fieldId(issue.path));
      if (el) {
        el.focus({ preventScroll: true });
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    };
    if (onGoToStep) {
      onGoToStep(issue.step);
      setTimeout(go, 80);
    } else go();
  };

  return (
    <div className="notice notice--error error-summary" role="alert" tabIndex={-1} ref={ref} aria-labelledby="error-summary-title">
      <AlertCircle size={18} aria-hidden="true" />
      <div>
        <h2 id="error-summary-title">{title ?? (unique.length === 1 ? 'Please check 1 detail' : `Please check ${unique.length} details`)}</h2>
        <ul>
          {unique.map((i) => (
            <li key={i.path}>
              <a href={`#${fieldId(i.path)}`} onClick={(e) => { e.preventDefault(); jump(i); }}>
                {onGoToStep && <strong>{STEPS.find((s) => s.id === i.step)?.short}: </strong>}
                {i.message}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
